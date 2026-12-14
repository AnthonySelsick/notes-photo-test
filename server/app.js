const express = require('express');
const multer = require('multer');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { openDb } = require('./db');

const ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
const PHOTO_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

function createApp({ dataDir }) {
  const uploadsDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const db = openDb(path.join(dataDir, 'notes.db'));

  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadsDir,
      filename: (_req, file, cb) =>
        cb(null, crypto.randomUUID() + (PHOTO_TYPES[file.mimetype] || '.jpg')),
    }),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => cb(null, Boolean(PHOTO_TYPES[file.mimetype])),
  });

  const app = express();
  app.disable('x-powered-by');

  const toJson = (row) => ({
    id: row.id,
    text: row.text,
    createdAt: row.created_at,
    receivedAt: row.received_at,
    photoUrl: row.photo_file ? `/photos/${row.photo_file}` : null,
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  // List notes, newest first. ?q= searches the note text.
  app.get('/api/notes', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 200) : '';
    res.json(db.listNotes(q).map(toJson));
  });

  app.get('/api/notes/:id', (req, res) => {
    const row = ID_PATTERN.test(req.params.id) ? db.getNote(req.params.id) : null;
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(toJson(row));
  });

  // The phone sends one note at a time as multipart form data:
  // fields id, text, createdAt and an optional file field "photo".
  // Sending the same id again updates the note, so a retry is safe.
  app.post('/api/notes', upload.single('photo'), (req, res) => {
    const { id, text } = req.body || {};
    const createdAt = Number(req.body?.createdAt);
    const fail = (msg) => {
      if (req.file) fs.rm(req.file.path, { force: true }, () => {});
      res.status(400).json({ error: msg });
    };
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) return fail('id is missing or invalid');
    if (typeof text !== 'string' || text.length > 10000) return fail('text is missing or too long');
    if (!Number.isFinite(createdAt) || createdAt <= 0) return fail('createdAt is missing or invalid');

    const previous = db.getNote(id);
    const saved = db.saveNote({ id, text, photoFile: req.file?.filename, createdAt });
    if (req.file && previous?.photo_file && previous.photo_file !== saved.photo_file) {
      fs.rm(path.join(uploadsDir, previous.photo_file), { force: true }, () => {});
    }
    res.status(previous ? 200 : 201).json(toJson(saved));
  });

  app.use('/photos', express.static(uploadsDir, { fallthrough: false, maxAge: '1d' }));
  app.use(express.static(path.join(__dirname, 'public')));

  // Turn multer and other errors into a short JSON message.
  app.use((err, _req, res, _next) => {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : err.status || 500;
    res.status(status).json({ error: status === 500 ? 'Server error' : err.message });
  });

  app.locals.db = db;
  return app;
}

module.exports = { createApp };
