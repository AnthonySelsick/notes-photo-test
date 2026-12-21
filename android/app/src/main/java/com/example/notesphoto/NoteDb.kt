package com.example.notesphoto

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID

data class Note(
    val id: String = UUID.randomUUID().toString(),
    val text: String,
    val photoPath: String?,
    val createdAt: Long = System.currentTimeMillis(),
    val synced: Boolean = false,
    /** The website's version of this note's photo, once known. Saves downloading it again. */
    val remotePhotoVersion: Long? = null,
    /**
     * What's in the photo, recognised on the phone, like "Dog, Grass, Pet".
     * null = not looked at yet; "" = looked and found nothing.
     */
    val description: String? = null,
    /** Where the photo was taken, when known. */
    val latitude: Double? = null,
    val longitude: Double? = null,
    /** A sentence about the photo from the website (Azure AI Vision), like "A dog lying on the grass". */
    val caption: String? = null,
    /** Text the website read in the photo (Azure AI Vision), so it can be searched. */
    val photoText: String? = null,
    /** What the website counted in the photo, like "2 people · dog, car ×2". */
    val photoSeen: String? = null,
    /** The category the note is filed under, like "Home"; null for none. */
    val category: String? = null,
    /** A follow-up: when it's due (ms since 1970), or null for none, and whether it's done. */
    val dueAt: Long? = null,
    val done: Boolean = false,
    /** How many more photos and videos the note has, after its first photo. Read only. */
    val extraPhotos: Int = 0,
    val videos: Int = 0,
) {
    val hasLocation: Boolean get() = latitude != null && longitude != null
    val isFollowUp: Boolean get() = dueAt != null && !done
    val isOverdue: Boolean get() = isFollowUp && dueAt!! < System.currentTimeMillis()
}

/**
 * One more photo or video on a note. [path] is the file on this phone (a video from the
 * website has none and plays from [url]). [synced] is 1 once the website has it, -1 if the
 * website turned it down; [deleted] marks one removed here that the website still has.
 */
data class Media(
    val id: String = UUID.randomUUID().toString(),
    val noteId: String,
    val kind: String,
    val path: String?,
    val url: String? = null,
    val contentType: String,
    val size: Long,
    val createdAt: Long = System.currentTimeMillis(),
    val synced: Int = 0,
) {
    val isVideo: Boolean get() = kind == "video"
}

/**
 * The phone's own store: one SQLite table, read and written with plain SQL so it is
 * easy to see what is going on. Search is a case-insensitive match on the note text.
 */
class NoteDb private constructor(context: Context) : SQLiteOpenHelper(context, "notes.db", null, 8) {

