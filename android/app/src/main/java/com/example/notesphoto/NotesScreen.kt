package com.example.notesphoto

import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.text.DateFormat
import java.util.Date

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun NotesScreen(db: NoteDb, reload: Int, modifier: Modifier, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    var query by rememberSaveable { mutableStateOf("") }
    // null = every category; NoteDb.NO_CATEGORY = notes with none; else a category's name.
    var category by rememberSaveable { mutableStateOf<String?>(null) }
    // Only open follow-ups, soonest first.
    var followUps by rememberSaveable { mutableStateOf(false) }
    var openFollowUps by remember { mutableStateOf(0) }
    var notes by remember { mutableStateOf(emptyList<Note>()) }
    var inUse by remember { mutableStateOf(emptyList<Pair<String, Int>>()) }
    var withoutCategory by remember { mutableStateOf(0) }

    LaunchedEffect(query, category, followUps, reload) {
        val (found, used, none) = withContext(Dispatchers.IO) {
            Triple(db.list(query, category, followUps), db.categories(), db.countWithoutCategory())
        }
        notes = found
        inUse = used
        withoutCategory = none
        openFollowUps = withContext(Dispatchers.IO) { db.openFollowUps().size }
    }

    fun pick(c: String?) {
        category = c
        // A new note starts in the category being looked at.
        if (c != null && c != NoteDb.NO_CATEGORY) SyncPrefs.setLastCategory(context, c)
    }

    Column(modifier.fillMaxSize()) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            placeholder = { Text("Search notes") },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
            singleLine = true,
            shape = RoundedCornerShape(28.dp),
        )
        // One chip per category, to see just its notes.
        val counts = inUse.associate { it.first.lowercase() to it.second }
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            FilterChip(selected = category == null && !followUps, onClick = { pick(null); followUps = false }, label = { Text("All") })
            FilterChip(
                selected = followUps,
                onClick = { followUps = !followUps },
                label = { Text(if (openFollowUps > 0) "Follow-ups  $openFollowUps" else "Follow-ups") },
                leadingIcon = { Icon(AppIcons.Flag, contentDescription = null, modifier = Modifier.size(16.dp)) },
            )
            for (name in categoryNames(inUse.map { it.first })) {
                val n = counts[name.lowercase()] ?: 0
                FilterChip(
                    selected = category != null && category.equals(name, ignoreCase = true),
                    onClick = { pick(if (category.equals(name, ignoreCase = true)) null else name) },
                    label = { Text(if (n > 0) "$name  $n" else name) },
                    leadingIcon = { Icon(AppIcons.Folder, contentDescription = null, modifier = Modifier.size(16.dp)) },
                )
            }
            FilterChip(
                selected = category == NoteDb.NO_CATEGORY,
                onClick = { pick(if (category == NoteDb.NO_CATEGORY) null else NoteDb.NO_CATEGORY) },
                label = { Text(if (withoutCategory > 0) "No category  $withoutCategory" else "No category") },
            )
        }
        if (notes.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
                Text(
                    when {
                        query.isNotBlank() -> "No notes match \"$query\"."
                        followUps -> "No open follow-ups. Switch on Follow up in a note to add one."
                        category == NoteDb.NO_CATEGORY -> "Every note has a category."
                        category != null -> "No notes in $category yet. Tap New note to add one; it starts in this category."
                        else -> "No notes yet. Tap New note to add one."
                    },
                    style = MaterialTheme.typography.bodyLarge,
                )
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 96.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(notes, key = { it.id }) { note -> NoteRow(note, onClick = { onOpen(note.id) }) }
            }
        }
    }
}

@Composable
private fun NoteRow(note: Note, onClick: () -> Unit) {
    Card(onClick = onClick, shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            if (note.photoPath != null) {
                AsyncImage(
                    model = File(note.photoPath),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.size(64.dp).clip(RoundedCornerShape(12.dp)),
                )
                Spacer(Modifier.width(12.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(
                    note.text.ifBlank { note.caption?.takeIf { it.isNotBlank() } ?: note.description?.takeIf { it.isNotBlank() } ?: if (note.photoPath == null && note.videos > 0) "(video only)" else "(photo only)" },
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodyLarge,
                )
                // What's in the photo, under the note's own words: the website's sentence, or the labels.
                val about = (note.caption?.takeIf { it.isNotBlank() } ?: note.description?.takeIf { it.isNotBlank() })
                    ?.takeIf { note.text.isNotBlank() }
                if (about != null) {
                    Text(
                        about,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                if (note.dueAt != null) {
                    Text(
                        when {
                            note.done -> "Follow-up done"
                            note.isOverdue -> "Overdue · ${formatDate(note.dueAt)}"
                            else -> "Follow up ${formatDate(note.dueAt)}"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = if (note.isOverdue) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.tertiary,
                    )
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    (note.category?.let { "$it  ·  " } ?: "") +
                        (if (note.extraPhotos > 0) "+${note.extraPhotos} photos  ·  " else "") +
                        (if (note.videos > 0) (if (note.videos == 1) "1 video  ·  " else "${note.videos} videos  ·  ") else "") +
                        formatDate(note.createdAt) + (if (note.hasLocation) "  ·  location" else "") +
                        if (note.synced) "" else "  ·  not sent yet",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

internal fun formatDate(millis: Long): String =
    DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(millis))
