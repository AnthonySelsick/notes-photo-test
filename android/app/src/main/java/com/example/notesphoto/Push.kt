package com.example.notesphoto

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Push through Firebase Cloud Messaging, so new notes arrive with the app closed.
 * It's on only when the app was built with google-services.json from a Firebase
 * project (see the README). The push carries no note text: it only says "sync now",
 * and the app then fetches the note from the website with its access key.
 */
object Push {
    private const val TOPIC = "notes"

    /** True when the app was built with a Firebase project. */
    fun available(context: Context): Boolean =
        try {
            FirebaseApp.getApps(context).isNotEmpty()
        } catch (e: Exception) {
            false
        }

    /** Signs this phone up for pushes when automatic sync is on, and off again when it isn't. */
    fun setup(context: Context) {
        if (!available(context)) return
        try {
            val messaging = FirebaseMessaging.getInstance()
            if (SyncPrefs.auto(context) && SyncPrefs.address(context).isNotBlank()) {
                messaging.subscribeToTopic(TOPIC)
            } else {
                messaging.unsubscribeFromTopic(TOPIC)
            }
        } catch (e: Exception) {
            // No Google Play services on this phone: live updates and the 15-minute check still work.
        }
    }
}

class NotesMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        if (message.data["type"] == "sync") AutoSync.request(applicationContext)
    }

    override fun onNewToken(token: String) {
        Push.setup(applicationContext)
    }
}
