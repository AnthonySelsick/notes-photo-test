package com.example.notesphoto

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.net.Uri
import android.text.format.DateFormat
import android.widget.MediaController
import android.widget.VideoView
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil3.compose.AsyncImage
import java.io.File
import java.util.Calendar

/** The note's other photos and videos as thumbnails, with buttons to add more. */
@Composable
internal fun MoreMedia(
    media: List<Media>,
    enabled: Boolean,
    onOpen: (Media) -> Unit,
    onRemove: (Media) -> Unit,
    onPick: () -> Unit,
    onPhoto: () -> Unit,
    onVideo: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            if (media.isEmpty()) "More photos and videos" else "More photos and videos (${media.size})",
            style = MaterialTheme.typography.titleSmall,
        )
        if (media.isNotEmpty()) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (m in media) {
                    Box(Modifier.size(84.dp)) {
                        val tile = Modifier.size(84.dp).clip(RoundedCornerShape(12.dp)).clickable { onOpen(m) }
                        if (m.isVideo) {
                            Box(tile.background(Color(0xFF1F2937)), contentAlignment = Alignment.Center) {
                                Icon(AppIcons.Play, contentDescription = "Play video", tint = Color.White, modifier = Modifier.size(36.dp))
                                if (m.synced == 0) {
                                    Text("Not sent yet", color = Color.White, style = MaterialTheme.typography.labelSmall,
                                        modifier = Modifier.align(Alignment.BottomCenter).padding(4.dp))
                                }
                            }
                        } else {
                            AsyncImage(model = m.path?.let(::File), contentDescription = "Photo", contentScale = ContentScale.Crop, modifier = tile)
                        }
                        IconButton(
                            onClick = { onRemove(m) },
                            enabled = enabled,
                            modifier = Modifier.align(Alignment.TopEnd).padding(2.dp).size(26.dp)
                                .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.85f), CircleShape),
                        ) { Icon(Icons.Default.Close, contentDescription = "Remove", modifier = Modifier.size(16.dp)) }
                    }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(enabled = enabled, onClick = onPick) { Text("Gallery") }
            OutlinedButton(enabled = enabled, onClick = onPhoto) { Text("Photo") }
            OutlinedButton(enabled = enabled, onClick = onVideo) {
                Icon(AppIcons.Videocam, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Video")
            }
        }
    }
}

/** A follow-up: switched on, with when it's due, and whether it's done. */
@Composable
internal fun FollowUp(
    dueAt: Long?,
    done: Boolean,
    enabled: Boolean,
    onDue: (Long?) -> Unit,
    onDone: (Boolean) -> Unit,
) {
    val context = LocalContext.current
    fun pick(start: Long) {
        val cal = Calendar.getInstance().apply { timeInMillis = start }
        DatePickerDialog(context, { _, y, mo, d ->
            TimePickerDialog(context, { _, h, mi ->
                cal.set(y, mo, d, h, mi, 0)
                cal.set(Calendar.MILLISECOND, 0)
                onDue(cal.timeInMillis)
            }, cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE), DateFormat.is24HourFormat(context)).show()
        }, cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH)).show()
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(AppIcons.Flag, contentDescription = null, modifier = Modifier.size(18.dp),
                tint = if (dueAt != null && !done && dueAt < System.currentTimeMillis()) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.width(8.dp))
            Text("Follow up", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
            Switch(checked = dueAt != null, enabled = enabled, onCheckedChange = { on ->
                if (on) {
                    // Tomorrow at 9 to start with; tap the date to change it.
                    val start = Calendar.getInstance().apply {
                        add(Calendar.DAY_OF_YEAR, 1)
                        set(Calendar.HOUR_OF_DAY, 9); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
                    }.timeInMillis
                    onDue(start)
                    onDone(false)
                    pick(start)
                } else {
                    onDue(null)
                    onDone(false)
                }
            })
        }
        if (dueAt != null) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(enabled = enabled, onClick = { pick(dueAt) }) { Text(formatDate(dueAt)) }
                Checkbox(checked = done, enabled = enabled, onCheckedChange = onDone)
                Text("Done")
            }
            if (!done && dueAt < System.currentTimeMillis()) {
                Text("This follow-up is overdue.", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

/** A photo or video full screen. Videos from the website play from there. */
@Composable
internal fun MediaViewer(media: Media, onClose: () -> Unit) {
    val context = LocalContext.current
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
            if (media.isVideo) {
                AndroidView(
                    modifier = Modifier.fillMaxWidth(),
                    factory = { ctx ->
                        VideoView(ctx).apply {
                            val controls = MediaController(ctx)
                            controls.setAnchorView(this)
                            setMediaController(controls)
                            val local = media.path?.let(::File)?.takeIf { it.exists() }
                            if (local != null) {
                                setVideoPath(local.path)
                            } else {
                                val url = SyncClient.notesUrl(SyncPrefs.address(context))?.resolve(media.url ?: "")
                                val key = SyncPrefs.key(context).trim()
                                if (url != null) setVideoURI(Uri.parse(url.toString()), if (key.isEmpty()) emptyMap() else mapOf("X-Access-Key" to key))
                            }
                            setOnPreparedListener { start() }
                        }
                    },
                    onRelease = { it.stopPlayback() },
                )
            } else {
                AsyncImage(model = media.path?.let(::File), contentDescription = "Photo", contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
            }
            IconButton(
                onClick = onClose,
                modifier = Modifier.align(Alignment.TopEnd).padding(16.dp).background(Color(0x99000000), CircleShape),
            ) { Icon(Icons.Default.Close, contentDescription = "Close", tint = Color.White) }
        }
    }
}
