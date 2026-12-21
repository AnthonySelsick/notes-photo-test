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
    CREATE TABLE IF NOT EXISTS audit (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      at       INTEGER NOT NULL,
      action   TEXT NOT NULL,
      note_id  TEXT,
      source   TEXT NOT NULL,
      device   TEXT,
      ip       TEXT,
      summary  TEXT,
      details  TEXT
    );
  `);
  // Added later: what the phone recognised in the photo, and where it was taken.
  // Older databases get the columns on start.
  const columns = new Set(db.prepare('PRAGMA table_info(notes)').all().map((c) => c.name));
  // From Azure AI Vision, written by this server: caption (a sentence about the photo),
  // photo_text (text read from the photo) and vision (JSON: boxes, people, parts, crop).
  // vision is NULL until the photo has been analysed.
  for (const [name, type] of [['description', 'TEXT'], ['latitude', 'REAL'], ['longitude', 'REAL'], ['caption', 'TEXT'],
    ['photo_text', 'TEXT'], ['vision', 'TEXT'], ['category', 'TEXT']]) {
    if (!columns.has(name)) db.exec(`ALTER TABLE notes ADD COLUMN ${name} ${type}`);
  }

  const select = `
    SELECT n.id, n.text, n.category, n.description, n.caption, n.photo_text, n.vision, n.latitude, n.longitude, n.created_at, n.received_at,
      p.updated_at AS photo_version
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
    setDescription: db.prepare('UPDATE notes SET description = ? WHERE id = ?'),
    setCategory: db.prepare('UPDATE notes SET category = ? WHERE id = ?'),
    categories: db.prepare(`SELECT category, COUNT(*) AS notes FROM notes WHERE category IS NOT NULL
      GROUP BY category ORDER BY category COLLATE NOCASE`),
    setLocation: db.prepare('UPDATE notes SET latitude = ?, longitude = ? WHERE id = ?'),
    clearVision: db.prepare('UPDATE notes SET caption = NULL, photo_text = NULL, vision = NULL WHERE id = ?'),
    setVision: db.prepare(`UPDATE notes SET caption = ?, photo_text = ?, vision = ?, received_at = ? WHERE id = ?
      AND EXISTS (SELECT 1 FROM note_photos WHERE note_id = notes.id AND updated_at = ?)`),
    unanalysed: db.prepare(`SELECT n.id, p.updated_at AS photo_version FROM notes n
      JOIN note_photos p ON p.note_id = n.id WHERE n.vision IS NULL ORDER BY n.created_at DESC LIMIT ?`),
    get: db.prepare(`${select} WHERE n.id = ?`),
    changed: db.prepare(`${select} WHERE n.received_at >= ? ORDER BY n.received_at, n.id LIMIT ?`),
    photo: db.prepare('SELECT content_type, data, updated_at FROM note_photos WHERE note_id = ?'),
    addAudit: db.prepare(`INSERT INTO audit (at, action, note_id, source, device, ip, summary, details)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
  };
  const toAudit = (r) => ({
    id: Number(r.id),
    at: Number(r.at),
    action: r.action,
    noteId: r.note_id,
    source: r.source,
    device: r.device,
    ip: r.ip,
    summary: r.summary,
    details: r.details,
  });

  const toNote = (r) => r && ({
    id: r.id,
    text: r.text,
    category: r.category ?? null,
    description: r.description ?? null,
    caption: r.caption ?? null,
    photoText: r.photo_text ?? null,
    vision: parseJson(r.vision),
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
    createdAt: Number(r.created_at),
    receivedAt: Number(r.received_at),
    photoVersion: r.photo_version == null ? null : Number(r.photo_version),
  });

  return {
    kind: 'SQLite',
    async check() {
      db.prepare('SELECT 1').get();
    },
    // description and location are left as they are when not given (undefined),
    // so an older app that doesn't send them doesn't wipe them.
    async saveNote({ id, text, createdAt, photo, description, location, category }) {
      const now = Date.now();
      db.exec('BEGIN');
      try {
        q.upsertNote.run(id, text, createdAt, now);
        if (photo) {
          q.upsertPhoto.run(id, photo.contentType, photo.data, now);
          q.clearVision.run(id); // a new photo needs a new analysis
        }
        if (description !== undefined) q.setDescription.run(description, id);
        if (category !== undefined) q.setCategory.run(category, id);
        if (location !== undefined) q.setLocation.run(location?.latitude ?? null, location?.longitude ?? null, id);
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
    // category: undefined for every note, null for notes with no category, or a category's name.
    async listNotes(query, limit = 200, category) {
      const text = (query || '').trim();
      const where = [];
      const args = [];
      if (text) {
        const pattern = `%${text.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
        where.push(`(${['n.text', 'n.description', 'n.caption', 'n.photo_text', 'n.category'].map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
        args.push(pattern, pattern, pattern, pattern, pattern);
      }
      if (category === null) where.push('n.category IS NULL');
      else if (category !== undefined) { where.push('n.category = ? COLLATE NOCASE'); args.push(category); }
      const sqlText = `${select} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY n.created_at DESC LIMIT ?`;
      return db.prepare(sqlText).all(...args, limit).map(toNote);
    },
    async listChanged(since, limit = 500) {
      return q.changed.all(since, limit).map(toNote);
    },
    // Saves what Azure AI Vision found if the note still has the photo it was looked at in,
    // and marks the note as changed so phones fetch it. Returns the note, or null if the photo changed.
    async setVision(id, photoVersion, { caption, text, details }) {
      const done = q.setVision.run(caption ?? '', text || null, JSON.stringify(details || {}), Date.now(), id, photoVersion).changes > 0;
      return done ? toNote(q.get.get(id)) : null;
    },
    // Photos not analysed yet, newest first.
    async listUnanalysed(limit = 20) {
      return q.unanalysed.all(limit).map((r) => ({ id: r.id, photoVersion: Number(r.photo_version) }));
    },
    async listCategories() {
      return q.categories.all().map((r) => ({ name: r.category, notes: Number(r.notes) }));
    },
    async getPhoto(id) {
      const r = q.photo.get(id);
      return r ? { contentType: r.content_type, data: Buffer.from(r.data), version: Number(r.updated_at) } : null;
    },
    async addAudit(e) {
      q.addAudit.run(e.at, e.action, e.noteId ?? null, e.source, e.device ?? null, e.ip ?? null, e.summary ?? null, e.details ?? null);
    },
    // Newest first. before: only rows older than this id, for paging.
    async listAudit({ limit = 100, before = null, action = null, source = null } = {}) {
      // action: a list of actions to keep, or null for all.
      const where = [];
      const args = [];
      if (before != null) { where.push('id < ?'); args.push(before); }
      if (action?.length) { where.push(`action IN (${action.map(() => '?').join(', ')})`); args.push(...action); }
      if (source) { where.push('source = ?'); args.push(source); }
      const sqlText = `SELECT * FROM audit ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
      return db.prepare(sqlText).all(...args, limit).map(toAudit);
    },
    async reset() {
      db.exec('DELETE FROM note_photos; DELETE FROM notes; DELETE FROM audit;');
    },
    async close() {
      db.close();
    },
  };
}

function parseJson(text) {
  if (text == null) return null;
  try { return JSON.parse(text); } catch { return {}; }
}

module.exports = { open };
