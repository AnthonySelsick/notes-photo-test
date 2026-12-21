package com.example.notesphoto

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Two-way sync with the website. Call off the main thread.
 *
 * Sending: notes not sent yet go up one at a time. The website keys notes by id, so sending
 * one twice is harmless.
 *
 * Receiving: the app asks for notes the website got or changed since it last asked, and
 * saves new ones and changes to ones it has. A note edited on this phone and not sent yet
 * wins; it goes up on the next send. Deleting is not synced either way.
 */
class SyncClient(private val db: NoteDb, private val photoDir: File) {

    data class Result(
        val sent: Int,
        val received: Int,
        val error: String?,
        /** True when the error is a network one worth retrying later. */
        val offline: Boolean = false,
        /** The address the website moved the app to, such as https in place of http. */
        val movedTo: String? = null,
        /** Where to start receiving next time. */
        val since: Long,
    )

    // Redirects are handled by hand for sending: OkHttp's own handling turns a POST into a
    // GET, which reads the list instead of saving the note and still answers 200.
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()
    private val httpGet = http.newBuilder().followRedirects(true).followSslRedirects(true).build()

    fun sync(serverAddress: String, accessKey: String, since: Long, receive: Boolean = true): Result {
        var url = notesUrl(serverAddress)
            ?: return Result(0, 0, "Set the website address first in Server settings.", since = since)
        val key = accessKey.trim()
        var movedTo: String? = null
        var sent = 0
        var received = 0
        var cursor = since

        try {
            // ---- send
            for (note in db.unsynced()) {
                val form = MultipartBody.Builder().setType(MultipartBody.FORM)
                    .addFormDataPart("id", note.id)
                    .addFormDataPart("text", note.text)
                    .addFormDataPart("createdAt", note.createdAt.toString())
                // What's in the photo, once the phone has looked; left out until then, so the
                // website keeps what it has.
                note.description?.let { form.addFormDataPart("description", it) }
                // The category; empty means none.
                form.addFormDataPart("category", note.category ?: "")
                // Where the photo was taken. Two empty values tell the website there is none.
                form.addFormDataPart("latitude", note.latitude?.toString() ?: "")
                form.addFormDataPart("longitude", note.longitude?.toString() ?: "")
                note.photoPath?.let(::File)?.takeIf { it.exists() }?.let { photo ->
                    form.addFormDataPart("photo", photo.name, photo.asRequestBody("image/jpeg".toMediaType()))
                }
                val body = form.build()

                var outcome: Outcome = Outcome.Stop("No answer from the website.")
                for (attempt in 0..2) {
                    val request = Request.Builder().url(url).post(body).withKey(key).build()
                    outcome = http.newCall(request).execute().use { response ->
                        val location = response.header("Location")?.let { url.resolve(it) }
                        val text = if (response.isSuccessful) response.body?.string() else null
                        when {
                            response.isRedirect && location != null && location.host == url.host -> Outcome.Moved(location)
                            response.isRedirect -> Outcome.Stop("The website sent the app somewhere else. Check its address in Server settings.")
                            response.code == 401 -> Outcome.Stop(BAD_KEY)
                            response.isSuccessful && savedNote(text, note.id) -> Outcome.Saved(photoVersionIn(text))
                            response.isSuccessful -> Outcome.Stop("The website's answer didn't confirm the note was saved. Check its address in Server settings.")
                            response.code >= 500 -> Outcome.Retry("The website had a problem (${response.code}). I'll try again.")
                            else -> Outcome.Stop("The website turned a note down (${response.code}).")
                        }
                    }
                    val moved = outcome as? Outcome.Moved ?: break
                    url = moved.to
                    movedTo = url.newBuilder().encodedPath("/").build().toString().trimEnd('/')
                }
                when (val o = outcome) {
                    is Outcome.Saved -> { db.markSynced(note, o.photoVersion); sent++ }
                    is Outcome.Stop -> return Result(sent, received, o.message, movedTo = movedTo, since = cursor)
                    is Outcome.Retry -> return Result(sent, received, o.message, offline = true, movedTo = movedTo, since = cursor)
                    is Outcome.Moved -> return Result(sent, received, "The website kept redirecting. Check its address in Server settings.", movedTo = movedTo, since = cursor)
                }
            }

            // ---- receive
            if (receive) {
                while (true) {
                    val request = Request.Builder()
                        .url(url.newBuilder().setQueryParameter("since", cursor.toString()).build())
                        .get().withKey(key).build()
                    val items = httpGet.newCall(request).execute().use { response ->
                        when {
                            response.code == 401 -> return Result(sent, received, BAD_KEY, movedTo = movedTo, since = cursor)
                            response.code >= 500 -> return Result(sent, received, "The website had a problem (${response.code}). I'll try again.", offline = true, movedTo = movedTo, since = cursor)
                            !response.isSuccessful -> return Result(sent, received, "The website answered ${response.code} when asked for new notes.", movedTo = movedTo, since = cursor)
                        }
                        JSONArray(response.body?.string() ?: "[]")
                    }
                    var newest = cursor
                    for (i in 0 until items.length()) {
                        val o = items.getJSONObject(i)
                        val remote = RemoteNote(
                            id = o.getString("id"),
                            text = o.getString("text"),
                            createdAt = o.getLong("createdAt"),
                            receivedAt = o.getLong("receivedAt"),
                            photoUrl = if (o.isNull("photoUrl")) null else o.getString("photoUrl"),
                            photoVersion = if (o.isNull("photoVersion")) null else o.getLong("photoVersion"),
                            description = if (!o.has("description") || o.isNull("description")) null else o.getString("description"),
                            latitude = if (!o.has("latitude") || o.isNull("latitude")) null else o.getDouble("latitude"),
                            longitude = if (!o.has("longitude") || o.isNull("longitude")) null else o.getDouble("longitude"),
                            caption = if (!o.has("caption") || o.isNull("caption")) null else o.getString("caption"),
                            category = if (!o.has("category") || o.isNull("category")) null else o.getString("category"),
                            photoText = if (!o.has("photoText") || o.isNull("photoText")) null else o.getString("photoText"),
                            photoSeen = if (!o.has("vision") || o.isNull("vision")) null else seenIn(o.getJSONObject("vision")),
                        )
                        if (take(remote, url, key)) received++
                        newest = maxOf(newest, remote.receivedAt)
                    }
                    // The website answers "at or after", so the newest note comes back once more
                    // next time; a full page means there may be more right now.
                    val moved = newest > cursor
                    cursor = newest
                    if (items.length() < PAGE || !moved) break
                }
            }
        } catch (e: IOException) {
            return Result(sent, received, "Couldn't reach the website. I'll try again when you're online.",
                offline = true, movedTo = movedTo, since = cursor)
        }
        return Result(sent, received, null, movedTo = movedTo, since = cursor)
    }

