package com.example.notesphoto

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Sends notes that haven't been sent yet to the server, one at a time.
 * The server treats the note id as the key, so sending a note twice is harmless.
 * Call this off the main thread.
 */
class SyncClient(private val db: NoteDb) {

    /** [movedTo] is set when the server sent the app to a new address, such as http to https. */
    data class Result(val sent: Int, val failed: Int, val error: String?, val movedTo: String? = null)

    // Redirects are handled below. OkHttp's own handling turns a POST into a GET, which
    // reads the list instead of saving the note and still answers 200.
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    fun syncAll(serverAddress: String, accessKey: String = ""): Result {
        var url = notesUrl(serverAddress)
            ?: return Result(0, 0, "Set the website address first in Server settings.")
        var movedTo: String? = null

        var sent = 0
        var failed = 0
        var lastError: String? = null
        for (note in db.unsynced()) {
            try {
                val form = MultipartBody.Builder().setType(MultipartBody.FORM)
                    .addFormDataPart("id", note.id)
                    .addFormDataPart("text", note.text)
                    .addFormDataPart("createdAt", note.createdAt.toString())
                note.photoPath?.let(::File)?.takeIf { it.exists() }?.let { photo ->
                    form.addFormDataPart("photo", photo.name, photo.asRequestBody("image/jpeg".toMediaType()))
                }
                val body = form.build()

                var outcome: Outcome = Outcome.Failed("No answer from the server.")
                for (attempt in 0..2) {
                    val request = Request.Builder().url(url).post(body)
                        .apply { if (accessKey.isNotBlank()) header("X-Access-Key", accessKey.trim()) }
                        .build()
                    outcome = http.newCall(request).execute().use { response ->
                        val location = response.header("Location")?.let { url.resolve(it) }
                        when {
                            response.isRedirect && location != null && location.host == url.host -> Outcome.Moved(location)
                            response.isRedirect -> Outcome.Stop("The server sent the app somewhere else. Check the website address in Server settings.")
                            response.code == 401 -> Outcome.Stop("The website didn't accept the access key. Check it in Server settings.")
                            response.isSuccessful && savedNote(response.body?.string(), note.id) -> Outcome.Saved
                            response.isSuccessful -> Outcome.Stop("The website's answer didn't confirm the note was saved. Check the website address in Server settings.")
                            else -> Outcome.Failed("The website answered ${response.code}.")
                        }
                    }
                    val moved = outcome as? Outcome.Moved ?: break
                    url = moved.to
                    movedTo = url.newBuilder().encodedPath("/").build().toString().trimEnd('/')
                }

                when (val o = outcome) {
                    Outcome.Saved -> { db.markSynced(note.id); sent++ }
                    is Outcome.Failed -> { failed++; lastError = o.message }
                    is Outcome.Stop -> { failed++; lastError = o.message; break }
                    is Outcome.Moved -> { failed++; lastError = "The website kept redirecting. Check its address in Server settings."; break }
                }
            } catch (e: Exception) {
                failed++
                lastError = "Couldn't reach the website: ${e.message ?: e.javaClass.simpleName}"
                break // the rest would fail the same way
            }
        }
        return Result(sent, failed, lastError, movedTo)
    }

    private sealed class Outcome {
        object Saved : Outcome()
        class Moved(val to: HttpUrl) : Outcome()
        class Failed(val message: String) : Outcome()
        class Stop(val message: String) : Outcome()
    }

    companion object {
        /** The server answers a saved note with the note itself, so its id must be in the answer. */
        internal fun savedNote(body: String?, id: String): Boolean =
            body != null && body.contains("\"id\":\"$id\"")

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