    companion object {
        /** Pass to [list] for notes with no category. */
        const val NO_CATEGORY = "\u0000none"

        @Volatile private var instance: NoteDb? = null

        /** One shared connection for the screens and the background sync. */
        fun shared(context: Context): NoteDb =
            instance ?: synchronized(this) {
                instance ?: NoteDb(context.applicationContext).also { instance = it }
            }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE notes (
                id         TEXT PRIMARY KEY,
                text       TEXT NOT NULL,
                photo_path TEXT,
                created_at INTEGER NOT NULL,
                synced     INTEGER NOT NULL DEFAULT 0,
                remote_photo_version INTEGER,
                description TEXT,
                latitude   REAL,
                longitude  REAL,
                caption    TEXT,
                photo_text TEXT,
                photo_seen TEXT,
                category   TEXT,
                due_at     INTEGER,
                done       INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_notes_created ON notes(created_at DESC)")
        createMediaTables(db)
    }

    private fun createMediaTables(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE media (
                id           TEXT PRIMARY KEY,
                note_id      TEXT NOT NULL,
                kind         TEXT NOT NULL,
                path         TEXT,
                url          TEXT,
                content_type TEXT NOT NULL,
                size         INTEGER NOT NULL,
                created_at   INTEGER NOT NULL,
                synced       INTEGER NOT NULL DEFAULT 0,
                deleted      INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_media_note ON media(note_id)")
        // Notes deleted here, waiting to be deleted on the website too.
        db.execSQL("CREATE TABLE pending_deletes (id TEXT PRIMARY KEY)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Version 2 fixed sending: notes that version 1 marked as sent may not have reached
        // the website, so send them all again. Sending a note twice is harmless.
        if (oldVersion < 2) db.execSQL("UPDATE notes SET synced = 0")
        // Version 3 brings notes down from the website too, and remembers which photo it has.
        if (oldVersion < 3) db.execSQL("ALTER TABLE notes ADD COLUMN remote_photo_version INTEGER")
        // Version 4 recognises what's in photos and records where they were taken.
        if (oldVersion < 4) {
            db.execSQL("ALTER TABLE notes ADD COLUMN description TEXT")
            db.execSQL("ALTER TABLE notes ADD COLUMN latitude REAL")
            db.execSQL("ALTER TABLE notes ADD COLUMN longitude REAL")
        }
        // Version 5 keeps the website's sentence about each photo.
        if (oldVersion < 5) db.execSQL("ALTER TABLE notes ADD COLUMN caption TEXT")
        // Version 6 keeps the text the website read in each photo, and what it counted.
        if (oldVersion < 6) {
            db.execSQL("ALTER TABLE notes ADD COLUMN photo_text TEXT")
            db.execSQL("ALTER TABLE notes ADD COLUMN photo_seen TEXT")
        }
        // Version 7 files notes under categories. Notes already here have none.
        if (oldVersion < 7) db.execSQL("ALTER TABLE notes ADD COLUMN category TEXT")
        // Version 8: follow-ups, more photos and videos per note, and deletes that sync.
        if (oldVersion < 8) {
            db.execSQL("ALTER TABLE notes ADD COLUMN due_at INTEGER")
            db.execSQL("ALTER TABLE notes ADD COLUMN done INTEGER NOT NULL DEFAULT 0")
            createMediaTables(db)
        }
    }

    // Every note read for a screen comes with how many more photos and videos it has.
    private val selectNotes = "SELECT n.*, " +
        "(SELECT COUNT(*) FROM media m WHERE m.note_id = n.id AND m.deleted = 0 AND m.kind = 'photo') AS extra_photos, " +
        "(SELECT COUNT(*) FROM media m WHERE m.note_id = n.id AND m.deleted = 0 AND m.kind = 'video') AS video_count " +
        "FROM notes n"

    /**
     * Notes matching the search, newest first. category: null for every note,
     * [NO_CATEGORY] for notes with none, or a category's name.
     */
    fun list(query: String, category: String? = null, followUps: Boolean = false): List<Note> {
        val q = query.trim()
        val where = mutableListOf<String>()
        val args = mutableListOf<String>()
        if (q.isNotEmpty()) {
            val escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            where += listOf("n.text", "n.description", "n.caption", "n.photo_text", "n.category")
                .joinToString(" OR ", "(", ")") { "$it LIKE ? ESCAPE '\\'" }
            repeat(5) { args += "%$escaped%" }
        }
        when (category) {
            null -> {}
            NO_CATEGORY -> where += "n.category IS NULL"
            else -> { where += "n.category = ? COLLATE NOCASE"; args += category }
        }
        if (followUps) where += "n.due_at IS NOT NULL AND n.done = 0"
        val sql = selectNotes + (if (where.isEmpty()) "" else " WHERE " + where.joinToString(" AND ")) +
            if (followUps) " ORDER BY n.due_at" else " ORDER BY n.created_at DESC"
        return readableDatabase.rawQuery(sql, args.toTypedArray()).use { c -> buildList { while (c.moveToNext()) add(c.toNote()) } }
    }

    /** Categories in use, with how many notes each has, A to Z. */
    fun categories(): List<Pair<String, Int>> =
        readableDatabase.rawQuery(
            "SELECT category, COUNT(*) FROM notes WHERE category IS NOT NULL GROUP BY category COLLATE NOCASE ORDER BY category COLLATE NOCASE",
            null,
        ).use { c -> buildList { while (c.moveToNext()) add(c.getString(0) to c.getInt(1)) } }

    fun countWithoutCategory(): Int =
        readableDatabase.rawQuery("SELECT COUNT(*) FROM notes WHERE category IS NULL", null)
            .use { c -> if (c.moveToFirst()) c.getInt(0) else 0 }

    /** Open follow-ups, for reminders and the count on the Notes page. */
    fun openFollowUps(): List<Note> = list("", followUps = true)

    fun get(id: String): Note? =
        readableDatabase.rawQuery("$selectNotes WHERE n.id = ?", arrayOf(id)).use { c ->
            if (c.moveToFirst()) c.toNote() else null
        }

    fun unsynced(): List<Note> =
        readableDatabase.rawQuery("SELECT * FROM notes WHERE synced = 0 ORDER BY created_at", null)
            .use { c -> buildList { while (c.moveToNext()) add(c.toNote()) } }

    /** Inserts a new note or replaces an existing one with the same id. */
    fun save(note: Note) {
        val values = ContentValues().apply {
            put("id", note.id)
            put("text", note.text)
            put("photo_path", note.photoPath)
            put("created_at", note.createdAt)
            put("synced", if (note.synced) 1 else 0)
            put("remote_photo_version", note.remotePhotoVersion)
            put("description", note.description)
            put("latitude", note.latitude)
            put("longitude", note.longitude)
            put("caption", note.caption)
            put("photo_text", note.photoText)
            put("photo_seen", note.photoSeen)
            put("category", note.category)
            put("due_at", note.dueAt)
            put("done", if (note.done) 1 else 0)
        }
        writableDatabase.insertWithOnConflict("notes", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    /**
     * Marks a note as on the website, with the photo version the website gave it, unless it
     * was edited while it was being sent; then it stays unsent and goes again next time.
     */
    fun markSynced(sent: Note, remotePhotoVersion: Long?) {
        writableDatabase.execSQL(
            "UPDATE notes SET synced = 1, remote_photo_version = ? " +
                "WHERE id = ? AND text = ? AND IFNULL(photo_path, '') = ? AND IFNULL(description, char(1)) = ? AND IFNULL(category, '') = ? " +
                "AND IFNULL(due_at, -1) = ? AND done = ?",
            arrayOf<Any?>(remotePhotoVersion, sent.id, sent.text, sent.photoPath ?: "", sent.description ?: "\u0001", sent.category ?: "",
                sent.dueAt ?: -1L, if (sent.done) 1 else 0)
        )
    }

    /** Notes with a photo that hasn't been looked at yet, such as ones added on the website. */
    fun undescribed(limit: Int): List<Note> =
        readableDatabase.rawQuery(
            "SELECT * FROM notes WHERE photo_path IS NOT NULL AND description IS NULL ORDER BY created_at DESC LIMIT $limit", null,
        ).use { c -> buildList { while (c.moveToNext()) add(c.toNote()) } }

    /** Sets a note's description, if it still has the same photo and none was set meanwhile. */
    fun setDescription(id: String, photoPath: String, description: String): Boolean {
        val values = ContentValues().apply {
            put("description", description)
            put("synced", 0)
        }
        return writableDatabase.update(
            "notes", values, "id = ? AND photo_path = ? AND description IS NULL", arrayOf(id, photoPath),
        ) > 0
    }

    /** Takes what the website found in the photo of a note edited here and not sent yet, if it's for the same photo. */
    fun setVision(id: String, remotePhotoVersion: Long, caption: String?, photoText: String?, photoSeen: String?) {
        writableDatabase.execSQL(
            "UPDATE notes SET caption = ?, photo_text = ?, photo_seen = ? WHERE id = ? AND remote_photo_version = ?",
            arrayOf<Any?>(caption, photoText, photoSeen, id, remotePhotoVersion),
        )
    }

    fun unsyncedCount(): Int =
        readableDatabase.rawQuery("SELECT COUNT(*) FROM notes WHERE synced = 0", null)
            .use { c -> if (c.moveToFirst()) c.getInt(0) else 0 }

    /** Marks every note as not sent, for example after switching to a new website. */
    fun markAllUnsynced() {
        writableDatabase.execSQL("UPDATE notes SET synced = 0")
        // Photos and videos on this phone go up again; videos that only played from the old website go.
        writableDatabase.execSQL("DELETE FROM media WHERE path IS NULL")
        writableDatabase.execSQL("UPDATE media SET synced = 0 WHERE deleted = 0")
        writableDatabase.execSQL("DELETE FROM media WHERE deleted = 1")
        writableDatabase.execSQL("DELETE FROM pending_deletes")
    }

    /**
     * Deletes a note with its photos and videos. [fromWebsite] is false for a delete made on
     * this phone, which then waits to be made on the website too.
     */
    fun delete(id: String, fromWebsite: Boolean = false) {
        val note = get(id)
        val files = media(id, includeDeleted = true).mapNotNull { it.path } + listOfNotNull(note?.photoPath)
        writableDatabase.beginTransaction()
        try {
            writableDatabase.delete("notes", "id = ?", arrayOf(id))
            writableDatabase.delete("media", "note_id = ?", arrayOf(id))
            if (!fromWebsite) writableDatabase.execSQL("INSERT OR IGNORE INTO pending_deletes (id) VALUES (?)", arrayOf(id))
            else writableDatabase.delete("pending_deletes", "id = ?", arrayOf(id))
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
        files.forEach { java.io.File(it).delete() }
    }

    fun pendingDeletes(): List<String> =
        readableDatabase.rawQuery("SELECT id FROM pending_deletes", null)
            .use { c -> buildList { while (c.moveToNext()) add(c.getString(0)) } }

    fun deleteDone(id: String) {
        writableDatabase.delete("pending_deletes", "id = ?", arrayOf(id))
    }

    // ---------------------------------------------------------------- more photos and videos

    fun media(noteId: String, includeDeleted: Boolean = false): List<Media> =
        readableDatabase.rawQuery(
            "SELECT * FROM media WHERE note_id = ?" + (if (includeDeleted) "" else " AND deleted = 0") + " ORDER BY created_at, id",
            arrayOf(noteId),
        ).use { c -> buildList { while (c.moveToNext()) add(c.toMedia()) } }

    fun addMedia(m: Media) {
        val values = ContentValues().apply {
            put("id", m.id)
            put("note_id", m.noteId)
            put("kind", m.kind)
            put("path", m.path)
            put("url", m.url)
            put("content_type", m.contentType)
            put("size", m.size)
            put("created_at", m.createdAt)
            put("synced", m.synced)
            put("deleted", 0)
        }
        writableDatabase.insertWithOnConflict("media", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    /** Removes a photo or video. One the website has waits there until the next sync removes it. */
    fun removeMedia(id: String) {
        val m = readableDatabase.rawQuery("SELECT * FROM media WHERE id = ?", arrayOf(id)).use { c -> if (c.moveToFirst()) c.toMedia() else null } ?: return
        if (m.synced == 1) {
            writableDatabase.execSQL("UPDATE media SET deleted = 1 WHERE id = ?", arrayOf(id))
        } else {
            writableDatabase.delete("media", "id = ?", arrayOf(id))
        }
        m.path?.let { java.io.File(it).delete() }
    }

    /** Photos and videos to send, oldest first. Videos only when [videos] is true. */
    fun unsentMedia(videos: Boolean): List<Media> =
        readableDatabase.rawQuery(
            "SELECT m.* FROM media m JOIN notes n ON n.id = m.note_id WHERE m.synced = 0 AND m.deleted = 0" +
                (if (videos) "" else " AND m.kind = 'photo'") + " ORDER BY m.created_at",
            null,
        ).use { c -> buildList { while (c.moveToNext()) add(c.toMedia()) } }

    fun unsentVideoCount(): Int =
        readableDatabase.rawQuery("SELECT COUNT(*) FROM media WHERE synced = 0 AND deleted = 0 AND kind = 'video'", null)
            .use { c -> if (c.moveToFirst()) c.getInt(0) else 0 }

    fun removedMedia(): List<Media> =
        readableDatabase.rawQuery("SELECT * FROM media WHERE deleted = 1", null)
            .use { c -> buildList { while (c.moveToNext()) add(c.toMedia()) } }

    fun setMediaSynced(id: String, synced: Int, url: String? = null) {
        writableDatabase.execSQL("UPDATE media SET synced = ?, url = COALESCE(?, url) WHERE id = ?", arrayOf<Any?>(synced, url, id))
    }

    fun forgetMedia(id: String) {
        writableDatabase.delete("media", "id = ?", arrayOf(id))
    }

    private fun Cursor.toMedia() = Media(
        id = getString(getColumnIndexOrThrow("id")),
        noteId = getString(getColumnIndexOrThrow("note_id")),
        kind = getString(getColumnIndexOrThrow("kind")),
        path = getColumnIndexOrThrow("path").let { if (isNull(it)) null else getString(it) },
        url = getColumnIndexOrThrow("url").let { if (isNull(it)) null else getString(it) },
        contentType = getString(getColumnIndexOrThrow("content_type")),
        size = getLong(getColumnIndexOrThrow("size")),
        createdAt = getLong(getColumnIndexOrThrow("created_at")),
        synced = getInt(getColumnIndexOrThrow("synced")),
    )

    private fun Cursor.toNote() = Note(
        id = getString(getColumnIndexOrThrow("id")),
        text = getString(getColumnIndexOrThrow("text")),
        photoPath = getColumnIndexOrThrow("photo_path").let { if (isNull(it)) null else getString(it) },
        createdAt = getLong(getColumnIndexOrThrow("created_at")),
        synced = getInt(getColumnIndexOrThrow("synced")) == 1,
        remotePhotoVersion = getColumnIndexOrThrow("remote_photo_version").let { if (isNull(it)) null else getLong(it) },
        description = getColumnIndexOrThrow("description").let { if (isNull(it)) null else getString(it) },
        latitude = getColumnIndexOrThrow("latitude").let { if (isNull(it)) null else getDouble(it) },
        longitude = getColumnIndexOrThrow("longitude").let { if (isNull(it)) null else getDouble(it) },
        caption = getColumnIndexOrThrow("caption").let { if (isNull(it)) null else getString(it) },
        photoText = getColumnIndexOrThrow("photo_text").let { if (isNull(it)) null else getString(it) },
        photoSeen = getColumnIndexOrThrow("photo_seen").let { if (isNull(it)) null else getString(it) },
        category = getColumnIndexOrThrow("category").let { if (isNull(it)) null else getString(it) },
        dueAt = getColumnIndexOrThrow("due_at").let { if (isNull(it)) null else getLong(it) },
        done = getInt(getColumnIndexOrThrow("done")) == 1,
        extraPhotos = getColumnIndex("extra_photos").let { if (it < 0) 0 else getInt(it) },
        videos = getColumnIndex("video_count").let { if (it < 0) 0 else getInt(it) },
    )
}