    /** Saves one note from the website. Returns true if anything on the phone changed. */
    private fun take(remote: RemoteNote, url: HttpUrl, key: String): Boolean {
        val local = db.get(remote.id)
        if (local != null && !local.synced) {
            // Edited here; ours goes up next send. What the website found in the photo is still
            // taken, since the phone never sends it.
            if (remote.photoVersion != null && (local.caption != remote.caption || local.photoText != remote.photoText || local.photoSeen != remote.photoSeen)) {
                db.setVision(local.id, remote.photoVersion, remote.caption, remote.photoText, remote.photoSeen)
            }
            return false
        }
        val samePhoto = local != null && local.remotePhotoVersion == remote.photoVersion &&
            (remote.photoVersion == null || local.photoPath != null)
        // A new photo needs a new look; otherwise keep what this phone already found.
        val description = if (samePhoto) remote.description ?: local?.description else remote.description
        if (local != null && samePhoto && local.text == remote.text && local.description == description &&
            local.latitude == remote.latitude && local.longitude == remote.longitude && local.caption == remote.caption &&
            local.photoText == remote.photoText && local.photoSeen == remote.photoSeen && local.category == remote.category
        ) return false

        var photoPath = local?.photoPath
        if (remote.photoUrl == null || remote.photoVersion == null) {
            photoPath = null
        } else if (local?.remotePhotoVersion != remote.photoVersion || local?.photoPath == null) {
            val file = File(photoDir.apply { mkdirs() }, "${UUID.randomUUID()}.jpg")
            val request = Request.Builder().url(url.resolve(remote.photoUrl)!!).get().withKey(key).build()
            httpGet.newCall(request).execute().use { response ->
                if (!response.isSuccessful) throw IOException("photo ${response.code}")
                file.outputStream().use { out -> response.body!!.byteStream().copyTo(out) }
            }
            photoPath = file.path
        }
        db.save(
            Note(
                remote.id, remote.text, photoPath, remote.createdAt, synced = true, remotePhotoVersion = remote.photoVersion,
                description = if (photoPath == null) null else description,
                latitude = remote.latitude, longitude = remote.longitude,
                caption = if (photoPath == null) null else remote.caption,
                photoText = if (photoPath == null) null else remote.photoText,
                photoSeen = if (photoPath == null) null else remote.photoSeen,
                category = remote.category,
            )
        )
        local?.photoPath?.takeIf { it != photoPath }?.let { File(it).delete() }
        return true
    }

