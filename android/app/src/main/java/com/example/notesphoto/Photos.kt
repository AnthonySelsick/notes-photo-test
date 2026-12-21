package com.example.notesphoto

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import androidx.core.content.FileProvider
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.util.UUID
import kotlin.math.max

/** Photos live in the app's private storage, in a "photos" folder. */
object Photos {
    private const val MAX_SIDE = 1600

    fun dir(context: Context): File = File(context.filesDir, "photos").apply { mkdirs() }

    fun newFile(context: Context): File = File(dir(context), "${UUID.randomUUID()}.jpg")

    /** A content:// address the camera app is allowed to write to. */
    fun uriFor(context: Context, file: File): Uri =
        FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)

    /** Copies a photo picked from the gallery into app storage and shrinks it. */
    fun importFrom(context: Context, source: Uri): File? {
        val file = newFile(context)
        return try {
            context.contentResolver.openInputStream(source)?.use { input ->
                file.outputStream().use { input.copyTo(it) }
            } ?: return null
            if (shrink(file)) file else { file.delete(); null }
        } catch (e: Exception) {
            file.delete()
            null
        }
    }

    /**
     * Turns the photo upright and scales it so the longest side is at most 1600 pixels,
     * which keeps uploads quick. Returns false if the file isn't a readable picture.
     */
    fun shrink(file: File): Boolean {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return false

        var sample = 1
        while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_SIDE) sample *= 2
        val decoded = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: return false

        val rotation = try { ExifInterface(file.path).rotationDegrees } catch (e: Exception) { 0 }
        val scale = MAX_SIDE.toFloat() / max(decoded.width, decoded.height)
        val matrix = Matrix().apply {
            if (scale < 1f) postScale(scale, scale)
            if (rotation != 0) postRotate(rotation.toFloat())
        }
        val result = if (matrix.isIdentity) decoded
            else Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)

        file.outputStream().use { result.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        if (result !== decoded) result.recycle()
        decoded.recycle()
        return true
    }

    fun delete(path: String?) {
        if (path != null) File(path).delete()
    }

    // ---------------------------------------------------------------- videos

    /** The website takes videos up to 250 MB, about a minute or two from a phone camera. */
    const val VIDEO_MAX_BYTES = 250L * 1024 * 1024
    /** Videos recorded in the app stop after a minute. */
    const val VIDEO_MAX_SECONDS = 60

    fun videoDir(context: Context): File = File(context.filesDir, "videos").apply { mkdirs() }

    fun newVideoFile(context: Context): File = File(videoDir(context), "${UUID.randomUUID()}.mp4")

    /** Copies a video picked from the gallery into app storage. Returns the file and its type, or null. */
    fun importVideo(context: Context, source: Uri): Pair<File, String>? {
        val type = context.contentResolver.getType(source)?.takeIf { it.startsWith("video/") } ?: "video/mp4"
        val ext = when (type) { "video/quicktime" -> "mov"; "video/3gpp" -> "3gp"; "video/webm" -> "webm"; else -> "mp4" }
        val file = File(videoDir(context), "${UUID.randomUUID()}.$ext")
        return try {
            context.contentResolver.openInputStream(source)?.use { input ->
                file.outputStream().use { input.copyTo(it) }
            } ?: return null
            file to type
        } catch (e: Exception) {
            file.delete()
            null
        }
    }

    /** Whether a picked item is a video rather than a photo. */
    fun isVideo(context: Context, uri: Uri): Boolean = context.contentResolver.getType(uri)?.startsWith("video/") == true

}
