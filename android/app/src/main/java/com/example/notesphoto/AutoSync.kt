package com.example.notesphoto

import android.content.Context
import android.net.ConnectivityManager
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * Automatic sync, run by Android's WorkManager so it carries on with the app closed:
 * - right after a note is saved, and when the app opens;
 * - when the phone is back online, if a sync was waiting for the network;
 * - every 15 minutes in the background (the shortest Android allows), to pick up new notes;
 * - again with growing gaps if the website couldn't be reached.
 */
object AutoSync {
    const val NOW = "sync-now"
    private const val PERIODIC = "sync-periodic"
    private const val VIDEOS = "sync-videos"

    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Syncs as soon as the phone is online. [force] runs it even with automatic sync off. */
    fun request(context: Context, force: Boolean = false) {
        if (!force && !SyncPrefs.auto(context)) return
        if (SyncPrefs.address(context).isBlank()) return
        val work = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(online)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        // A save during a sync queues one more run after it, so nothing is missed.
        WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.APPEND_OR_REPLACE, work)
    }

    /** Runs a sync once the phone is on Wi-Fi (or another network that isn't metered), for videos waiting. */
    fun requestOnWifi(context: Context) {
        val work = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 60, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(VIDEOS, ExistingWorkPolicy.KEEP, work)
    }

    /** Whether videos may go up now: on Wi-Fi, or on mobile data if that's allowed in Server settings. */
    fun maySendVideos(context: Context): Boolean {
        if (SyncPrefs.videosOnMobileData(context)) return true
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return false
        return cm.activeNetwork != null && !cm.isActiveNetworkMetered
    }

    /** Starts or stops the 15-minute background sync to match the setting. */
    fun schedule(context: Context) {
        val wm = WorkManager.getInstance(context)
        if (SyncPrefs.auto(context) && SyncPrefs.address(context).isNotBlank()) {
            val work = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(online)
                .build()
            wm.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, work)
        } else {
            wm.cancelUniqueWork(PERIODIC)
        }
    }
}

class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val ctx = applicationContext
        val address = SyncPrefs.address(ctx)
        if (address.isBlank()) return@withContext Result.success()
        val db = NoteDb.shared(ctx)
        val client = SyncClient(db, Photos.dir(ctx))
        val videos = AutoSync.maySendVideos(ctx)
        var result = client.sync(address, SyncPrefs.key(ctx), SyncPrefs.since(ctx),
            deletedSince = SyncPrefs.deletedSince(ctx), sendVideos = videos)
        result.movedTo?.let { SyncPrefs.setAddress(ctx, it) }
        SyncPrefs.setSince(ctx, result.since)
        SyncPrefs.setDeletedSince(ctx, result.deletedSince)
        // Follow-ups set or changed on the website get their reminders here.
        Reminders.scheduleAll(ctx, db)
        // Say what's in photos that came from the website, or were saved before recognition
        // was added. The descriptions then go back up in the rounds below.
        PhotoLabels.describeMissing(ctx, db)
        // Notes saved while this ran go up straight away.
        val received = result.received
        var sent = result.sent
        var rounds = 0
        while (result.error == null && db.unsyncedCount() > 0 && rounds++ < 3) {
            result = client.sync(SyncPrefs.address(ctx), SyncPrefs.key(ctx), SyncPrefs.since(ctx), receive = false,
                deletedSince = SyncPrefs.deletedSince(ctx), sendVideos = videos)
            sent += result.sent
        }
        // Videos left for Wi-Fi go up by themselves once the phone is on it.
        if (result.videosWaiting > 0 && !videos) AutoSync.requestOnWifi(ctx)
        SyncPrefs.record(ctx, result.copy(sent = sent, received = received))
        if (result.offline && runAttemptCount < 8) Result.retry() else Result.success()
    }
}

