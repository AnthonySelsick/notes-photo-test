// Server-side store. Uses SQLite through Node's built-in node:sqlite module,
// so there is nothing native to install. Swapping this file for Azure SQL later
// is the only change the rest of the server would need.
const { DatabaseSync } = require('node:sqlite');

function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS notes (
      id          TEXT PRIMARY KEY,      -- id made on the phone (UUID)
      text        TEXT NOT NULL,
      photo_file  TEXT,                  -- file name under the uploads folder
      created_at  INTEGER NOT NULL,      -- ms since epoch, set on the phone
      received_at INTEGER NOT NULL       -- ms since epoch, set by the server
    );
    CREATE INDEX IF NOT EXISTS idx_notes_created ON notes(created_at DESC);
  `);

  const upsert = db.prepare(`
    INSERT INTO notes (id, text, photo_file, created_at, received_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      text = excluded.text,
      photo_file = COALESCE(excluded.photo_file, notes.photo_file),
      created_at = excluded.created_at,
      received_at = excluded.received_at
  `);
  const getOne = db.prepare('SELECT * FROM notes WHERE id = ?');
  const listAll = db.prepare('SELECT * FROM notes ORDER BY created_at DESC LIMIT ?');
  const search = db.prepare(
    "SELECT * FROM notes WHERE text LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT ?"
  );

  return {
    raw: db,
    saveNote({ id, text, photoFile, createdAt }) {
      upsert.run(id, text, photoFile ?? null, createdAt, Date.now());
      return getOne.get(id);
    },
    getNote(id) {
      return getOne.get(id);
    },
    listNotes(query, limit = 200) {
      const q = (query || '').trim();
      if (!q) return listAll.all(limit);
      const escaped = q.replace(/[\\%_]/g, (c) => '\\' + c);
      return search.all(`%${escaped}%`, limit);
    },
    close() {
      db.close();
    },
  };
}

module.exports = { openDb };
