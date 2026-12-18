package com.example.notesphoto

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import android.text.format.DateUtils
import java.io.File
import java.text.DateFormat
import java.util.Calendar
import java.util.Date

@Composable
internal fun HomeScreen(
    db: NoteDb,
    reload: Int,
    syncing: Boolean,
    modifier: Modifier,
    onOpen: (String) -> Unit,
    onNew: (camera: Boolean) -> Unit,
    onAllNotes: () -> Unit,
    onSync: () -> Unit,
    onSettings: () -> Unit,
) {
    val context = LocalContext.current
    var notes by remember { mutableStateOf<List<Note>?>(null) }
    LaunchedEffect(reload) { notes = withContext(Dispatchers.IO) { db.list("") } }
    val all = notes.orEmpty()
    val waiting = all.count { !it.synced }
    val hasServer = remember(reload) { SyncPrefs.address(context).isNotBlank() }
    val syncError = remember(reload, syncing) { if (hasServer) SyncPrefs.lastError(context) else null }
    val status = remember(reload, syncing, waiting) {
        val lastAt = SyncPrefs.lastAt(context)
        when {
            syncing -> "Syncing…"
            !SyncPrefs.auto(context) -> if (waiting > 0) "Auto sync off, $waiting waiting" else "Auto sync off"
            syncError != null -> "Not synced"
            waiting > 0 -> "$waiting waiting"
            lastAt > 0 -> "Synced " + DateUtils.getRelativeTimeSpanString(
                lastAt, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS,
            )
            else -> "Not synced yet"
        }
    }

    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Banner(total = all.size, photos = all.count { it.photoPath != null }, waiting = waiting)

        // A search box that opens the full list, where the searching happens.
        Surface(
            onClick = onAllNotes,
            shape = RoundedCornerShape(28.dp),
            color = MaterialTheme.colorScheme.surfaceVariant,
            modifier = Modifier.padding(horizontal = 16.dp).fillMaxWidth(),
        ) {
            Row(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Search, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.width(12.dp))
                Text("Search your notes", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        if (!hasServer) {
            Card(
                onClick = onSettings,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.tertiaryContainer),
                modifier = Modifier.padding(horizontal = 16.dp).fillMaxWidth(),
            ) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Warning, contentDescription = null, tint = MaterialTheme.colorScheme.onTertiaryContainer)
                    Spacer(Modifier.width(12.dp))
                    Text(
                        "Add your website's address to sync notes there. Tap to set it up.",
                        color = MaterialTheme.colorScheme.onTertiaryContainer,
                    )
                }
            }
        } else if (syncError != null && !syncing) {
            Card(
                onClick = onSync,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                modifier = Modifier.padding(horizontal = 16.dp).fillMaxWidth(),
            ) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Warning, contentDescription = null, tint = MaterialTheme.colorScheme.onErrorContainer)
                    Spacer(Modifier.width(12.dp))
                    Text(
                        "$syncError Tap to try now.",
                        color = MaterialTheme.colorScheme.onErrorContainer,
                    )
                }
            }
        }

        SectionTitle("Quick actions")
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Tile("New note", "Write something down", Icons.Default.Add, MaterialTheme.colorScheme.primaryContainer,
                    MaterialTheme.colorScheme.onPrimaryContainer, Modifier.weight(1f)) { onNew(false) }
                Tile("Photo note", "Open the camera", AppIcons.Camera, MaterialTheme.colorScheme.tertiaryContainer,
                    MaterialTheme.colorScheme.onTertiaryContainer, Modifier.weight(1f)) { onNew(true) }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Tile("All notes", if (all.size == 1) "1 note" else "${all.size} notes", Icons.AutoMirrored.Filled.List,
                    MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.colorScheme.onSecondaryContainer,
                    Modifier.weight(1f), onClick = onAllNotes)
                Tile(
                    "Sync now",
                    status,
                    AppIcons.Upload, MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.colorScheme.onSurfaceVariant,
                    Modifier.weight(1f), onClick = onSync,
                )
            }
        }

        Row(Modifier.padding(start = 20.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Recent", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            if (all.isNotEmpty()) TextButton(onClick = onAllNotes) { Text("See all") }
        }
        if (notes != null && all.isEmpty()) {
            Text(
                "Your notes will show up here. Start with a new note or a photo.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 20.dp),
            )
        } else {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(all.take(10), key = { it.id }) { note -> RecentCard(note) { onOpen(note.id) } }
            }
        }
    }
}

private fun greeting(): String = when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
    in 5..11 -> "Good morning"
    in 12..17 -> "Good afternoon"
    else -> "Good evening"
}

@Composable
private fun Banner(total: Int, photos: Int, waiting: Int) {
    Box(
        Modifier
            .padding(horizontal = 16.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(28.dp))
            .background(BrandGradient),
    ) {
        // Two soft circles for a bit of depth.
        Box(Modifier.size(180.dp).align(Alignment.TopEnd).padding(start = 60.dp, bottom = 60.dp)
            .background(Color.White.copy(alpha = 0.10f), CircleShape))
        Box(Modifier.size(120.dp).align(Alignment.BottomStart).padding(end = 40.dp, top = 40.dp)
            .background(Color.White.copy(alpha = 0.08f), CircleShape))
        Column(Modifier.padding(24.dp)) {
            Text(greeting(), color = Color.White, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            Text(
                DateFormat.getDateInstance(DateFormat.FULL).format(Date()),
                color = Color.White.copy(alpha = 0.85f),
                style = MaterialTheme.typography.bodyMedium,
            )
            Spacer(Modifier.height(20.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Stat(total, "notes")
                Stat(photos, "photos")
                Stat(waiting, "to send")
            }
        }
    }
}

@Composable
private fun Stat(value: Int, label: String) {
    Column(
        Modifier
            .background(Color.White.copy(alpha = 0.18f), RoundedCornerShape(16.dp))
            .padding(horizontal = 14.dp, vertical = 10.dp),
    ) {
        Text(value.toString(), color = Color.White, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        Text(label, color = Color.White.copy(alpha = 0.85f), style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier.padding(horizontal = 20.dp),
    )
}

@Composable
private fun Tile(
    title: String,
    subtitle: String,
    icon: ImageVector,
    container: Color,
    content: Color,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    Card(
        onClick = onClick,
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = container, contentColor = content),
        modifier = modifier.height(120.dp),
    ) {
        Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.SpaceBetween) {
            Box(
                Modifier.size(40.dp).background(content.copy(alpha = 0.12f), CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, modifier = Modifier.size(22.dp))
            }
            Column {
                Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = content.copy(alpha = 0.75f))
            }
        }
    }
}

@Composable
private fun RecentCard(note: Note, onClick: () -> Unit) {
    Card(
        shape = RoundedCornerShape(20.dp),
        modifier = Modifier.width(160.dp).height(200.dp).clickable(onClick = onClick),
    ) {
        Column {
            if (note.photoPath != null) {
                AsyncImage(
                    model = File(note.photoPath),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().height(110.dp),
                )
            } else {
                Box(
                    Modifier.fillMaxWidth().height(110.dp).background(
                        Brush.linearGradient(
                            listOf(MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.secondaryContainer),
                        ),
                    ),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        note.text.take(1).uppercase().ifBlank { "•" },
                        style = MaterialTheme.typography.displaySmall,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                    )
                }
            }
            Column(Modifier.padding(12.dp)) {
                Text(
                    note.text.ifBlank { note.caption?.takeIf { it.isNotBlank() } ?: note.description?.takeIf { it.isNotBlank() } ?: "Photo" },
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(note.createdAt)),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}
