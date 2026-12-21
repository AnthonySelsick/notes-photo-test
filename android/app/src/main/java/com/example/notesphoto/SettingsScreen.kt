package com.example.notesphoto

import android.content.pm.PackageManager
import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp

@Composable
internal fun SettingsScreen(db: NoteDb, modifier: Modifier, onSaved: () -> Unit) {
    val context = LocalContext.current
    var address by rememberSaveable { mutableStateOf(SyncPrefs.address(context)) }
    var key by rememberSaveable { mutableStateOf(SyncPrefs.key(context)) }
    var auto by rememberSaveable { mutableStateOf(SyncPrefs.auto(context)) }
    var videosOnData by rememberSaveable { mutableStateOf(SyncPrefs.videosOnMobileData(context)) }
    val pushReady = remember { Push.available(context) }

    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            "Your notes sync with your website, so every phone set up with the same address sees the same notes.",
            style = MaterialTheme.typography.bodyLarge,
        )
        OutlinedTextField(
            value = address,
            onValueChange = { address = it },
            label = { Text("Website address") },
            placeholder = { Text("https://my-notes.azurewebsites.net") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = key,
            onValueChange = { key = it },
            label = { Text("Access key") },
            supportingText = { Text("The ACCESS_KEY you set on the website. Leave empty if it has none.") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(end = 12.dp)) {
                Text("Sync automatically", style = MaterialTheme.typography.titleMedium)
                Text(
                    "Sends a note as soon as you save it, and catches up when you're back online. " +
                        if (pushReady) {
                            "New notes from other phones arrive instantly, even with the app closed."
                        } else {
                            "New notes from other phones arrive instantly while the app is open, " +
                                "and about every 15 minutes when it's closed."
                        },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Switch(checked = auto, onCheckedChange = { auto = it })
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(end = 12.dp)) {
                Text("Send videos on mobile data", style = MaterialTheme.typography.titleMedium)
                Text(
                    "Off: videos wait for Wi-Fi, since a minute of video can be 100 MB. Notes and photos always go straight away.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Switch(checked = videosOnData, onCheckedChange = { videosOnData = it })
        }
        Button(
            onClick = {
                if (address.isBlank() || SyncClient.notesUrl(address) != null) {
                    // A different website starts from scratch: everything goes up and comes down.
                    SyncPrefs.save(context, db, address, key, auto)
                    SyncPrefs.setVideosOnMobileData(context, videosOnData)
                    AutoSync.schedule(context)
                    AutoSync.request(context)
                    LiveUpdates.restart(context)
                    Push.setup(context)
                    onSaved()
                } else {
                    Toast.makeText(context, "That doesn't look like a web address.", Toast.LENGTH_SHORT).show()
                }
            },
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Save") }
    }
}

@Composable
internal fun AboutScreen(modifier: Modifier) {
    val context = LocalContext.current
    val version = remember {
        try {
            context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: ""
        } catch (e: PackageManager.NameNotFoundException) {
            ""
        }
    }
    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Notes and Photos", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                if (version.isNotEmpty()) Text("Version $version", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    "A small test app. Notes and photos are kept on this phone in SQLite and can be searched. " +
                        "They sync with your website, where you can view and search them too.",
                )
            }
        }
    }
}
