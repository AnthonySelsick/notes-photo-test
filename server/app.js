const express = require('express');
const multer = require('multer');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDb } = require('./db');
const { createLive } = require('./live');
const { createPush } = require('./push');

const ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const COOKIE = 'notes_key';

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
function sameSecret(a, b) {
  const x = Buffer.from(sha256(a));
  const y = Buffer.from(sha256(b));
  return crypto.timingSafeEqual(x, y);
}
function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

/**
 * dataDir: where the local SQLite file goes when no SQL connection string is given.
 * sqlConnectionString: Azure SQL connection string or mssql config object; when set, Azure SQL is used.
 * accessKey: when set, the phone must send it (X-Access-Key header) and the website
 *   asks for it once per browser. Leave unset only on your own computer.
 * push: from createPush(); sends a Firebase push when a note is saved. Off when not given.
 */
function createApp({ dataDir, sqlConnectionString, accessKey, push }) {
  const db = openDb({ dataDir, sqlConnectionString });
  const live = createLive();
  push = push || createPush(null);
  const cookieValue = accessKey ? sha256('website:' + accessKey) : null;

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => cb(null, PHOTO_TYPES.has(file.mimetype)),
  });

  const app = express();
  app.disable('x-powered-by');
  const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

  const toJson = (n) => ({
    id: n.id,
    text: n.text,
    createdAt: n.createdAt,
    receivedAt: n.receivedAt,
    photoUrl: n.photoVersion ? `/photos/${n.id}?v=${n.photoVersion}` : null,
    photoVersion: n.photoVersion || null,
  });

  app.get('/api/health', wrap(async (_req, res) => {
    try {
      await db.check();
      res.json({ ok: true, database: db.kind, accessKeyRequired: Boolean(accessKey), push: push.enabled });
    } catch {
      res.status(503).json({ ok: false, database: db.kind, error: 'The database is not reachable yet.' });
    }
  }));

  // The website trades the access key for a cookie, so photos (plain <img> tags) load too.
  app.post('/api/login', express.json({ limit: '2kb' }), (req, res) => {
    if (!accessKey) return res.json({ ok: true });
    if (typeof req.body?.key !== 'string' || !sameSecret(req.body.key, accessKey)) {
      return res.status(401).json({ error: 'That key is not right.' });
    }
    const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie',
      `${COOKIE}=${cookieValue}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 90}${secure ? '; Secure' : ''}`);
    res.json({ ok: true });
  });

  app.post('/api/logout', (_req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  });

  // Everything under /api and /photos below this line needs the key, when one is set.
  const requireKey = (req, res, next) => {
    if (!accessKey) return next();
    const header = req.get('x-access-key');
    if (header && sameSecret(header, accessKey)) return next();
    const cookie = readCookie(req, COOKIE);
    if (cookie && sameSecret(cookie, cookieValue)) return next();
    res.status(401).json({ error: 'Access key needed' });
  };
  app.use(['/api', '/photos'], requireKey);

  // List notes, newest first. ?q= searches the note text.
  // ?since=<receivedAt> is for the phone: notes added or changed at or after that time,
  // oldest first, so it can pick up where it left off. Without it: newest first, with search.
  app.get('/api/notes', wrap(async (req, res) => {
    if (req.query.since !== undefined) {
      const since = Number(req.query.since);
      if (!Number.isSafeInteger(since) || since < 0) return res.status(400).json({ error: 'since is invalid' });
      return res.json((await db.listChanged(since)).map(toJson));
    }
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 200) : '';
    res.json((await db.listNotes(q)).map(toJson));
  }));

  // Live updates: an event the moment any note is saved. See live.js.
  app.get('/api/events', live.handler);

  app.get('/api/notes/:id', wrap(async (req, res) => {
    const note = ID_PATTERN.test(req.params.id) ? await db.getNote(req.params.id) : null;
    if (!note) return res.status(404).json({ error: 'Not found' });
    res.json(toJson(note));
  }));

  // The phone sends one note at a time as multipart form data:
  // fields id, text, createdAt and an optional file field "photo".
  // Sending the same id again updates the note, so a retry is safe.
  app.post('/api/notes', upload.single('photo'), wrap(async (req, res) => {
    const { id, text } = req.body || {};
    const createdAt = Number(req.body?.createdAt);
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) return res.status(400).json({ error: 'id is missing or invalid' });
    if (typeof text !== 'string' || text.length > 10000) return res.status(400).json({ error: 'text is missing or too long' });
    if (!Number.isSafeInteger(createdAt) || createdAt <= 0) return res.status(400).json({ error: 'createdAt is missing or invalid' });

    const existed = Boolean(await db.getNote(id));
    const photo = req.file ? { contentType: req.file.mimetype, data: req.file.buffer } : null;
    const saved = await db.saveNote({ id, text, createdAt, photo });
    res.status(existed ? 200 : 201).json(toJson(saved));
    live.noteSaved(saved);
    push.noteSaved(saved);
  }));

  app.get('/photos/:id', wrap(async (req, res) => {
    const photo = ID_PATTERN.test(req.params.id) ? await db.getPhoto(req.params.id) : null;
    if (!photo) return res.status(404).end();
    res.set('Content-Type', photo.contentType);
    // The address carries the photo's version, so a changed photo gets a new address.
    res.set('Cache-Control', 'private, max-age=31536000, immutable');
    res.send(photo.data);
  }));

  app.use(express.static(path.join(__dirname, 'public')));

  // Turn errors into a short JSON message.
  app.use((err, _req, res, _next) => {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Server error' : err.message });
  });

  app.locals.db = db;
  app.locals.live = live;
  app.locals.push = push;
  return app;
}

module.exports = { createApp };
