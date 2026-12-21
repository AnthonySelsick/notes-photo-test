package com.example.notesphoto

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** Categories offered from the start; any made on the phone or the website join them. */
internal val STARTING_CATEGORIES = listOf("Midrand building", "Home", "Doornfontein buildings")

/** "  midrand   building " -> "midrand building"; at most 60 characters; blank -> null (no category). */
internal fun cleanCategory(name: String?): String? =
    name?.replace(Regex("\\s+"), " ")?.trim()?.take(60)?.ifEmpty { null }

/** The starting categories and the ones in use, A to Z, each name once whatever its capitals. */
internal fun categoryNames(inUse: List<String>): List<String> {
    val names = mutableListOf<String>()
    for (name in STARTING_CATEGORIES + inUse) {
        if (names.none { it.equals(name, ignoreCase = true) }) names += name
    }
    return names.sortedWith(String.CASE_INSENSITIVE_ORDER)
}

/** A button showing the note's category; tapping it lists the categories and offers a new one. */
@Composable
internal fun CategoryPicker(
    category: String?,
    names: List<String>,
    enabled: Boolean,
    onPick: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var open by remember { mutableStateOf(false) }
    var naming by remember { mutableStateOf(false) }
    Box(modifier) {
        OutlinedButton(enabled = enabled, onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
            Icon(AppIcons.Folder, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text(category ?: "No category", maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(text = { Text("No category") }, onClick = { open = false; onPick(null) })
            for (name in names) {
                DropdownMenuItem(
                    text = { Text(name) },
                    leadingIcon = { Icon(AppIcons.Folder, contentDescription = null, modifier = Modifier.size(18.dp)) },
                    onClick = { open = false; onPick(name) },
                )
            }
            HorizontalDivider()
            DropdownMenuItem(text = { Text("New category…") }, onClick = { open = false; naming = true })
        }
    }
    if (naming) {
        var typed by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { naming = false },
            title = { Text("New category") },
            text = {
                OutlinedTextField(
                    value = typed,
                    onValueChange = { typed = it.take(60) },
                    singleLine = true,
                    placeholder = { Text("For example Sandton office") },
                )
            },
            confirmButton = {
                TextButton(enabled = cleanCategory(typed) != null, onClick = {
                    naming = false
                    val clean = cleanCategory(typed)
                    // "home" goes into an existing "Home" rather than making a second one.
                    onPick(names.firstOrNull { it.equals(clean, ignoreCase = true) } ?: clean)
                }) { Text("Use it") }
            },
            dismissButton = { TextButton(onClick = { naming = false }) { Text("Cancel") } },
        )
    }
}
