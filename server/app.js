const express = require('express');
const multer = require('multer');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDb } = require('./db');
const { createLive } = require('./live');
const { createPush } = require('./push');
const { createCaptioner } = require('./vision');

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

// Who made a change, for the audit log. The website signs in with a cookie and the
// phone app sends the key in a header; newer apps and the website also say who they are.
function clientOf(req, usedCookie) {
  const said = String(req.get('x-client') || '').toLowerCase();
  const source = said === 'website' || said === 'android' ? (said === 'android' ? 'phone' : 'website') : (usedCookie ? 'website' : 'phone');
  const clean = (v) => String(v || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 100) || null;
  let device = clean(req.get('x-device'));
  if (!device && source === 'website') device = browserName(req.get('user-agent'));
  const forwarded = String(req.get('x-forwarded-for') || '').split(',')[0].trim();
  // Azure adds the port: 1.2.3.4:5678, or [::1]:5678 for IPv6.
  const ip = (forwarded.replace(/^\[([^\]]+)\](:\d+)?$/, '$1').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1')
    || req.socket.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 64) || null;
  return { source, device, ip };
}

function browserName(ua) {
  ua = String(ua || '');
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : null;
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser || os || null;
}

const AUDIT_ACTIONS = new Set(['created', 'updated', 'signin', 'signin_failed', 'signout']);
const snippet = (text) => (text || '').replace(/\s+/g, ' ').trim().slice(0, 120) || null;

/**
 * dataDir: where the local SQLite file goes when no SQL connection string is given.
 * sqlConnectionString: Azure SQL connection string or mssql config object; when set, Azure SQL is used.
 * accessKey: when set, the phone must send it (X-Access-Key header) and the website
 *   asks for it once per browser. Leave unset only on your own computer.
 * push: from createPush(); sends a Firebase push when a note is saved. Off when not given.
 * vision: { settings } from visionSettings() turns on photo analysis with Azure AI Vision.
 *   Off when not given. Tests pass { analyze } in place of the Azure call.
 */
// "  midrand   building " -> "midrand building"; at most 60 characters; "" -> null (no category).
function cleanCategory(value) {
  const c = value.replace(/\s+/g, ' ').trim().slice(0, 60);
  return c || null;
}

