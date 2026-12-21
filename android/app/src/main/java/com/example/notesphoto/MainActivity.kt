package com.example.notesphoto

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.NavigationDrawerItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.rememberUpdatedState
import androidx.work.WorkInfo
import androidx.work.WorkManager
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val db by lazy { NoteDb.shared(applicationContext) }

    override fun onStart() {
        super.onStart()
        // Instant updates while the app is on screen.
        LiveUpdates.start(this)
        Push.setup(this)
    }

    override fun onStop() {
        super.onStop()
        LiveUpdates.stop()
    }

    override fun onResume() {
        super.onResume()
        // Opening the app catches up both ways, and keeps the background sync scheduled.
        AutoSync.schedule(this)
        AutoSync.request(this)
    }

    // A note to open, from tapping a follow-up reminder.
    private val openRequest = mutableStateOf<String?>(null)

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.getStringExtra(Reminders.EXTRA_NOTE)?.let { openRequest.value = it }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) intent?.getStringExtra(Reminders.EXTRA_NOTE)?.let { openRequest.value = it }
        enableEdgeToEdge()
        setContent {
            AppTheme {
                // null = not editing; "" = a new note; anything else = the id of the note being edited.
                var editing by rememberSaveable { mutableStateOf<String?>(null) }
                var startWithCamera by rememberSaveable { mutableStateOf(false) }
                val wanted = openRequest.value
                LaunchedEffect(wanted) {
                    if (wanted != null) {
                        if (db.get(wanted) != null) { startWithCamera = false; editing = wanted }
                        openRequest.value = null
                    }
                }
                val current = editing
                if (current == null) {
                    AppShell(
                        db,
                        onOpen = { editing = it },
                        onNew = { camera -> startWithCamera = camera; editing = "" },
                    )
                } else {
                    EditScreen(
                        db,
                        noteId = current.ifEmpty { null },
                        startWithCamera = startWithCamera,
                        onDone = { editing = null; startWithCamera = false },
                    )
                }
            }
        }
    }
}

// ---------------------------------------------------------------- look

private val Indigo = Color(0xFF4F46E5)
private val Sky = Color(0xFF0EA5E9)
private val Pink = Color(0xFFEC4899)

@Composable
private fun AppTheme(content: @Composable () -> Unit) {
    val colors = if (isSystemInDarkTheme()) {
        darkColorScheme(
            primary = Color(0xFFA5B4FC), onPrimary = Color(0xFF1E1B4B),
            primaryContainer = Color(0xFF3730A3), onPrimaryContainer = Color(0xFFE0E7FF),
            secondary = Color(0xFF7DD3FC), secondaryContainer = Color(0xFF075985), onSecondaryContainer = Color(0xFFE0F2FE),
            tertiary = Color(0xFFF9A8D4), tertiaryContainer = Color(0xFF9D174D), onTertiaryContainer = Color(0xFFFCE7F3),
        )
    } else {
        lightColorScheme(
            primary = Indigo, onPrimary = Color.White,
            primaryContainer = Color(0xFFE0E7FF), onPrimaryContainer = Color(0xFF1E1B4B),
            secondary = Sky, secondaryContainer = Color(0xFFE0F2FE), onSecondaryContainer = Color(0xFF0C4A6E),
            tertiary = Pink, tertiaryContainer = Color(0xFFFCE7F3), onTertiaryContainer = Color(0xFF831843),
            background = Color(0xFFF8FAFC), surface = Color(0xFFF8FAFC),
        )
    }
    MaterialTheme(colorScheme = colors, content = content)
}

/** The gradient used for the home page banner and the menu header. */
internal val BrandGradient = Brush.linearGradient(listOf(Indigo, Color(0xFF7C3AED), Pink))

// ---------------------------------------------------------------- menu and pages

