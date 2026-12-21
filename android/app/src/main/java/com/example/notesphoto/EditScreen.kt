package com.example.notesphoto

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun EditScreen(db: NoteDb, noteId: String?, startWithCamera: Boolean, onDone: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val original = remember(noteId) { noteId?.let { db.get(it) } }
    var text by rememberSaveable { mutableStateOf(original?.text ?: "") }
    var photoPath by rememberSaveable { mutableStateOf(original?.photoPath) }
    // The file the camera is writing to. Saved so it survives Android closing the app
    // in the background while the camera is open.
    var cameraPath by rememberSaveable { mutableStateOf<String?>(null) }
    // What's in the photo (null until the phone has looked) and where it was taken.
    var description by rememberSaveable { mutableStateOf(original?.description) }
    var latitude by rememberSaveable { mutableStateOf(original?.latitude) }
    var longitude by rememberSaveable { mutableStateOf(original?.longitude) }
    // A new note starts in the category used or looked at last.
    var category by rememberSaveable { mutableStateOf(if (original == null) SyncPrefs.lastCategory(context) else original.category) }
    val pickable = remember { categoryNames(db.categories().map { it.first }) }
    var recognising by remember { mutableStateOf(false) }
    var locating by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    fun setPlace(place: Pair<Double, Double>?) {
        latitude = place?.first
        longitude = place?.second
    }

    /** Looks at the photo and fills in what's in it. */
    fun recognise(path: String) {
        description = null
        recognising = true
        scope.launch {
            val found = withContext(Dispatchers.IO) { PhotoLabels.describe(context, File(path)) }
            if (photoPath == path) {
                description = found
                recognising = false
            }
        }
    }

    /** Uses where the phone is now, for a photo just taken. */
    fun locateNow(path: String) {
        locating = true
        scope.launch {
            val here = PhotoPlace.current(context)
            if (photoPath == path) {
                if (here != null && latitude == null) setPlace(here.latitude to here.longitude)
                locating = false
            }
        }
    }

    fun usePhoto(newPath: String, place: Pair<Double, Double>?, locate: Boolean) {
        // Drop a photo taken earlier in this edit; the saved note's own photo stays until Save.
        if (photoPath != original?.photoPath) Photos.delete(photoPath)
        photoPath = newPath
        setPlace(place)
        locating = false
        recognise(newPath)
        if (place == null && locate) locateNow(newPath)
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
            // Read the camera's own GPS tags first: shrinking the photo drops them.
            val tagged = withContext(Dispatchers.IO) { PhotoPlace.fromPhoto(File(path)) }
            val good = withContext(Dispatchers.IO) { Photos.shrink(File(path)) }
            busy = false
            if (good) usePhoto(path, tagged, locate = true) else {
                Photos.delete(path)
                Toast.makeText(context, "The camera didn't return a photo.", Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun openCamera() {
        val file = Photos.newFile(context)
        cameraPath = file.path
        try {
            takePicture.launch(Photos.uriFor(context, file))
        } catch (e: ActivityNotFoundException) {
            cameraPath = null
            Toast.makeText(context, "No camera app found.", Toast.LENGTH_SHORT).show()
        }
    }

    // The first photo asks once to use the phone's location, so photos record where they were
    // taken. The camera opens either way.
    val askLocation = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        openCamera()
    }

    fun takePhoto() {
        if (PhotoPlace.granted(context) || SyncPrefs.askedLocation(context)) {
            openCamera()
        } else {
            SyncPrefs.setAskedLocation(context)
            askLocation.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
        }
    }

    // A photo note opens the camera straight away, once.
    var cameraOpened by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (startWithCamera && !cameraOpened) {
            cameraOpened = true
            takePhoto()
        }
    }

    val pickPhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        busy = true
        scope.launch {
            // A chosen photo may be old, so only its own GPS tags count, not where the phone is now.
            val tagged = withContext(Dispatchers.IO) { PhotoPlace.fromPhoto(context, uri) }
            val file = withContext(Dispatchers.IO) { Photos.importFrom(context, uri) }
            busy = false
            if (file != null) usePhoto(file.path, tagged, locate = false)
            else Toast.makeText(context, "Couldn't read that photo.", Toast.LENGTH_SHORT).show()
        }
    }

    fun cancel() {
        if (photoPath != original?.photoPath) Photos.delete(photoPath)
        onDone()
    }

    fun save() {
        val hasPhoto = photoPath != null
        val updated = (original ?: Note(text = "", photoPath = null)).copy(
            text = text.trim(),
            photoPath = photoPath,
            synced = false,
            description = if (hasPhoto) description?.trim()?.replace(Regex("\\s+"), " ")?.take(500) else null,
            latitude = if (hasPhoto) latitude else null,
            longitude = if (hasPhoto) longitude else null,
            // The website's sentence is about the saved photo; a new photo gets a new one.
            caption = if (photoPath == original?.photoPath) original?.caption else null,
            photoText = if (photoPath == original?.photoPath) original?.photoText else null,
            photoSeen = if (photoPath == original?.photoPath) original?.photoSeen else null,
            category = cleanCategory(category),
        )
        busy = true
        scope.launch {
            SyncPrefs.setLastCategory(context, updated.category)
            withContext(Dispatchers.IO) {
                db.save(updated)
                if (original?.photoPath != null && original.photoPath != photoPath) Photos.delete(original.photoPath)
            }
            // Send it straight away, or as soon as the phone is back online.
            AutoSync.request(context)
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
            CategoryPicker(
                category = category,
                names = pickable,
                enabled = !busy,
                onPick = { category = it },
                modifier = Modifier.fillMaxWidth(),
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
                OutlinedButton(enabled = !busy, onClick = { takePhoto() }) { Text("Take photo") }
                OutlinedButton(enabled = !busy, onClick = {
                    pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                }) { Text("Choose photo") }
            }
            if (shown != null) {
                PhotoDetails(
                    caption = original?.caption?.takeIf { shown == original?.photoPath && it.isNotBlank() },
                    seen = original?.photoSeen?.takeIf { shown == original?.photoPath && it.isNotBlank() },
                    photoText = original?.photoText?.takeIf { shown == original?.photoPath && it.isNotBlank() },
                    description = description,
                    recognising = recognising,
                    onDescription = { description = it },
                    onRecognise = { recognise(shown) },
                    latitude = latitude,
                    longitude = longitude,
                    locating = locating,
                    onClearPlace = { setPlace(null) },
                    onOpenMap = { lat, lng ->
                        try {
                            context.startActivity(Intent(Intent.ACTION_VIEW, PhotoPlace.mapUri(lat, lng)))
                        } catch (e: ActivityNotFoundException) {
                            Toast.makeText(context, "No maps app found.", Toast.LENGTH_SHORT).show()
                        }
                    },
                )
                TextButton(enabled = !busy, onClick = {
                    if (shown != original?.photoPath) Photos.delete(shown)
                    photoPath = null
                    description = null
                    recognising = false
                    locating = false
                    setPlace(null)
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

/** What's in the photo, which can be corrected, and where it was taken. */
@Composable
private fun PhotoDetails(
    caption: String?,
    seen: String?,
    photoText: String?,
    description: String?,
    recognising: Boolean,
    onDescription: (String) -> Unit,
    onRecognise: () -> Unit,
    latitude: Double?,
    longitude: Double?,
    locating: Boolean,
    onClearPlace: () -> Unit,
    onOpenMap: (Double, Double) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (caption != null) {
            Text(caption, style = MaterialTheme.typography.bodyLarge, fontStyle = FontStyle.Italic)
        }
        if (seen != null) {
            Text(seen, style = MaterialTheme.typography.bodyMedium)
        }
        if (photoText != null) {
            Text("Text in the photo", style = MaterialTheme.typography.labelMedium)
            SelectionContainer {
                Text(photoText, style = MaterialTheme.typography.bodyMedium, fontFamily = FontFamily.Monospace)
            }
        }
        when {
            recognising -> Text("Looking at the photo…", style = MaterialTheme.typography.bodyMedium)
            description == null -> Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Not recognised yet.", style = MaterialTheme.typography.bodyMedium)
                TextButton(onClick = onRecognise) { Text("Recognise now") }
            }
            else -> OutlinedTextField(
                value = description,
                onValueChange = onDescription,
                modifier = Modifier.fillMaxWidth(),
                label = { Text("What's in the photo") },
                placeholder = { Text("Nothing recognised") },
                singleLine = false,
                maxLines = 3,
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(AppIcons.Place, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            when {
                latitude != null && longitude != null -> {
                    Text(PhotoPlace.format(latitude, longitude), style = MaterialTheme.typography.bodyMedium)
                    TextButton(onClick = { onOpenMap(latitude, longitude) }) { Text("Map") }
                    TextButton(onClick = onClearPlace) { Text("Remove") }
                }
                locating -> Text("Finding where you are…", style = MaterialTheme.typography.bodyMedium)
                else -> Text("No location for this photo", style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}
