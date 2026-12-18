package com.example.notesphoto

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.SystemClock
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import androidx.exifinterface.media.ExifInterface
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

/**
 * Says what's in a photo, using Google's ML Kit image labelling. It runs on the phone
 * itself: no account, no cost, and the photo doesn't leave the phone for it.
 */
object PhotoLabels {
    private const val MIN_CONFIDENCE = 0.6f
    private const val MAX_LABELS = 5

    private val labeler by lazy {
        ImageLabeling.getClient(ImageLabelerOptions.Builder().setConfidenceThreshold(MIN_CONFIDENCE).build())
    }

    /**
     * Returns the things found, most likely first, like "Dog, Grass, Pet"; "" when nothing
     * was recognised; or null if the photo couldn't be read. Call it off the main thread.
     */
    fun describe(context: Context, photo: File): String? = try {
        val image = InputImage.fromFilePath(context, Uri.fromFile(photo))
        val labels = Tasks.await(labeler.process(image), 30, TimeUnit.SECONDS)
        labels.sortedByDescending { it.confidence }
            .map { it.text.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .take(MAX_LABELS)
            .joinToString(", ")
    } catch (e: Exception) {
        null
    }

    /**
     * Describes photos that haven't been looked at yet, such as ones added on the website
     * or saved before this version. They then go back to the website with the next sync.
     */
    fun describeMissing(context: Context, db: NoteDb, limit: Int = 20): Int {
        var count = 0
        for (note in db.undescribed(limit)) {
            val path = note.photoPath ?: continue
            val file = File(path)
            if (!file.exists()) continue
            val description = describe(context, file) ?: continue
            if (db.setDescription(note.id, path, description)) count++
        }
        return count
    }
}

/** Where a photo was taken: the phone's location when the camera is used, or the photo's own GPS tags. */
object PhotoPlace {
    private const val TIMEOUT_MS = 20_000L
    private const val STALE_MS = 10 * 60 * 1000L

    fun granted(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    /** The phone's location now, or a recent one, or null if location is off or not allowed. */
    @SuppressLint("MissingPermission")
    suspend fun current(context: Context): Location? {
        if (!granted(context)) return null
        val lm = context.getSystemService(LocationManager::class.java) ?: return null
        val providers = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
            add(LocationManager.GPS_PROVIDER)
            add(LocationManager.NETWORK_PROVIDER)
        }.filter { runCatching { lm.isProviderEnabled(it) }.getOrDefault(false) }
        val provider = providers.firstOrNull() ?: return null
        val fresh = withTimeoutOrNull(TIMEOUT_MS) {
            suspendCancellableCoroutine<Location?> { cont ->
                val signal = CancellationSignal()
                cont.invokeOnCancellation { signal.cancel() }
                try {
                    LocationManagerCompat.getCurrentLocation(lm, provider, signal, ContextCompat.getMainExecutor(context)) { location ->
                        if (cont.isActive) cont.resume(location)
                    }
                } catch (e: Exception) {
                    if (cont.isActive) cont.resume(null)
                }
            }
        }
        return fresh ?: lastKnown(lm, providers)
    }

    @SuppressLint("MissingPermission")
    private fun lastKnown(lm: LocationManager, providers: List<String>): Location? =
        providers.mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }
            .filter { SystemClock.elapsedRealtimeNanos() - it.elapsedRealtimeNanos < STALE_MS * 1_000_000 }
            .maxByOrNull { it.elapsedRealtimeNanos }

    /** The GPS tags in a photo file, if the camera or gallery kept them. */
    fun fromPhoto(file: File): Pair<Double, Double>? = try {
        valid(ExifInterface(file.path).latLong)
    } catch (e: Exception) {
        null
    }

    fun fromPhoto(context: Context, uri: Uri): Pair<Double, Double>? = try {
        context.contentResolver.openInputStream(uri)?.use { valid(ExifInterface(it).latLong) }
    } catch (e: Exception) {
        null
    }

    private fun valid(latLong: DoubleArray?): Pair<Double, Double>? {
        val (lat, lng) = latLong?.takeIf { it.size == 2 } ?: return null
        if (lat == 0.0 && lng == 0.0) return null
        if (lat !in -90.0..90.0 || lng !in -180.0..180.0) return null
        return lat to lng
    }

    /** Like "-26.20410, 28.04730". */
    fun format(lat: Double, lng: Double): String = "%.5f, %.5f".format(java.util.Locale.US, lat, lng)

    /** Opens the place in the phone's maps app, or Google Maps in the browser. */
    fun mapUri(lat: Double, lng: Double): Uri =
        Uri.parse("geo:$lat,$lng?q=$lat,$lng")
}
