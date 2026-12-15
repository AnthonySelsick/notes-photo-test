package com.example.notesphoto

import android.content.ActivityNotFoundException
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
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

    // A photo note opens the camera straight away, once.
    var cameraOpened by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (startWithCamera && !cameraOpened) {
            cameraOpened = true
            openCamera()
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
                OutlinedButton(enabled = !busy, onClick = { openCamera() }) { Text("Take photo") }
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