    private fun Request.Builder.withKey(key: String) = identify(key)

    private data class RemoteNote(
        val id: String, val text: String, val createdAt: Long, val receivedAt: Long,
        val photoUrl: String?, val photoVersion: Long?,
        val description: String?, val latitude: Double?, val longitude: Double?, val caption: String?,
        val photoText: String?, val photoSeen: String?, val category: String?,
    )

    /** "2 people · dog, car ×2" from what the website counted in the photo, or null if nothing. */
    private fun seenIn(vision: JSONObject): String? {
        val people = vision.optJSONArray("people")?.length() ?: 0
        val counts = linkedMapOf<String, Int>()
        vision.optJSONArray("objects")?.let { objects ->
            for (i in 0 until objects.length()) {
                val name = objects.optJSONObject(i)?.optString("name").orEmpty().trim()
                if (name.isNotEmpty()) counts[name] = (counts[name] ?: 0) + 1
            }
        }
        val parts = buildList {
            if (people > 0) add(if (people == 1) "1 person" else "$people people")
            if (counts.isNotEmpty()) add(counts.entries.joinToString(", ") { (name, n) -> if (n > 1) "$name ×$n" else name })
        }
        return parts.joinToString(" · ").ifEmpty { null }
    }

    private sealed class Outcome {
        class Saved(val photoVersion: Long?) : Outcome()
        class Moved(val to: HttpUrl) : Outcome()
        class Retry(val message: String) : Outcome()
        class Stop(val message: String) : Outcome()
    }

    companion object {
        private const val PAGE = 500
        private const val BAD_KEY = "The website didn't accept the access key. Check it in Server settings."

        /** This phone's make and model, which the website's audit log shows, like "Samsung SM-A546E". */
        val device: String by lazy {
            val maker = android.os.Build.MANUFACTURER.orEmpty().replaceFirstChar { it.uppercase() }
            val model = android.os.Build.MODEL.orEmpty()
            (if (model.startsWith(maker, ignoreCase = true)) model else "$maker $model").trim().take(100)
                .filter { it.code in 0x20..0x7e }.ifBlank { "Android phone" }
        }

        fun request(url: HttpUrl, key: String): Request.Builder = Request.Builder().url(url).identify(key.trim())

        /** The website answers a saved note with the note itself, so its id must be in the answer. */
        internal fun savedNote(body: String?, id: String): Boolean =
            body != null && body.contains("\"id\":\"$id\"")

        private fun photoVersionIn(body: String?): Long? =
            body?.let { Regex("\"photoVersion\":(\\d+)").find(it)?.groupValues?.get(1)?.toLongOrNull() }

        /**
         * Accepts "my-notes.azurewebsites.net", "http://192.168.1.20:3000/" and the like.
         * With no http:// or https://, a name gets https and a local address gets http.
         */
        fun notesUrl(serverAddress: String): HttpUrl? {
            var base = serverAddress.trim().trimEnd('/')
            if (base.isEmpty()) return null
            if (!base.startsWith("http://", ignoreCase = true) && !base.startsWith("https://", ignoreCase = true)) {
                val host = base.substringBefore('/').substringBefore(':')
                val local = host == "localhost" || host.all { it.isDigit() || it == '.' } || ':' in base.substringBefore('/')
                base = (if (local) "http://" else "https://") + base
            }
            return "$base/api/notes".toHttpUrlOrNull()
        }
    }
}

/** Adds the access key and says which app and phone is asking, for the website's audit log. */
internal fun Request.Builder.identify(key: String): Request.Builder = apply {
    if (key.isNotEmpty()) header("X-Access-Key", key)
    header("X-Client", "android")
    header("X-Device", SyncClient.device)
}
