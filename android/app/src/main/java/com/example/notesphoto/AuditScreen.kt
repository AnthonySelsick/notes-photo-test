package com.example.notesphoto

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import org.json.JSONArray
import java.io.IOException
import java.text.DateFormat
import java.util.Date
import java.util.concurrent.TimeUnit

/** One line of the website's audit log: a note added or changed, or a sign-in on the website. */
internal data class AuditEntry(
    val id: Long,
    val at: Long,
    val action: String,
    val noteId: String?,
    val source: String,
    val device: String?,
    val ip: String?,
    val summary: String?,
    val details: String?,
)

/** Reads the audit log from the website. Runs off the main thread. */
internal object AuditLog {
    const val PAGE = 50

    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    class Failed(message: String) : Exception(message)

    /** filter is null for everything, or a comma list of actions. */
    fun load(address: String, key: String, filter: String?, before: Long?): List<AuditEntry> {
        val base = SyncClient.notesUrl(address)?.resolve("audit")
            ?: throw Failed("Add your website's address in Server settings first.")
        val url = base.newBuilder()
            .addQueryParameter("limit", PAGE.toString())
            .apply {
                if (filter != null) addQueryParameter("action", filter)
                if (before != null) addQueryParameter("before", before.toString())
            }
            .build()
        val request = SyncClient.request(url, key).get().build()
        val body = try {
            http.newCall(request).execute().use { response ->
                when {
                    response.code == 401 -> throw Failed("The access key isn't right. Check it in Server settings.")
                    response.code == 404 -> throw Failed("Your website doesn't have the audit log yet. It arrives with its next update.")
                    !response.isSuccessful -> throw Failed("The website answered with error ${response.code}. Try again in a minute.")
                    else -> response.body?.string().orEmpty()
                }
            }
        } catch (e: IOException) {
            throw Failed("Couldn't reach your website. Check your connection and try again.")
        }
        val array = try {
            JSONArray(body)
        } catch (e: org.json.JSONException) {
            throw Failed("The website sent something unexpected. Check the address in Server settings.")
        }
        return (0 until array.length()).map { i ->
            val o = array.getJSONObject(i)
            fun text(name: String) = if (o.isNull(name)) null else o.optString(name).ifBlank { null }
            AuditEntry(
                id = o.getLong("id"),
                at = o.getLong("at"),
                action = o.getString("action"),
                noteId = text("noteId"),
                source = o.optString("source", "phone"),
                device = text("device"),
                ip = text("ip"),
                summary = text("summary"),
                details = text("details"),
            )
        }
    }
}

private enum class AuditFilter(val label: String, val actions: String?) {
    All("Everything", null),
    Added("Added", "created"),
    Changed("Changed", "updated"),
    SignIns("Sign-ins", "signin,signin_failed,signout"),
}

