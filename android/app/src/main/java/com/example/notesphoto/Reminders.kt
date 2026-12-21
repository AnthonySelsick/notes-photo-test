package com.example.notesphoto

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit

/**
 * Follow-up reminders: a notification on this phone when a note's follow-up is due.
 * Each note's reminder is set again whenever it changes here or comes from the website,
 * and checks the note when it fires, so a follow-up done or moved meanwhile stays quiet.
 */
object Reminders {
    private const val CHANNEL = "followups"
    const val EXTRA_NOTE = "openNote"

    private fun name(id: String) = "reminder-$id"

    /** Sets, moves or cancels the reminder for one note. */
    fun schedule(context: Context, note: Note) {
        val wm = WorkManager.getInstance(context)
        val due = note.dueAt
        if (due == null || note.done || due < System.currentTimeMillis() - 60_000) {
            wm.cancelUniqueWork(name(note.id))
            return
        }
        val work = OneTimeWorkRequestBuilder<ReminderWorker>()
            .setInitialDelay((due - System.currentTimeMillis()).coerceAtLeast(0), TimeUnit.MILLISECONDS)
            .setInputData(workDataOf("id" to note.id, "dueAt" to due))
            .build()
        wm.enqueueUniqueWork(name(note.id), ExistingWorkPolicy.REPLACE, work)
    }

    fun cancel(context: Context, id: String) {
        WorkManager.getInstance(context).cancelUniqueWork(name(id))
    }

    /** Sets the reminders for every open follow-up still to come, after a sync. */
    fun scheduleAll(context: Context, db: NoteDb) {
        val now = System.currentTimeMillis()
        for (note in db.openFollowUps()) if ((note.dueAt ?: 0) > now) schedule(context, note)
    }

    /** Android 13 and later ask before an app shows notifications. */
    fun allowed(context: Context): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    internal fun show(context: Context, note: Note) {
        if (!allowed(context)) return
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, "Follow-ups", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "A reminder when a note's follow-up is due"
            }
        )
        val open = Intent(context, MainActivity::class.java)
            .putExtra(EXTRA_NOTE, note.id)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(
            context, note.id.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val title = note.text.lineSequence().firstOrNull { it.isNotBlank() }?.take(80)
            ?: note.caption ?: note.description ?: "A note with a photo"
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle("Follow-up due: $title")
            .setContentText(listOfNotNull(note.category, formatDate(note.dueAt ?: 0)).joinToString(" · "))
            .setStyle(NotificationCompat.BigTextStyle().bigText(note.text.ifBlank { title }))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(note.id.hashCode(), notification)
        } catch (e: SecurityException) {
            // Notifications were turned off for the app meanwhile.
        }
    }
}

class ReminderWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val id = inputData.getString("id") ?: return Result.success()
        val due = inputData.getLong("dueAt", 0)
        val note = NoteDb.shared(applicationContext).get(id) ?: return Result.success()
        // Only if it's still the same follow-up and still not done.
        if (note.dueAt == due && !note.done) Reminders.show(applicationContext, note)
        return Result.success()
    }
}