/** Settings and the last sync's outcome, kept in the app's preferences. */
object SyncPrefs {
    private const val PREFS = "settings"
    private const val KEY_SERVER = "server_address"
    private const val KEY_ACCESS = "access_key"
    private const val KEY_AUTO = "auto_sync"
    private const val KEY_SINCE = "receive_since"
    private const val KEY_LAST_AT = "last_sync_at"
    private const val KEY_LAST_ERROR = "last_sync_error"
    private const val KEY_LAST_MESSAGE = "last_sync_message"
    private const val KEY_ASKED_LOCATION = "asked_location"
    private const val KEY_LAST_CATEGORY = "last_category"
    private const val KEY_DELETED_SINCE = "deleted_since"
    private const val KEY_VIDEOS_MOBILE = "videos_on_mobile_data"

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun address(c: Context): String = prefs(c).getString(KEY_SERVER, "") ?: ""
    fun key(c: Context): String = prefs(c).getString(KEY_ACCESS, "") ?: ""
    fun auto(c: Context): Boolean = prefs(c).getBoolean(KEY_AUTO, true)
    fun since(c: Context): Long = prefs(c).getLong(KEY_SINCE, 0)
    fun lastAt(c: Context): Long = prefs(c).getLong(KEY_LAST_AT, 0)
    fun lastError(c: Context): String? = prefs(c).getString(KEY_LAST_ERROR, null)
    fun lastMessage(c: Context): String? = prefs(c).getString(KEY_LAST_MESSAGE, null)

    /** Whether the app has already asked once to use the phone's location for photos. */
    fun askedLocation(c: Context): Boolean = prefs(c).getBoolean(KEY_ASKED_LOCATION, false)
    fun setAskedLocation(c: Context) = prefs(c).edit().putBoolean(KEY_ASKED_LOCATION, true).apply()

    /** The category last saved to or looked at, which a new note starts in; null for none. */
    fun lastCategory(c: Context): String? = prefs(c).getString(KEY_LAST_CATEGORY, null)?.takeIf { it.isNotBlank() }
    fun setLastCategory(c: Context, category: String?) = prefs(c).edit().putString(KEY_LAST_CATEGORY, category ?: "").apply()

    fun deletedSince(c: Context): Long = prefs(c).getLong(KEY_DELETED_SINCE, 0)
    fun setDeletedSince(c: Context, since: Long) = prefs(c).edit().putLong(KEY_DELETED_SINCE, since).apply()

    /** Whether videos may go up on mobile data. Off: they wait for Wi-Fi. */
    fun videosOnMobileData(c: Context): Boolean = prefs(c).getBoolean(KEY_VIDEOS_MOBILE, false)
    fun setVideosOnMobileData(c: Context, on: Boolean) = prefs(c).edit().putBoolean(KEY_VIDEOS_MOBILE, on).apply()

    fun setAddress(c: Context, address: String) = prefs(c).edit().putString(KEY_SERVER, address.trim()).apply()
    fun setSince(c: Context, since: Long) = prefs(c).edit().putLong(KEY_SINCE, since).apply()

    /** Saves the settings. A different website starts from scratch: everything goes up and comes down. */
    fun save(c: Context, db: NoteDb, address: String, key: String, auto: Boolean) {
        val newAddress = address.trim()
        val changed = newAddress.trimEnd('/') != address(c).trim().trimEnd('/')
        if (changed) db.markAllUnsynced()
        prefs(c).edit()
            .putString(KEY_SERVER, newAddress)
            .putString(KEY_ACCESS, key.trim())
            .putBoolean(KEY_AUTO, auto)
            .apply {
                if (changed) {
                    putLong(KEY_SINCE, 0)
                    putLong(KEY_DELETED_SINCE, 0)
                    remove(KEY_LAST_ERROR)
                    remove(KEY_LAST_AT)
                }
            }
            .apply()
    }

    fun record(c: Context, r: SyncClient.Result) {
        val message = when {
            r.error != null && (r.sent > 0 || r.received > 0) -> "Sent ${r.sent}, received ${r.received}. ${r.error}"
            r.error != null -> r.error
            r.sent == 0 && r.received == 0 -> "Everything is up to date."
            else -> listOfNotNull(
                r.sent.takeIf { it > 0 }?.let { if (it == 1) "Sent 1 note" else "Sent $it notes" },
                r.received.takeIf { it > 0 }?.let { if (it == 1) "received 1" else "received $it" },
            ).joinToString(", ").replaceFirstChar { it.uppercase() } + "."
        }
        prefs(c).edit()
            .putString(KEY_LAST_MESSAGE, message)
            .apply { if (r.error == null) { putLong(KEY_LAST_AT, System.currentTimeMillis()); remove(KEY_LAST_ERROR) } else putString(KEY_LAST_ERROR, r.error) }
            .apply()
    }
}
