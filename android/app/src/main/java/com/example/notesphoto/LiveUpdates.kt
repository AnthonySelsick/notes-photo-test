package com.example.notesphoto

import android.content.Context
import android.os.Handler
import android.os.Looper
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Instant updates while the app is open: keeps a connection to the website's
 * /api/events stream, and syncs the moment the website says a note was saved.
 * With the app closed, Firebase push does the same job (see Push.kt).
 */
object LiveUpdates {
    private const val MAX_WAIT = 60_000L

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        // The website sends a ping every 25 seconds, so a longer silence means the connection is gone.
        .readTimeout(70, TimeUnit.SECONDS)
        .build()
    private val main = Handler(Looper.getMainLooper())

    @Volatile private var generation = 0
    private var call: Call? = null
    private var appContext: Context? = null
    private val syncSoon = Runnable { appContext?.let { AutoSync.request(it) } }

    /** Starts listening, if automatic sync is on and a website is set. Safe to call twice. */
    @Synchronized
    fun start(context: Context) {
        val app = context.applicationContext
        appContext = app
        if (call != null || running) return
        running = true
        val mine = ++generation
        Thread({ listen(app, mine) }, "live-updates").apply { isDaemon = true }.start()
    }

    /** Stops listening, for example when the app goes to the background. */
    @Synchronized
    fun stop() {
        running = false
        generation++
        call?.cancel()
        call = null
        main.removeCallbacks(syncSoon)
    }

    /** Picks up new settings. */
    fun restart(context: Context) {
        stop()
        start(context)
    }

    @Volatile private var running = false

    private fun current(mine: Int) = generation == mine

    // Several notes saved together give one sync.
    private fun requestSync() {
        main.removeCallbacks(syncSoon)
        main.postDelayed(syncSoon, 700)
    }

    private fun listen(app: Context, mine: Int) {
        var wait = 2_000L
        try {
            while (current(mine)) {
                if (!SyncPrefs.auto(app)) return
                val url = SyncClient.notesUrl(SyncPrefs.address(app))?.resolve("events") ?: return
                val key = SyncPrefs.key(app).trim()
                val request = Request.Builder()
                    .url(url)
                    .header("Accept", "text/event-stream")
                    .apply { if (key.isNotEmpty()) header("X-Access-Key", key) }
                    .build()
                val c = client.newCall(request)
                synchronized(this) {
                    if (!current(mine)) return
                    call = c
                }
                try {
                    c.execute().use { res ->
                        when {
                            // Wrong key: the sync shows the error; check again now and then.
                            res.code == 401 -> wait = MAX_WAIT
                            // An older website without live updates, or not reachable right now.
                            !res.isSuccessful -> Unit
                            else -> {
                                wait = 2_000L
                                // Catch up on anything saved while we weren't connected.
                                requestSync()
                                val source = res.body!!.source()
                                var event: String? = null
                                while (current(mine)) {
                                    val line = source.readUtf8Line() ?: break
                                    when {
                                        line.startsWith("event:") -> event = line.substring(6).trim()
                                        line.isEmpty() -> {
                                            if (event == "note") requestSync()
                                            event = null
                                        }
                                    }
                                }
                            }
                        }
                    }
                } catch (e: IOException) {
                    // Offline, or the connection dropped. Try again below.
                } finally {
                    synchronized(this) { if (call === c) call = null }
                }
                if (!current(mine)) return
                Thread.sleep(wait)
                wait = (wait * 2).coerceAtMost(MAX_WAIT)
            }
        } catch (e: InterruptedException) {
        } finally {
            synchronized(this) { if (current(mine)) running = false }
        }
    }
}
