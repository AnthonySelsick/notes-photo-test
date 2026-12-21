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
) {
    val hasLocation: Boolean get() = latitude != null && longitude != null
}

/**
 * The phone's own store: one SQLite table, read and written with plain SQL so it is
 * easy to see what is going on. Search is a case-insensitive match on the note text.
 */
class NoteDb private constructor(context: Context) : SQLiteOpenHelper(context, "notes.db", null, 7) {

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
                category   TEXT
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_notes_created ON notes(created_at DESC)")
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
    }

    /**
     * Notes matching the search, newest first. category: null for every note,
     * [NO_CATEGORY] for notes with none, or a category's name.
     */
    fun list(query: String, category: String? = null): List<Note> {
        val q = query.trim()
        val where = mutableListOf<String>()
        val args = mutableListOf<String>()
        if (q.isNotEmpty()) {
            val escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            where += listOf("text", "description", "caption", "photo_text", "category")
                .joinToString(" OR ", "(", ")") { "$it LIKE ? ESCAPE '\\'" }
            repeat(5) { args += "%$escaped%" }
        }
        when (category) {
            null -> {}
            NO_CATEGORY -> where += "category IS NULL"
            else -> { where += "category = ? COLLATE NOCASE"; args += category }
        }
        val sql = "SELECT * FROM notes" + (if (where.isEmpty()) "" else " WHERE " + where.joinToString(" AND ")) +
            " ORDER BY created_at DESC"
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

    fun get(id: String): Note? =
        readableDatabase.rawQuery("SELECT * FROM notes WHERE id = ?", arrayOf(id)).use { c ->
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
                "WHERE id = ? AND text = ? AND IFNULL(photo_path, '') = ? AND IFNULL(description, char(1)) = ? AND IFNULL(category, '') = ?",
            arrayOf<Any?>(remotePhotoVersion, sent.id, sent.text, sent.photoPath ?: "", sent.description ?: "\u0001", sent.category ?: "")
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
    }

    fun delete(id: String) {
        writableDatabase.delete("notes", "id = ?", arrayOf(id))
    }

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
    )
}
