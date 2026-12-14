package com.example.notesphoto

import android.content.ActivityNotFoundException
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.DateFormat
import java.util.Date

class MainActivity : ComponentActivity() {
    private val db by lazy { NoteDb(applicationContext) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            AppTheme {
                // null = the list; "" = a new note; anything else = the id of the note being edited.
                var editing by rememberSaveable { mutableStateOf<String?>(null) }
                val current = editing
                if (current == null) {
                    ListScreen(db, onOpen = { editing = it }, onNew = { editing = "" })
                } else {
                    EditScreen(db, noteId = current.ifEmpty { null }, onDone = { editing = null })
                }
            }
        }
    }
}

@Composable
private fun AppTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val context = LocalContext.current
    val colors = when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ->
            if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        dark -> darkColorScheme()
        else -> lightColorScheme()
    }
    MaterialTheme(colorScheme = colors, content = content)
}

private const val PREFS = "settings"
private const val KEY_SERVER = "server_address"
private const val KEY_ACCESS = "access_key"

private fun serverAddress(context: Context): String =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_SERVER, "") ?: ""

private fun accessKey(context: Context): String =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_ACCESS, "") ?: ""

private fun saveSettings(context: Context, address: String, key: String) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        .putString(KEY_SERVER, address.trim())
        .putString(KEY_ACCESS, key.trim())
        .apply()
}

