package com.example.notesphoto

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

    data class Result(val sent: Int, val failed: Int, val error: String?)

    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    fun syncAll(serverAddress: String, accessKey: String = ""): Result {
        val url = notesUrl(serverAddress)
            ?: return Result(0, 0, "Set the server address first (for example http://192.168.1.20:3000).")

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
                val request = Request.Builder().url(url).post(form.build())
                    .apply { if (accessKey.isNotBlank()) header("X-Access-Key", accessKey.trim()) }
                    .build()
                val stop = http.newCall(request).execute().use { response ->
                    if (response.isSuccessful) {
                        db.markSynced(note.id)
                        sent++
                        false
                    } else if (response.code == 401) {
                        failed++
                        lastError = "The server didn't accept the access key. Check it in settings."
                        true
                    } else {
                        failed++
                        lastError = "The server answered ${response.code}."
                        false
                    }
                }
                if (stop) break
            } catch (e: Exception) {
                failed++
                lastError = "Couldn't reach the server: ${e.message ?: e.javaClass.simpleName}"
                break // the rest would fail the same way
            }
        }
        return Result(sent, failed, lastError)
    }

    companion object {
        /** Accepts "192.168.1.20:3000", "http://192.168.1.20:3000/" and the like. */
        fun notesUrl(serverAddress: String): okhttp3.HttpUrl? {
            var base = serverAddress.trim().trimEnd('/')
            if (base.isEmpty()) return null
            if (!base.startsWith("http://") && !base.startsWith("https://")) base = "http://$base"
            return "$base/api/notes".toHttpUrlOrNull()
        }
    }
}