private enum class Page(val title: String, val icon: ImageVector) {
    Home("Home", Icons.Default.Home),
    Notes("All notes", Icons.AutoMirrored.Filled.List),
    Audit("Audit log", AppIcons.History),
    Settings("Server settings", Icons.Default.Settings),
    About("About", Icons.Default.Info),
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AppShell(db: NoteDb, onOpen: (String) -> Unit, onNew: (camera: Boolean) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val snackbar = remember { SnackbarHostState() }
    var pageName by rememberSaveable { mutableStateOf(Page.Home.name) }
    val page = Page.valueOf(pageName)
    var reload by remember { mutableIntStateOf(0) }

    // Background sync runs in WorkManager; watch it to show progress and refresh the lists.
    val workManager = remember { WorkManager.getInstance(context) }
    val runs by workManager.getWorkInfosForUniqueWorkFlow(AutoSync.NOW).collectAsState(initial = emptyList())
    val syncing = runs.any { it.state == WorkInfo.State.RUNNING }
    val currentSyncing by rememberUpdatedState(syncing)
    var manual by remember { mutableStateOf(false) }
    LaunchedEffect(syncing) {
        if (!syncing) {
            reload++
            if (manual) {
                manual = false
                SyncPrefs.lastMessage(context)?.let { snackbar.showSnackbar(it) }
            }
        }
    }

    fun go(to: Page) {
        pageName = to.name
        scope.launch { drawer.close() }
    }

    fun sync() {
        scope.launch { drawer.close() }
        if (SyncPrefs.address(context).isBlank()) {
            pageName = Page.Settings.name
            scope.launch { snackbar.showSnackbar("Add your website's address first.") }
            return
        }
        manual = true
        AutoSync.request(context, force = true)
        scope.launch {
            delay(4000)
            if (manual && !currentSyncing) {
                snackbar.showSnackbar("Waiting for a connection. It'll sync when you're back online.")
            }
        }
    }

    BackHandler(enabled = drawer.isOpen) { scope.launch { drawer.close() } }
    BackHandler(enabled = !drawer.isOpen && page != Page.Home) { pageName = Page.Home.name }

    ModalNavigationDrawer(
        drawerState = drawer,
        drawerContent = {
            ModalDrawerSheet {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .background(BrandGradient)
                        .statusBarsPadding()
                        .padding(horizontal = 24.dp, vertical = 28.dp),
                ) {
                    Column {
                        Box(
                            Modifier.size(48.dp).background(Color.White.copy(alpha = 0.2f), RoundedCornerShape(14.dp)),
                        ) {
                            Icon(AppIcons.Camera, contentDescription = null, tint = Color.White, modifier = Modifier.padding(12.dp))
                        }
                        Spacer(Modifier.height(12.dp))
                        Text("Notes and Photos", color = Color.White, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text("Capture it, find it, share it", color = Color.White.copy(alpha = 0.85f), style = MaterialTheme.typography.bodyMedium)
                    }
                }
                Spacer(Modifier.height(12.dp))
                val itemPadding = Modifier.padding(NavigationDrawerItemDefaults.ItemPadding)
                for (p in listOf(Page.Home, Page.Notes)) {
                    NavigationDrawerItem(
                        label = { Text(p.title) },
                        icon = { Icon(p.icon, contentDescription = null) },
                        selected = page == p,
                        onClick = { go(p) },
                        modifier = itemPadding,
                    )
                }
                NavigationDrawerItem(
                    label = { Text("New note") },
                    icon = { Icon(Icons.Default.Add, contentDescription = null) },
                    selected = false,
                    onClick = { scope.launch { drawer.close() }; onNew(false) },
                    modifier = itemPadding,
                )
                NavigationDrawerItem(
                    label = { Text("Photo note") },
                    icon = { Icon(AppIcons.Camera, contentDescription = null) },
                    selected = false,
                    onClick = { scope.launch { drawer.close() }; onNew(true) },
                    modifier = itemPadding,
                )
                NavigationDrawerItem(
                    label = { Text(if (syncing) "Syncing…" else "Sync now") },
                    icon = { Icon(AppIcons.Upload, contentDescription = null) },
                    selected = false,
                    onClick = { sync() },
                    modifier = itemPadding,
                )
                HorizontalDivider(Modifier.padding(horizontal = 28.dp, vertical = 12.dp))
                Text(
                    "Maintenance",
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 28.dp, vertical = 8.dp),
                )
                for (p in listOf(Page.Audit, Page.Settings, Page.About)) {
                    NavigationDrawerItem(
                        label = { Text(p.title) },
                        icon = { Icon(p.icon, contentDescription = null) },
                        selected = page == p,
                        onClick = { go(p) },
                        modifier = itemPadding,
                    )
                }
            }
        },
    ) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { if (page != Page.Home) Text(page.title) },
                    navigationIcon = {
                        IconButton(onClick = { scope.launch { drawer.open() } }) {
                            Icon(Icons.Default.Menu, contentDescription = "Open menu")
                        }
                    },
                    actions = {
                        if (syncing) {
                            CircularProgressIndicator(Modifier.padding(end = 16.dp).size(22.dp), strokeWidth = 2.dp)
                        } else if (page == Page.Home || page == Page.Notes) {
                            IconButton(onClick = { sync() }) {
                                Icon(AppIcons.Upload, contentDescription = "Sync now")
                            }
                        }
                    },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                )
            },
            floatingActionButton = {
                if (page == Page.Notes) {
                    ExtendedFloatingActionButton(onClick = { onNew(false) }) {
                        Icon(Icons.Default.Add, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text("New note")
                    }
                }
            },
            snackbarHost = { SnackbarHost(snackbar) },
            containerColor = MaterialTheme.colorScheme.background,
        ) { padding ->
            val inner = Modifier.padding(padding)
            when (page) {
                Page.Home -> HomeScreen(
                    db, reload, syncing, inner,
                    onOpen = onOpen,
                    onNew = onNew,
                    onAllNotes = { pageName = Page.Notes.name },
                    onSync = { sync() },
                    onSettings = { pageName = Page.Settings.name },
                )
                Page.Notes -> NotesScreen(db, reload, inner, onOpen = onOpen)
                Page.Audit -> AuditScreen(db, reload, inner, onOpen = onOpen)
                Page.Settings -> SettingsScreen(db, inner, onSaved = {
                    pageName = Page.Home.name
                    scope.launch { snackbar.showSnackbar("Settings saved.") }
                })
                Page.About -> AboutScreen(inner)
            }
        }
    }
}