function createApp({ dataDir, sqlConnectionString, accessKey, push, vision }) {
  const db = openDb({ dataDir, sqlConnectionString });
  const live = createLive();
  push = push || createPush(null);
  // What Vision finds is a change to the note, so open apps and phones hear about it like any other.
  const captioner = createCaptioner({
    ...(vision || {}),
    db,
    onResult: (note) => { live.noteSaved(note); push.noteSaved(note); },
  });
  const cookieValue = accessKey ? sha256('website:' + accessKey) : null;

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => cb(null, PHOTO_TYPES.has(file.mimetype)),
  });

  const app = express();
  app.disable('x-powered-by');
  const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

  // Writing to the audit log never stops the request it records.
  async function audit(req, entry) {
    try {
      await db.addAudit({ at: Date.now(), ...clientOf(req, req.usedCookie), ...entry });
    } catch (err) {
      console.error('Audit log:', err.message);
    }
  }

  const toJson = (n) => ({
    id: n.id,
    text: n.text,
    // What the phone recognised in the photo, like "Dog, Grass, Pet", and where it was taken.
    description: n.description ?? null,
    // The category the note is filed under, like "Home"; null when it has none.
    category: n.category ?? null,
    // A sentence about the photo from Azure AI Vision, when that's set up.
    caption: n.caption ?? null,
    // Text read from the photo, and the rest of what Vision found: parts of the photo,
    // objects and people with their boxes, and where to crop it. null until it's analysed.
    photoText: n.photoText ?? null,
    vision: n.vision ?? null,
    latitude: n.latitude ?? null,
    longitude: n.longitude ?? null,
    createdAt: n.createdAt,
    receivedAt: n.receivedAt,
    photoUrl: n.photoVersion ? `/photos/${n.id}?v=${n.photoVersion}` : null,
    photoVersion: n.photoVersion || null,
  });

  app.get('/api/health', wrap(async (_req, res) => {
    try {
      await db.check();
      res.json({ ok: true, database: db.kind, accessKeyRequired: Boolean(accessKey), push: push.enabled,
        photoCaptions: captioner.status.state, photoFeatures: captioner.status.features,
        photoFeaturesUnavailable: captioner.status.unsupported });
    } catch {
      res.status(503).json({ ok: false, database: db.kind, error: 'The database is not reachable yet.' });
    }
  }));

  // The website trades the access key for a cookie, so photos (plain <img> tags) load too.
  app.post('/api/login', express.json({ limit: '2kb' }), wrap(async (req, res) => {
    if (!accessKey) return res.json({ ok: true });
    req.usedCookie = true;
    if (typeof req.body?.key !== 'string' || !sameSecret(req.body.key, accessKey)) {
      await audit(req, { action: 'signin_failed', details: 'Wrong access key' });
      return res.status(401).json({ error: 'That key is not right.' });
    }
    await audit(req, { action: 'signin' });
    const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie',
      `${COOKIE}=${cookieValue}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 90}${secure ? '; Secure' : ''}`);
    res.json({ ok: true });
  }));

  app.post('/api/logout', wrap(async (req, res) => {
    const cookie = readCookie(req, COOKIE);
    if (accessKey && cookie && sameSecret(cookie, cookieValue)) {
      req.usedCookie = true;
      await audit(req, { action: 'signout' });
    }
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  }));

  // Everything under /api and /photos below this line needs the key, when one is set.
  const requireKey = (req, res, next) => {
    if (!accessKey) return next();
    const header = req.get('x-access-key');
    if (header && sameSecret(header, accessKey)) return next();
    const cookie = readCookie(req, COOKIE);
    if (cookie && sameSecret(cookie, cookieValue)) { req.usedCookie = true; return next(); }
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
    // ?category=Home for one category, ?category= (empty) for notes with no category.
    const category = typeof req.query.category === 'string' ? cleanCategory(req.query.category) : undefined;
    res.json((await db.listNotes(q, 200, category)).map(toJson));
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

    // Optional, sent by app 0.7 and later. Left out means "keep what's there";
    // an empty description means the phone looked and found nothing.
    let description;
    if (req.body.description !== undefined) {
      if (typeof req.body.description !== 'string') return res.status(400).json({ error: 'description is invalid' });
      description = req.body.description.replace(/\s+/g, ' ').trim().slice(0, 500);
    }
    // Optional, sent by app 0.10 and later and the website. Left out means "keep what's there";
    // an empty category means the note has none.
    let category;
    if (req.body.category !== undefined) {
      if (typeof req.body.category !== 'string') return res.status(400).json({ error: 'category is invalid' });
      category = cleanCategory(req.body.category);
      // "home" files the note under an existing "Home", so one place isn't split in two.
      if (category) category = (await db.listCategories()).find((c) => c.name.toLowerCase() === category.toLowerCase())?.name || category;
    }
    let location;
    const { latitude: lat, longitude: lng } = req.body;
    if (lat !== undefined || lng !== undefined) {
      if (lat === '' && lng === '') location = null; // the photo has no location
      else {
        const latitude = Number(lat);
        const longitude = Number(lng);
        if (lat === '' || lng === '' || !Number.isFinite(latitude) || !Number.isFinite(longitude)
          || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
          return res.status(400).json({ error: 'latitude and longitude are invalid' });
        }
        location = { latitude, longitude };
      }
    }

    const before = await db.getNote(id);
    let photo = req.file ? { contentType: req.file.mimetype, data: req.file.buffer } : null;
    // The phone sends its photo again with every edit. The same picture isn't stored
    // again, so other phones don't download it again and the log doesn't call it new.
    if (photo && before?.photoVersion) {
      const current = await db.getPhoto(id);
      if (current && current.data.equals(photo.data)) photo = null;
    }
    const saved = await db.saveNote({ id, text, createdAt, photo, description, location, category });
    res.status(before ? 200 : 201).json(toJson(saved));
    live.noteSaved(saved);
    push.noteSaved(saved);
    if (saved.photoVersion && saved.vision == null) captioner.queue(id, saved.photoVersion);

    // A note sent again unchanged (a retry) isn't logged.
    const summary = snippet(text) || (saved.description ? 'Photo: ' + snippet(saved.description) : null);
    if (!before) {
      const parts = [photo ? 'With a photo' : 'Text only'];
      if (saved.category) parts.push(`in ${saved.category}`);
      if (saved.description) parts.push(`showing ${saved.description}`);
      if (saved.latitude != null) parts.push('GPS location');
      await audit(req, { action: 'created', noteId: id, summary, details: parts.join(', ').slice(0, 400) });
    } else {
      const changes = [];
      if (before.text !== text) changes.push('Text changed');
      if (photo) changes.push(before.photoVersion ? 'Photo replaced' : 'Photo added');
      if ((before.category ?? null) !== (saved.category ?? null)) {
        changes.push(saved.category ? `Moved to ${saved.category}` : `Taken out of ${before.category}`);
      }
      if ((before.description ?? null) !== (saved.description ?? null) && saved.description) {
        changes.push(`${before.description ? 'Recognised again' : 'Recognised'}: ${saved.description}`);
      }
      if (before.latitude !== saved.latitude || before.longitude !== saved.longitude) {
        changes.push(saved.latitude == null ? 'GPS location removed' : before.latitude == null ? 'GPS location added' : 'GPS location changed');
      }
      if (changes.length) await audit(req, { action: 'updated', noteId: id, summary, details: changes.join(', ').slice(0, 400) });
    }
  }));

  // Categories in use, with how many notes each has, for the website's list.
  app.get('/api/categories', wrap(async (_req, res) => {
    res.json(await db.listCategories());
  }));

  // The audit log, newest first. ?before=<id> pages back; ?action= and ?source= filter.
  app.get('/api/audit', wrap(async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
    const before = req.query.before === undefined ? null : Number(req.query.before);
    if (before !== null && (!Number.isSafeInteger(before) || before < 1)) return res.status(400).json({ error: 'before is invalid' });
    // action can list several: ?action=signin,signin_failed,signout
    const action = typeof req.query.action === 'string' && req.query.action ? [...new Set(req.query.action.split(','))] : null;
    if (action && !action.every((a) => AUDIT_ACTIONS.has(a))) return res.status(400).json({ error: 'action is invalid' });
    const source = typeof req.query.source === 'string' && req.query.source ? req.query.source : null;
    if (source && source !== 'phone' && source !== 'website') return res.status(400).json({ error: 'source is invalid' });
    res.json(await db.listAudit({ limit, before, action, source }));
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
  app.locals.captioner = captioner;
  return app;
}

module.exports = { createApp };
