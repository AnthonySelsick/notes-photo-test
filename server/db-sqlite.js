// Local store: SQLite through Node's built-in node:sqlite module.
// Same async interface as db-sqlserver.js so app.js doesn't care which one runs.
const path = require('node:path');
const fs = require('node:fs');

function open(dataDir) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'notes.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS notes (
      id          TEXT PRIMARY KEY,
      text        TEXT NOT NULL,
      created_at  INTEGER NOT NULL,
      received_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_notes_created ON notes(created_at DESC);
    CREATE TABLE IF NOT EXISTS note_photos (
      note_id      TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
      content_type TEXT NOT NULL,
      data         BLOB NOT NULL,
      updated_at   INTEGER NOT NULL
    );
  `);

  const select = `
    SELECT n.id, n.text, n.created_at, n.received_at, p.updated_at AS photo_version
    FROM notes n LEFT JOIN note_photos p ON p.note_id = n.id`;
  const q = {
    upsertNote: db.prepare(`
      INSERT INTO notes (id, text, created_at, received_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET text = excluded.text, created_at = excluded.created_at,
        received_at = excluded.received_at`),
    upsertPhoto: db.prepare(`
      INSERT INTO note_photos (note_id, content_type, data, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(note_id) DO UPDATE SET content_type = excluded.content_type,
        data = excluded.data, updated_at = excluded.updated_at`),
    get: db.prepare(`${select} WHERE n.id = ?`),
    list: db.prepare(`${select} ORDER BY n.created_at DESC LIMIT ?`),
    search: db.prepare(`${select} WHERE n.text LIKE ? ESCAPE '\\' ORDER BY n.created_at DESC LIMIT ?`),
    changed: db.prepare(`${select} WHERE n.received_at >= ? ORDER BY n.received_at, n.id LIMIT ?`),
    photo: db.prepare('SELECT content_type, data, updated_at FROM note_photos WHERE note_id = ?'),
  };

  const toNote = (r) => r && ({
    id: r.id,
    text: r.text,
    createdAt: Number(r.created_at),
    receivedAt: Number(r.received_at),
    photoVersion: r.photo_version == null ? null : Number(r.photo_version),
  });

  return {
    kind: 'SQLite',
    async check() {
      db.prepare('SELECT 1').get();
    },
    async saveNote({ id, text, createdAt, photo }) {
      const now = Date.now();
      db.exec('BEGIN');
      try {
        q.upsertNote.run(id, text, createdAt, now);
        if (photo) q.upsertPhoto.run(id, photo.contentType, photo.data, now);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return toNote(q.get.get(id));
    },
    async getNote(id) {
      return toNote(q.get.get(id)) || null;
    },
    async listNotes(query, limit = 200) {
      const text = (query || '').trim();
      if (!text) return q.list.all(limit).map(toNote);
      const pattern = `%${text.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
      return q.search.all(pattern, limit).map(toNote);
    },
    async listChanged(since, limit = 500) {
      return q.changed.all(since, limit).map(toNote);
    },
    async getPhoto(id) {
      const r = q.photo.get(id);
      return r ? { contentType: r.content_type, data: Buffer.from(r.data), version: Number(r.updated_at) } : null;
    },
    async reset() {
      db.exec('DELETE FROM note_photos; DELETE FROM notes;');
    },
    async close() {
      db.close();
    },
  };
}

module.exports = { open };