// ---------------------------------------------------------------- list screen

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ListScreen(db: NoteDb, onOpen: (String) -> Unit, onNew: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    var query by rememberSaveable { mutableStateOf("") }
    var notes by remember { mutableStateOf(emptyList<Note>()) }
    var reload by remember { mutableIntStateOf(0) }
    var syncing by remember { mutableStateOf(false) }
    var showSettings by remember { mutableStateOf(false) }

    LaunchedEffect(query, reload) {
        notes = withContext(Dispatchers.IO) { db.list(query) }
    }

    fun sync() {
        syncing = true
        scope.launch {
            val result = withContext(Dispatchers.IO) { SyncClient(db).syncAll(serverAddress(context), accessKey(context)) }
            syncing = false
            reload++
            val message = when {
                result.error != null && result.sent > 0 -> "Sent ${result.sent}. ${result.error}"
                result.error != null -> result.error
                result.sent == 0 -> "Nothing new to send."
                result.sent == 1 -> "Sent 1 note."
                else -> "Sent ${result.sent} notes."
            }
            snackbar.showSnackbar(message)
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Notes") },
                actions = {
                    if (syncing) {
                        CircularProgressIndicator(Modifier.size(24.dp).padding(end = 4.dp), strokeWidth = 2.dp)
                    } else {
                        TextButton(onClick = { sync() }) { Text("Sync") }
                    }
                    IconButton(onClick = { showSettings = true }) {
                        Icon(Icons.Default.Settings, contentDescription = "Server settings")
                    }
                },
            )
        },
        floatingActionButton = {
            ExtendedFloatingActionButton(onClick = onNew) {
                Icon(Icons.Default.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("New note")
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                placeholder = { Text("Search notes") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                singleLine = true,
            )
            if (notes.isEmpty()) {
                Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
                    Text(
                        if (query.isBlank()) "No notes yet. Tap New note to add one."
                        else "No notes match \"$query\".",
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

    if (showSettings) {
        var address by remember { mutableStateOf(serverAddress(context)) }
        var key by remember { mutableStateOf(accessKey(context)) }
        AlertDialog(
            onDismissRequest = { showSettings = false },
            title = { Text("Server") },
            text = {
                Column {
                    Text("Your website's address, for example https://my-notes.azurewebsites.net, or the address the server prints on your computer.")
                    Spacer(Modifier.height(12.dp))
                    OutlinedTextField(
                        value = address,
                        onValueChange = { address = it },
                        label = { Text("Server address") },
                        singleLine = true,
                    )
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = key,
                        onValueChange = { key = it },
                        label = { Text("Access key") },
                        placeholder = { Text("Leave empty if the server has none") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    if (address.isBlank() || SyncClient.notesUrl(address) != null) {
                        saveSettings(context, address, key)
                        showSettings = false
                    } else {
                        Toast.makeText(context, "That doesn't look like an address.", Toast.LENGTH_SHORT).show()
                    }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showSettings = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun NoteRow(note: Note, onClick: () -> Unit) {
    Card(Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            if (note.photoPath != null) {
                AsyncImage(
                    model = File(note.photoPath),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.size(64.dp).clip(RoundedCornerShape(8.dp)),
                )
                Spacer(Modifier.width(12.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(
                    note.text.ifBlank { "(photo only)" },
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodyLarge,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    formatDate(note.createdAt) + if (note.synced) "" else "  ·  not sent yet",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

private fun formatDate(millis: Long): String =
    DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(millis))

// ---------------------------------------------------------------- edit screen

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun EditScreen(db: NoteDb, noteId: String?, onDone: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val original = remember(noteId) { noteId?.let { db.get(it) } }
    var text by rememberSaveable { mutableStateOf(original?.text ?: "") }
    var photoPath by rememberSaveable { mutableStateOf(original?.photoPath) }
    // The file the camera is writing to. Saved so it survives Android closing the app
    // in the background while the camera is open.
    var cameraPath by rememberSaveable { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    fun usePhoto(newPath: String) {
        // Drop a photo taken earlier in this edit; the saved note's own photo stays until Save.
        if (photoPath != original?.photoPath) Photos.delete(photoPath)
        photoPath = newPath
    }

    val takePicture = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val path = cameraPath ?: return@rememberLauncherForActivityResult
        cameraPath = null
        if (!ok) {
            Photos.delete(path)
            return@rememberLauncherForActivityResult
        }
        busy = true
        scope.launch {
            val good = withContext(Dispatchers.IO) { Photos.shrink(File(path)) }
            busy = false
            if (good) usePhoto(path) else {
                Photos.delete(path)
                Toast.makeText(context, "The camera didn't return a photo.", Toast.LENGTH_SHORT).show()
            }
        }
    }

    val pickPhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        busy = true
        scope.launch {
            val file = withContext(Dispatchers.IO) { Photos.importFrom(context, uri) }
            busy = false
            if (file != null) usePhoto(file.path)
            else Toast.makeText(context, "Couldn't read that photo.", Toast.LENGTH_SHORT).show()
        }
    }

    fun cancel() {
        if (photoPath != original?.photoPath) Photos.delete(photoPath)
        onDone()
    }

    fun save() {
        val updated = original?.copy(text = text.trim(), photoPath = photoPath, synced = false)
            ?: Note(text = text.trim(), photoPath = photoPath)
        busy = true
        scope.launch {
            withContext(Dispatchers.IO) {
                db.save(updated)
                if (original?.photoPath != null && original.photoPath != photoPath) Photos.delete(original.photoPath)
            }
            onDone()
        }
    }

    BackHandler { cancel() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (original == null) "New note" else "Edit note") },
                navigationIcon = {
                    IconButton(onClick = { cancel() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back without saving")
                    }
                },
                actions = {
                    if (original != null) {
                        IconButton(onClick = { confirmDelete = true }) {
                            Icon(Icons.Default.Delete, contentDescription = "Delete note")
                        }
                    }
                },
            )
        },
    ) { padding ->
        Column(
            Modifier.padding(padding).padding(16.dp).fillMaxSize().verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Note") },
                minLines = 3,
            )
            val shown = photoPath
            if (shown != null) {
                AsyncImage(
                    model = File(shown),
                    contentDescription = "Photo for this note",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().aspectRatio(4f / 3f).clip(RoundedCornerShape(12.dp)),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(enabled = !busy, onClick = {
                    val file = Photos.newFile(context)
                    cameraPath = file.path
                    try {
                        takePicture.launch(Photos.uriFor(context, file))
                    } catch (e: ActivityNotFoundException) {
                        cameraPath = null
                        Toast.makeText(context, "No camera app found.", Toast.LENGTH_SHORT).show()
                    }
                }) { Text("Take photo") }
                OutlinedButton(enabled = !busy, onClick = {
                    pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                }) { Text("Choose photo") }
            }
            if (shown != null) {
                TextButton(enabled = !busy, onClick = {
                    if (shown != original?.photoPath) Photos.delete(shown)
                    photoPath = null
                }) { Text("Remove photo") }
            }
            if (busy) CircularProgressIndicator()
            Button(
                enabled = !busy && (text.isNotBlank() || photoPath != null),
                onClick = { save() },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("Save") }
        }
    }

    if (confirmDelete && original != null) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Delete this note?") },
            text = { Text("It is removed from this phone. A copy already sent to the website stays there.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    scope.launch {
                        withContext(Dispatchers.IO) {
                            db.delete(original.id)
                            Photos.delete(original.photoPath)
                            if (photoPath != original.photoPath) Photos.delete(photoPath)
                        }
                        onDone()
                    }
                }) { Text("Delete") }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancel") } },
        )
    }
}