@Composable
internal fun AuditScreen(db: NoteDb, reload: Int, modifier: Modifier, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var filterName by rememberSaveable { mutableStateOf(AuditFilter.All.name) }
    val filter = AuditFilter.valueOf(filterName)
    var entries by remember { mutableStateOf<List<AuditEntry>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var done by remember { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }

    // Each fresh load gets a number, so an answer for an old filter is thrown away.
    val generation = remember { intArrayOf(0) }

    fun load(more: Boolean) {
        if (more && loading) return
        val mine = if (more) generation[0] else ++generation[0]
        loading = true
        error = null
        val before = if (more) entries.lastOrNull()?.id else null
        val actions = filter.actions
        scope.launch {
            try {
                val page = withContext(Dispatchers.IO) {
                    AuditLog.load(SyncPrefs.address(context), SyncPrefs.key(context), actions, before)
                }
                if (mine != generation[0]) return@launch
                entries = if (more) entries + page else page
                done = page.size < AuditLog.PAGE
            } catch (e: AuditLog.Failed) {
                if (mine == generation[0]) error = e.message
            } finally {
                if (mine == generation[0]) loading = false
            }
        }
    }

    // Load again when the filter changes, after each sync, and on the refresh button.
    LaunchedEffect(filterName, reload, refresh) { load(more = false) }

    Column(modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                for (f in AuditFilter.entries) {
                    FilterChip(selected = f == filter, onClick = { if (f != filter) { entries = emptyList(); filterName = f.name } }, label = { Text(f.label) })
                }
            }
            if (loading && entries.isNotEmpty()) {
                CircularProgressIndicator(Modifier.padding(12.dp).size(22.dp), strokeWidth = 2.dp)
            } else {
                IconButton(onClick = { refresh++ }) { Icon(Icons.Default.Refresh, contentDescription = "Refresh") }
            }
        }

        when {
            entries.isEmpty() && loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            entries.isEmpty() && error != null -> Message("Couldn't load the audit log", error!!) {
                OutlinedButton(onClick = { refresh++ }) { Text("Try again") }
            }
            entries.isEmpty() -> Message(
                if (filter == AuditFilter.All) "Nothing logged yet" else "Nothing matches",
                if (filter == AuditFilter.All) "Notes added or changed, here or on the website, show up here." else "Try another filter.",
            )
            else -> LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                item {
                    Text(
                        "Every note added or changed, from a phone or the website, and every sign-in on the website. Newest first.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                items(entries, key = { it.id }) { entry ->
                    val local = remember(entry.noteId, reload) { entry.noteId?.let { db.get(it) } }
                    AuditCard(entry, onClick = local?.let { { onOpen(it.id) } })
                }
                item {
                    when {
                        error != null -> Text(error!!, color = MaterialTheme.colorScheme.error)
                        !done -> TextButton(onClick = { load(more = true) }, enabled = !loading, modifier = Modifier.fillMaxWidth()) {
                            Text(if (loading) "Loading…" else "Load more")
                        }
                        else -> Text(
                            "That's everything. Changes from before the log was added aren't in it.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Message(title: String, body: String, action: (@Composable () -> Unit)? = null) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        Spacer(Modifier.padding(4.dp))
        Text(body, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        if (action != null) {
            Spacer(Modifier.padding(8.dp))
            action()
        }
    }
}

@Composable
private fun AuditCard(entry: AuditEntry, onClick: (() -> Unit)?) {
    val dark = MaterialTheme.colorScheme.background.run { red + green + blue } < 1.5f
    val (label, color) = when (entry.action) {
        "created" -> "Added" to if (dark) Color(0xFF4ADE80) else Color(0xFF15803D)
        "updated" -> "Changed" to MaterialTheme.colorScheme.primary
        "signin" -> "Signed in" to MaterialTheme.colorScheme.onSurfaceVariant
        "signout" -> "Signed out" to MaterialTheme.colorScheme.onSurfaceVariant
        "signin_failed" -> "Sign-in failed" to MaterialTheme.colorScheme.error
        else -> entry.action to MaterialTheme.colorScheme.onSurfaceVariant
    }
    val time = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(entry.at))
    val ago = DateUtils.getRelativeTimeSpanString(entry.at, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString()
    Card(
        modifier = Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    label,
                    color = color,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier
                        .background(color.copy(alpha = 0.12f), RoundedCornerShape(50))
                        .padding(horizontal = 10.dp, vertical = 3.dp),
                )
                Spacer(Modifier.weight(1f))
                Text(ago, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (entry.noteId != null) {
                Text(
                    entry.summary ?: "Photo note",
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    color = if (onClick != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                )
            }
            val from = if (entry.source == "website") "Website" else "Phone"
            Text(
                listOfNotNull(from, entry.device).joinToString(" · "),
                style = MaterialTheme.typography.bodyMedium,
            )
            val extra = listOfNotNull(entry.details, entry.ip?.let { "IP $it" }, time).joinToString(" · ")
            Text(extra, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
