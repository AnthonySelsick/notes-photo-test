package com.example.notesphoto

import android.content.pm.PackageManager
import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp

@Composable
internal fun SettingsScreen(db: NoteDb, modifier: Modifier, onSaved: () -> Unit) {
    val context = LocalContext.current
    var address by rememberSaveable { mutableStateOf(serverAddress(context)) }
    var key by rememberSaveable { mutableStateOf(accessKey(context)) }

    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            "Notes are sent to your website when you tap Send to website.",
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
        Button(
            onClick = {
                if (address.isBlank() || SyncClient.notesUrl(address) != null) {
                    // A different website starts empty, so everything goes to it on the next send.
                    if (address.trim().trimEnd('/') != serverAddress(context).trim().trimEnd('/')) db.markAllUnsynced()
                    saveSettings(context, address, key)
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
                        "Send to website copies them to your website, where you can view and search them too.",
                )
            }
        }
    }
}
