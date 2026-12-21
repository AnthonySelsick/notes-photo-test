// Runs against local SQLite by default. Set TEST_SQL_CONNECTION_STRING to run the
// same tests against SQL Server / Azure SQL (the GitHub build does this).
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../app');
const { createCaptioner, visionSettings } = require('../vision');
const http = require('node:http');

const sqlConnectionString = process.env.TEST_SQL_CONNECTION_STRING || '';
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64'
);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

async function start(options) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-test-'));
  const app = createApp({ dataDir, sqlConnectionString, ...options });
  await app.locals.db.reset();
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    app,
    async stop() {
      app.locals.captioner.stop();
      await app.locals.captioner.idle();
      app.locals.live.close();
      server.close();
      await app.locals.db.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

function form(fields, photo, type = 'image/jpeg') {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  if (photo) fd.append('photo', new Blob([photo], { type }), 'p.jpg');
  return fd;
}

// Reads a Server-Sent Events stream until it has an event with the given name.
async function nextEvent(reader, name, timeoutMs = 3000) {
  const decoder = new TextDecoder();
  let buffer = '';
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop();
    for (const block of blocks) {
      const lines = block.split('\n');
      const event = lines.find((l) => l.startsWith('event: '))?.slice(7);
      const data = lines.find((l) => l.startsWith('data: '))?.slice(6);
      if (event === name) return JSON.parse(data);
    }
    if (Date.now() > deadline) throw new Error(`no ${name} event`);
    const { value, done } = await Promise.race([
      reader.read(),
      new Promise((r) => setTimeout(() => r({ value: undefined, done: false }), deadline - Date.now() + 10)),
    ]);
    if (done) throw new Error('stream ended');
    if (value) buffer += decoder.decode(value, { stream: true });
  }
}

describe(`notes API on ${sqlConnectionString ? 'SQL Server' : 'SQLite'}`, () => {
  let s;
  before(async () => { s = await start({}); });
  after(() => s.stop());

  test('health reports the database', async () => {
    const res = await fetch(`${s.base}/api/health`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).database, sqlConnectionString ? 'Azure SQL' : 'SQLite');
  });

  test('saves a note with a photo and serves the photo', async () => {
    const res = await fetch(`${s.base}/api/notes`, {
      method: 'POST',
      body: form({ id: '11111111-aaaa-bbbb-cccc-000000000001', text: 'Broken gate at depot ✓', createdAt: 1000 }, JPEG),
    });
    assert.equal(res.status, 201);
    const note = await res.json();
    assert.equal(note.text, 'Broken gate at depot ✓');
    assert.match(note.photoUrl, /^\/photos\/11111111-aaaa-bbbb-cccc-000000000001\?v=\d+$/);
    const photo = await fetch(s.base + note.photoUrl);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await photo.arrayBuffer()), JPEG);
  });

  test('a new photo replaces the old one and gets a new address', async () => {
    const id = '11111111-aaaa-bbbb-cccc-000000000001';
    const before = (await (await fetch(`${s.base}/api/notes/${id}`)).json()).photoUrl;
    await new Promise((r) => setTimeout(r, 5));
    const res = await fetch(`${s.base}/api/notes`, {
      method: 'POST', body: form({ id, text: 'Broken gate at depot ✓', createdAt: 1000 }, PNG, 'image/png'),
    });
    assert.equal(res.status, 200);
    const after = (await res.json()).photoUrl;
    assert.notEqual(after, before);
    const photo = await fetch(s.base + after);
    assert.equal(photo.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await photo.arrayBuffer()), PNG);
  });

  test('saves a note without a photo, and resending updates it', async () => {
    const id = '11111111-aaaa-bbbb-cccc-000000000002';
    let res = await fetch(`${s.base}/api/notes`, { method: 'POST', body: form({ id, text: 'Milk 50% off [promo]', createdAt: 2000 }) });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).photoUrl, null);
    res = await fetch(`${s.base}/api/notes`, { method: 'POST', body: form({ id, text: 'Milk 50% off [promo] at Spar', createdAt: 2000 }) });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).text, 'Milk 50% off [promo] at Spar');
  });

  test('lists newest first and searches text', async () => {
    const all = await (await fetch(`${s.base}/api/notes`)).json();
    assert.deepEqual(all.map((n) => n.createdAt), [2000, 1000]);
    const hits = await (await fetch(`${s.base}/api/notes?q=GATE`)).json();
    assert.equal(hits.length, 1);
    assert.equal(hits[0].text, 'Broken gate at depot ✓');
    // %, _ and [ are wildcards in SQL; search must treat them as plain characters.
    for (const q of ['%', '[promo]', '_']) {
      const r = await (await fetch(`${s.base}/api/notes?q=${encodeURIComponent(q)}`)).json();
      assert.equal(r.length, q === '_' ? 0 : 1, `search for ${q}`);
    }
    assert.equal((await (await fetch(`${s.base}/api/notes?q=nothing-here`)).json()).length, 0);
  });

  test('lists what changed since a time, oldest first, for the phone', async () => {
    const all = await (await fetch(`${s.base}/api/notes?since=0`)).json();
    assert.equal(all.length, 2);
    assert.ok(all[0].receivedAt <= all[1].receivedAt);
    const last = all[1];
    // Asking from the last time seen gives at least that note again, and nothing older.
    const again = await (await fetch(`${s.base}/api/notes?since=${last.receivedAt}`)).json();
    assert.ok(again.some((n) => n.id === last.id));
    assert.ok(again.every((n) => n.receivedAt >= last.receivedAt));
    // A changed note comes back with a newer time.
    await new Promise((r) => setTimeout(r, 5));
    const res = await fetch(`${s.base}/api/notes`, { method: 'POST', body: form({ id: all[0].id, text: all[0].text + ' (edited)', createdAt: all[0].createdAt }) });
    assert.equal(res.status, 200);
    const later = await (await fetch(`${s.base}/api/notes?since=${last.receivedAt + 1}`)).json();
    assert.deepEqual(later.map((n) => n.text), [all[0].text + ' (edited)']);
    const withPhoto = all.find((n) => n.photoUrl);
    if (withPhoto) assert.ok(withPhoto.photoUrl.endsWith(`v=${withPhoto.photoVersion}`));
    assert.equal((await fetch(`${s.base}/api/notes?since=abc`)).status, 400);
  });

  test('rejects bad input', async () => {
    let res = await fetch(`${s.base}/api/notes`, { method: 'POST', body: form({ id: 'x', text: 'a', createdAt: 1 }) });
    assert.equal(res.status, 400);
    res = await fetch(`${s.base}/api/notes`, { method: 'POST', body: form({ id: '11111111-aaaa-bbbb-cccc-000000000009', text: 'a' }) });
    assert.equal(res.status, 400);
    res = await fetch(`${s.base}/api/notes/nope`);
    assert.equal(res.status, 404);
    res = await fetch(`${s.base}/photos/11111111-aaaa-bbbb-cccc-000000000002`);
    assert.equal(res.status, 404);
  });

  test('serves the website', async () => {
    const res = await fetch(s.base + '/');
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Notes and photos/);
  });
});

describe('access key', () => {
  let s;
  before(async () => { s = await start({ accessKey: 'test-key-123' }); });
  after(() => s.stop());

  test('blocks the API and photos without the key', async () => {
    assert.equal((await fetch(`${s.base}/api/notes`)).status, 401);
    assert.equal((await fetch(`${s.base}/photos/11111111-aaaa-bbbb-cccc-000000000001`)).status, 401);
    const res = await fetch(`${s.base}/api/notes`, {
      method: 'POST', body: form({ id: '22222222-aaaa-bbbb-cccc-000000000001', text: 'x', createdAt: 5 }),
    });
    assert.equal(res.status, 401);
    assert.equal((await fetch(`${s.base}/api/notes`, { headers: { 'X-Access-Key': 'wrong' } })).status, 401);
  });

  test('the phone can send with the key header', async () => {
    const res = await fetch(`${s.base}/api/notes`, {
      method: 'POST', headers: { 'X-Access-Key': 'test-key-123' },
      body: form({ id: '22222222-aaaa-bbbb-cccc-000000000001', text: 'From the phone', createdAt: 5 }, JPEG),
    });
    assert.equal(res.status, 201);
  });

  test('the website logs in once and then sees notes and photos', async () => {
    let res = await fetch(`${s.base}/api/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'nope' }),
    });
    assert.equal(res.status, 401);
    res = await fetch(`${s.base}/api/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'test-key-123' }),
    });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    assert.ok(!cookie.includes('test-key-123'), 'the cookie must not hold the key itself');
    const notes = await (await fetch(`${s.base}/api/notes`, { headers: { cookie } })).json();
    assert.equal(notes[0].text, 'From the phone');
    assert.equal((await fetch(s.base + notes[0].photoUrl, { headers: { cookie } })).status, 200);
    // The website page and health check stay open so the key form can load.
    assert.equal((await fetch(`${s.base}/`)).status, 200);
    assert.equal((await fetch(`${s.base}/api/health`)).status, 200);
  });
});

describe('live updates and push', () => {
  let s;
  const pushed = [];
  before(async () => {
    s = await start({ accessKey: 'k-live', push: { enabled: true, noteSaved: (n) => pushed.push(n.id) } });
  });
  after(() => s.stop());

  test('the events stream needs the access key', async () => {
    const res = await fetch(`${s.base}/api/events`);
    assert.equal(res.status, 401);
  });

  test('an open stream hears about a saved note straight away, and push is told too', async () => {
    const controller = new AbortController();
    const res = await fetch(`${s.base}/api/events`, { headers: { 'X-Access-Key': 'k-live' }, signal: controller.signal });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/event-stream/);
    const reader = res.body.getReader();
    const id = '33333333-aaaa-bbbb-cccc-000000000001';
    const waiting = nextEvent(reader, 'note');
    const post = await fetch(`${s.base}/api/notes`, {
      method: 'POST', headers: { 'X-Access-Key': 'k-live' }, body: form({ id, text: 'live', createdAt: 5 }),
    });
    assert.equal(post.status, 201);
    const event = await waiting;
    assert.equal(event.id, id);
    assert.ok(event.receivedAt > 0);
    assert.equal(Object.keys(event).includes('text'), false);
    assert.deepEqual(pushed, [id]);
    controller.abort();
  });

  test('health says whether push is on', async () => {
    const res = await fetch(`${s.base}/api/health`);
    assert.equal((await res.json()).push, true);
  });
});

describe('audit log', () => {
  const KEY = 'audit-test-key';
  let s;
  before(async () => { s = await start({ accessKey: KEY }); });
  after(async () => { await s.stop(); });

  const phone = { 'X-Access-Key': KEY, 'X-Device': 'Samsung SM-A546E' };
  const audit = async (qs = '') => (await fetch(`${s.base}/api/audit${qs}`, { headers: { 'X-Access-Key': KEY } })).json();

  test('records sign-ins, new notes, real changes and who made them, newest first', async () => {
    let res = await fetch(`${s.base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36' }, body: JSON.stringify({ key: 'nope' }) });
    assert.equal(res.status, 401);
    res = await fetch(`${s.base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36' }, body: JSON.stringify({ key: KEY }) });
    const cookie = res.headers.get('set-cookie').split(';')[0];

    const id = 'audit-note-0001';
    await fetch(`${s.base}/api/notes`, { method: 'POST', headers: phone, body: form({ id, text: 'Gate code   is 4411', createdAt: 1 }) });
    // Sent again unchanged: a retry, so nothing new is logged.
    await fetch(`${s.base}/api/notes`, { method: 'POST', headers: phone, body: form({ id, text: 'Gate code   is 4411', createdAt: 1 }) });
    // Changed on the website, with a photo.
    res = await fetch(`${s.base}/api/notes`, { method: 'POST', headers: { Cookie: cookie, 'X-Client': 'website', 'X-Forwarded-For': '41.13.2.9:50312' }, body: form({ id, text: 'Gate code is 4412', createdAt: 1 }, JPEG) });
    assert.equal(res.status, 200);

    const rows = await audit();
    assert.deepEqual(rows.map((r) => r.action), ['updated', 'created', 'signin', 'signin_failed']);
    const [updated, created, signin, failed] = rows;
    assert.equal(updated.source, 'website');
    assert.equal(updated.ip, '41.13.2.9');
    assert.equal(updated.details, 'Text changed, Photo added');
    assert.equal(updated.summary, 'Gate code is 4412');
    assert.equal(created.source, 'phone');
    assert.equal(created.device, 'Samsung SM-A546E');
    assert.equal(created.noteId, id);
    assert.equal(created.summary, 'Gate code is 4411');
    assert.equal(created.details, 'Text only');
    assert.equal(signin.source, 'website');
    assert.equal(signin.device, 'Chrome on Windows');
    assert.equal(failed.details, 'Wrong access key');
    assert.ok(rows[0].id > rows[1].id && rows[0].at >= rows[1].at);

    // The phone edits the text and sends the same photo again: only the text change is logged,
    // and the photo keeps its version so other phones don't fetch it again.
    const photoVersion = (await (await fetch(`${s.base}/api/notes/${id}`, { headers: phone })).json()).photoVersion;
    res = await fetch(`${s.base}/api/notes`, { method: 'POST', headers: phone, body: form({ id, text: 'Gate code is 4413', createdAt: 1 }, JPEG) });
    assert.equal((await res.json()).photoVersion, photoVersion);
    const [latest] = await audit();
    assert.equal(latest.details, 'Text changed');
    assert.equal(latest.source, 'phone');
  });

  test('pages back, filters, and needs the key', async () => {
    const all = await audit();
    const page = await audit(`?limit=2&before=${all[1].id}`);
    assert.deepEqual(page.map((r) => r.id), all.slice(2, 4).map((r) => r.id));
    assert.deepEqual((await audit('?source=phone')).map((r) => r.action), ['updated', 'created']);
    assert.deepEqual((await audit('?action=signin')).length, 1);
    assert.deepEqual((await audit('?action=signin,signin_failed')).map((r) => r.action), ['signin', 'signin_failed']);
    assert.equal((await fetch(`${s.base}/api/audit?action=drop`, { headers: { 'X-Access-Key': KEY } })).status, 400);
    assert.equal((await fetch(`${s.base}/api/audit`)).status, 401);
  });
});

describe('photo description and GPS location', () => {
  let s;
  before(async () => { s = await start(); });
  after(async () => { await s.stop(); });
  const post = (fields, photo) => fetch(`${s.base}/api/notes`, { method: 'POST', headers: { 'X-Client': 'android', 'X-Device': 'Pixel 8' }, body: form(fields, photo) });
  const get = async (id) => (await fetch(`${s.base}/api/notes/${id}`)).json();

  test('stores what is in the photo and where it was taken, and searches the description', async () => {
    const id = 'geo-note-0001';
    let res = await post({ id, text: '', createdAt: 5, description: '  Dog,   Grass  ', latitude: '-26.2041', longitude: '28.0473' }, JPEG);
    assert.equal(res.status, 201);
    let n = await res.json();
    assert.equal(n.description, 'Dog, Grass');
    assert.equal(n.latitude, -26.2041);
    assert.equal(n.longitude, 28.0473);

    const found = await (await fetch(`${s.base}/api/notes?q=grass`)).json();
    assert.deepEqual(found.map((x) => x.id), [id]);

    // An older app that doesn't send them leaves them as they are.
    res = await post({ id, text: 'Our dog', createdAt: 5 }, JPEG);
    n = await res.json();
    assert.equal(n.description, 'Dog, Grass');
    assert.equal(n.latitude, -26.2041);

    // Empty values clear the location; an empty description means "looked, found nothing".
    n = await (await post({ id, text: 'Our dog', createdAt: 5, description: '', latitude: '', longitude: '' })).json();
    assert.equal(n.description, '');
    assert.equal(n.latitude, null);
    assert.equal(n.longitude, null);
    assert.equal((await get(id)).latitude, null);

    // The phone's changes go through to other phones.
    const changed = await (await fetch(`${s.base}/api/notes?since=0`)).json();
    assert.ok('description' in changed[0] && 'latitude' in changed[0]);

    const log = await (await fetch(`${s.base}/api/audit`)).json();
    assert.deepEqual(log.map((r) => r.details), [
      'GPS location removed',
      'Text changed',
      'With a photo, showing Dog, Grass, GPS location',
    ]);
    assert.equal(log[2].summary, 'Photo: Dog, Grass');
  });

  test('a web photo described later by a phone is logged as recognised', async () => {
    const id = 'geo-note-0002';
    await post({ id, text: 'From the website', createdAt: 6 }, PNG);
    const n = await (await post({ id, text: 'From the website', createdAt: 6, description: 'Building', latitude: '', longitude: '' }, PNG)).json();
    assert.equal(n.description, 'Building');
    // The log is written just after the answer, so give it a moment.
    let latest;
    for (let i = 0; i < 50; i++) {
      [latest] = await (await fetch(`${s.base}/api/audit`)).json();
      if (latest?.details === 'Recognised: Building') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(latest.details, 'Recognised: Building');
  });

  test('rejects a bad location', async () => {
    for (const bad of [{ latitude: '91', longitude: '0' }, { latitude: '10' }, { latitude: 'x', longitude: '1' }, { latitude: '', longitude: '5' }]) {
      const res = await post({ id: 'geo-note-0003', text: 'x', createdAt: 7, ...bad });
      assert.equal(res.status, 400, JSON.stringify(bad));
    }
  });
});

describe('note categories', () => {
  let s;
  before(async () => { s = await start(); });
  after(async () => { await s.stop(); });
  const post = (fields) => fetch(`${s.base}/api/notes`, { method: 'POST', body: form(fields) });
  const list = async (qs) => (await (await fetch(`${s.base}/api/notes${qs}`)).json()).map((n) => n.id);

  test('files notes under a category, lists them by category, and keeps it when not sent', async () => {
    let n = await (await post({ id: 'cat-note-0001', text: 'Lift serviced', createdAt: 30, category: '  Midrand   building ' })).json();
    assert.equal(n.category, 'Midrand building');
    // Same name in other letters goes to the same category.
    n = await (await post({ id: 'cat-note-0002', text: 'Gate code', createdAt: 31, category: 'midrand BUILDING' })).json();
    assert.equal(n.category, 'Midrand building');
    await post({ id: 'cat-note-0003', text: 'Fix tap', createdAt: 32, category: 'Home' });
    await post({ id: 'cat-note-0004', text: 'Loose thought', createdAt: 33 });

    assert.deepEqual(await (await fetch(`${s.base}/api/categories`)).json(),
      [{ name: 'Home', notes: 1 }, { name: 'Midrand building', notes: 2 }]);
    assert.deepEqual(await list('?category=Midrand%20building'), ['cat-note-0002', 'cat-note-0001']);
    assert.deepEqual(await list('?category=home'), ['cat-note-0003']);
    assert.ok((await list('?category=')).includes('cat-note-0004'));
    assert.ok(!(await list('?category=')).includes('cat-note-0003'));
    // Search finds a note by its category's name, and works inside a category.
    assert.deepEqual(await list('?q=midrand'), ['cat-note-0002', 'cat-note-0001']);
    assert.deepEqual(await list('?q=gate&category=Midrand%20building'), ['cat-note-0002']);

    // An app that doesn't send a category leaves it; an empty one takes the note out.
    n = await (await post({ id: 'cat-note-0003', text: 'Fix tap today', createdAt: 32 })).json();
    assert.equal(n.category, 'Home');
    n = await (await post({ id: 'cat-note-0003', text: 'Fix tap today', createdAt: 32, category: '' })).json();
    assert.equal(n.category, null);
    // Phones see the change.
    const changed = await (await fetch(`${s.base}/api/notes?since=${n.receivedAt}`)).json();
    assert.equal(changed.find((x) => x.id === 'cat-note-0003').category, null);
  });
});

describe('follow-ups, more photos and videos, and deletes', () => {
  const { createDiskStore } = require('../videos');
  let s;
  let videoDir;
  before(async () => {
    videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-videos-'));
    s = await start({ videos: createDiskStore(videoDir) });
  });
  after(async () => { await s.stop(); fs.rmSync(videoDir, { recursive: true, force: true }); });
  const post = (fields, photo) => fetch(`${s.base}/api/notes`, { method: 'POST', body: form(fields, photo) });
  const get = async (id) => (await fetch(`${s.base}/api/notes/${id}`)).json();
  const addMedia = (id, mediaId, data, type) => {
    const fd = new FormData();
    fd.append('mediaId', mediaId);
    fd.append('createdAt', '1000');
    fd.append('file', new Blob([data], { type }), 'f');
    return fetch(`${s.base}/api/notes/${id}/media`, { method: 'POST', body: fd });
  };

  test('a follow-up has a due time and can be marked done, and is kept when not sent', async () => {
    const id = 'fup-note-0001';
    let n = await (await post({ id, text: 'Fix leak', createdAt: 40, dueAt: '1800000000000', done: '0' })).json();
    assert.equal(n.dueAt, 1800000000000);
    assert.equal(n.done, false);
    n = await (await post({ id, text: 'Fix leak', createdAt: 40 })).json();
    assert.equal(n.dueAt, 1800000000000);
    n = await (await post({ id, text: 'Fix leak', createdAt: 40, done: '1' })).json();
    assert.equal(n.done, true);
    n = await (await post({ id, text: 'Fix leak', createdAt: 40, dueAt: '', done: '0' })).json();
    assert.equal(n.dueAt, null);
    assert.equal((await post({ id, text: 'x', createdAt: 40, dueAt: 'soon' })).status, 400);
    assert.equal((await post({ id, text: 'x', createdAt: 40, done: 'maybe' })).status, 400);
  });

  test('more photos and a video on one note, shown, synced and removed', async () => {
    const id = 'media-note-0001';
    await post({ id, text: 'Walk round', createdAt: 50 }, JPEG);
    let res = await addMedia(id, 'media-photo-0001', PNG, 'image/png');
    assert.equal(res.status, 201);
    const photo = await res.json();
    assert.equal(photo.kind, 'photo');
    assert.equal(photo.url, '/media/media-photo-0001');
    // A retry doesn't add it twice.
    res = await addMedia(id, 'media-photo-0001', PNG, 'image/png');
    assert.equal(res.status, 200);
    const video = Buffer.from('not really a video, but bytes all the same');
    res = await addMedia(id, 'media-video-0001', video, 'video/mp4');
    assert.equal(res.status, 201);
    let n = await get(id);
    assert.deepEqual(n.media.map((m) => [m.id, m.kind]), [['media-photo-0001', 'photo'], ['media-video-0001', 'video']]);
    assert.equal(n.photoUrl.startsWith('/photos/'), true); // the first photo is still the note's photo

    // Phones see the note as changed.
    const changed = await (await fetch(`${s.base}/api/notes?since=${n.receivedAt}`)).json();
    assert.equal(changed.find((x) => x.id === id).media.length, 2);

    const got = await fetch(`${s.base}/media/media-photo-0001`);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), PNG);
    const played = await fetch(`${s.base}/media/media-video-0001`);
    assert.equal(played.status, 200);
    assert.deepEqual(Buffer.from(await played.arrayBuffer()), video);
    // Videos can be played from part-way through.
    const part = await fetch(`${s.base}/media/media-video-0001`, { headers: { Range: 'bytes=0-3' } });
    assert.equal(part.status, 206);

    assert.equal((await addMedia(id, 'media-text-0001', Buffer.from('hi'), 'text/plain')).status, 400);
    assert.equal((await addMedia('no-such-note-0001', 'media-photo-0002', PNG, 'image/png')).status, 404);

    // A note sent again without media keeps them.
    n = await (await post({ id, text: 'Walk round the block', createdAt: 50 })).json();
    assert.equal(n.media.length, 2);

    res = await fetch(`${s.base}/api/notes/${id}/media/media-video-0001`, { method: 'DELETE' });
    assert.equal(res.status, 204);
    assert.equal(fs.readdirSync(videoDir).length, 0);
    assert.equal((await fetch(`${s.base}/api/notes/${id}/media/media-video-0001`, { method: 'DELETE' })).status, 204);
    assert.deepEqual((await get(id)).media.map((m) => m.id), ['media-photo-0001']);
  });

  test('videos are turned down when no storage is set up', async () => {
    const plain = await start();
    try {
      await fetch(`${plain.base}/api/notes`, { method: 'POST', body: form({ id: 'novid-note-0001', text: 'x', createdAt: 1 }) });
      const fd = new FormData();
      fd.append('mediaId', 'novid-media-0001');
      fd.append('file', new Blob([Buffer.from('v')], { type: 'video/mp4' }), 'v.mp4');
      const res = await fetch(`${plain.base}/api/notes/novid-note-0001/media`, { method: 'POST', body: fd });
      assert.equal(res.status, 503);
      assert.equal((await (await fetch(`${plain.base}/api/health`)).json()).videos, false);
    } finally {
      await plain.stop();
    }
  });

  test('a deleted note is gone, phones are told, and sending it again brings it back', async () => {
    const id = 'del-note-0001';
    await post({ id, text: 'Old note', createdAt: 60 }, JPEG);
    await addMedia(id, 'del-media-0001', PNG, 'image/png');
    const t0 = Date.now() - 1;
    let res = await fetch(`${s.base}/api/notes/${id}`, { method: 'DELETE' });
    assert.equal(res.status, 204);
    assert.equal((await fetch(`${s.base}/api/notes/${id}`)).status, 404);
    assert.equal((await fetch(`${s.base}/media/del-media-0001`)).status, 404);
    assert.equal((await fetch(`${s.base}/photos/${id}`)).status, 404);
    const deletions = await (await fetch(`${s.base}/api/deletions?since=${t0}`)).json();
    assert.deepEqual(deletions.map((d) => d.id), [id]);
    // Deleting again is fine (a retry).
    assert.equal((await fetch(`${s.base}/api/notes/${id}`, { method: 'DELETE' })).status, 204);
    // A phone that edited it meanwhile sends it again: it's back, and no longer listed as deleted.
    await post({ id, text: 'Old note, edited', createdAt: 60 });
    assert.equal((await get(id)).text, 'Old note, edited');
    assert.deepEqual((await (await fetch(`${s.base}/api/deletions?since=${t0}`)).json()).map((d) => d.id), []);
  });
});

describe('video links from Azure Blob Storage', () => {
  test('playing a video hands over a short-lived link', async () => {
    const stored = [];
    const fake = {
      kind: 'Azure Blob Storage',
      async put(name, filePath, type) { stored.push({ name, type, size: fs.statSync(filePath).size }); },
      async link(name) { return `https://example.blob.core.windows.net/note-videos/${name}?sig=x`; },
      async remove() {},
    };
    const s = await start({ videos: fake });
    try {
      await fetch(`${s.base}/api/notes`, { method: 'POST', body: form({ id: 'blob-note-0001', text: 'x', createdAt: 1 }) });
      const fd = new FormData();
      fd.append('mediaId', 'blob-media-0001');
      fd.append('file', new Blob([Buffer.alloc(1000)], { type: 'video/quicktime' }), 'v.mov');
      assert.equal((await fetch(`${s.base}/api/notes/blob-note-0001/media`, { method: 'POST', body: fd })).status, 201);
      assert.deepEqual(stored, [{ name: 'blob-note-0001/blob-media-0001.mov', type: 'video/quicktime', size: 1000 }]);
      const res = await fetch(`${s.base}/media/blob-media-0001`, { redirect: 'manual' });
      assert.equal(res.status, 302);
      assert.equal(res.headers.get('location'), 'https://example.blob.core.windows.net/note-videos/blob-note-0001/blob-media-0001.mov?sig=x');
    } finally {
      await s.stop();
    }
  });

  test('the storage setting needs the whole connection string', () => {
    const { videoStorageSettings } = require('../videos');
    assert.equal(videoStorageSettings({}), null);
    assert.throws(() => videoStorageSettings({ AZURE_STORAGE_CONNECTION_STRING: 'nonsense' }), /Connection string/);
    assert.deepEqual(videoStorageSettings({ AZURE_STORAGE_CONNECTION_STRING: 'DefaultEndpointsProtocol=https;AccountName=a;AccountKey=b;EndpointSuffix=core.windows.net' }).container, 'note-videos');
  });
});

describe('photo analysis with Azure AI Vision', () => {
  let s;
  const seen = [];
  let fail = null;
  before(async () => {
    s = await start({
      vision: {
        spacingMs: 0,
        analyze: async (photo) => {
          seen.push(photo.data.length);
          if (fail) { const e = fail; fail = null; throw e; }
          if (photo.contentType !== 'image/png') return 'A dog lying on the grass';
          return {
            caption: 'a building at night',
            text: 'OPEN 24 HOURS\nMain Street',
            details: { width: 100, height: 50, people: [{ c: 0.9, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.8 } }], objects: [], dense: [], lines: [] },
          };
        },
      },
    });
  });
  after(async () => { await s.stop(); });
  const post = (fields, photo, type) => fetch(`${s.base}/api/notes`, { method: 'POST', body: form(fields, photo, type) });
  const get = async (id) => (await fetch(`${s.base}/api/notes/${id}`)).json();
  const idle = () => s.app.locals.captioner.idle();

  test('captions a new photo, keeps it for an unchanged photo, and redoes it for a new one', async () => {
    const health = await (await fetch(`${s.base}/api/health`)).json();
    assert.equal(health.photoCaptions, 'on');

    const id = 'cap-note-0001';
    let n = await (await post({ id, text: 'Walk', createdAt: 10 }, JPEG)).json();
    assert.equal(n.caption, null);
    await idle();
    n = await get(id);
    assert.equal(n.caption, 'A dog lying on the grass');
    const captionedAt = n.receivedAt;

    // Phones fetch it: the caption counts as a change.
    const changed = await (await fetch(`${s.base}/api/notes?since=${captionedAt}`)).json();
    assert.equal(changed.find((x) => x.id === id)?.caption, 'A dog lying on the grass');

    // The phone resends the same photo with an edit: no new caption call.
    const calls = seen.length;
    n = await (await post({ id, text: 'Walk in the park', createdAt: 10 }, JPEG)).json();
    await idle();
    assert.equal(seen.length, calls);
    assert.equal(n.caption, 'A dog lying on the grass');

    // A different photo clears the old caption and gets a new one.
    n = await (await post({ id, text: 'Walk in the park', createdAt: 10 }, PNG, 'image/png')).json();
    assert.equal(n.caption, null);
    await idle();
    n = await get(id);
    assert.equal(n.caption, 'A building at night');
    assert.equal(n.photoText, 'OPEN 24 HOURS\nMain Street');
    assert.equal(n.vision.people.length, 1);
    assert.equal(n.vision.width, 100);

    const found = await (await fetch(`${s.base}/api/notes?q=building`)).json();
    assert.deepEqual(found.map((x) => x.id), [id]);
    // Text in the photo is searchable.
    const byText = await (await fetch(`${s.base}/api/notes?q=main street`)).json();
    assert.deepEqual(byText.map((x) => x.id), [id]);
    // An analysed photo isn't analysed again by the background check.
    const before = seen.length;
    await s.app.locals.captioner.sweep();
    await idle();
    assert.equal(seen.length, before);
  });

  test('a failed caption is tried again by the background check', async () => {
    const id = 'cap-note-0002';
    fail = new Error('Azure AI Vision had a problem (error 500).');
    await post({ id, text: '', createdAt: 11 }, JPEG);
    await idle();
    assert.equal((await get(id)).caption, null);
    await s.app.locals.captioner.sweep();
    await idle();
    assert.equal((await get(id)).caption, 'A dog lying on the grass');
  });
});

describe('Azure AI Vision calls', () => {
  let server;
  let reply;
  const requests = [];
  before(async () => {
    server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        requests.push({ url: req.url, key: req.headers['ocp-apim-subscription-key'], type: req.headers['content-type'], size: Buffer.concat(chunks).length });
        const [status, body] = Array.isArray(reply[0]) ? reply.shift() : reply;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
  });
  after(() => server.close());

  function captioner(saved) {
    const notes = new Map([['n1', { version: 7 }]]);
    const db = {
      getPhoto: async () => ({ contentType: 'image/jpeg', data: JPEG, version: 7 }),
      setVision: async (id, version, result) => { saved.push({ id, version, ...result }); return notes.get(id) && { id }; },
      listUnanalysed: async () => [],
    };
    const quiet = { error() {} };
    return createCaptioner({ settings: { endpoint: `http://127.0.0.1:${server.address().port}`, key: 'k1' }, db, spacingMs: 0, sweepMs: 1e9, log: quiet });
  }

  const AZURE_REPLY = {
    metadata: { width: 1000, height: 500 },
    captionResult: { text: 'a dog lying on the grass', confidence: 0.8 },
    denseCaptionsResult: { values: [
      { text: 'a dog lying on the grass', confidence: 0.8, boundingBox: { x: 0, y: 0, w: 1000, h: 500 } },
      { text: 'a brown dog', confidence: 0.75, boundingBox: { x: 100, y: 100, w: 300, h: 200 } },
      { text: 'blurry thing', confidence: 0.2, boundingBox: { x: 0, y: 0, w: 10, h: 10 } },
    ] },
    readResult: { blocks: [{ lines: [
      { text: 'NO DOGS', boundingPolygon: [{ x: 600, y: 50 }, { x: 800, y: 50 }, { x: 800, y: 100 }, { x: 600, y: 100 }] },
      { text: 'ALLOWED', boundingPolygon: [{ x: 600, y: 110 }, { x: 800, y: 110 }, { x: 800, y: 150 }, { x: 600, y: 150 }] },
    ] }] },
    objectsResult: { values: [
      { boundingBox: { x: 100, y: 100, w: 300, h: 200 }, tags: [{ name: 'dog', confidence: 0.9 }] },
      { boundingBox: { x: 0, y: 0, w: 5, h: 5 }, tags: [{ name: 'cat', confidence: 0.3 }] },
    ] },
    peopleResult: { values: [
      { boundingBox: { x: 500, y: 0, w: 100, h: 500 }, confidence: 0.93 },
      { boundingBox: { x: 0, y: 0, w: 10, h: 10 }, confidence: 0.01 },
    ] },
    smartCropsResult: { values: [{ aspectRatio: 1.33, boundingBox: { x: 50, y: 0, w: 665, h: 500 } }] },
  };

  test('asks for every feature in one call and saves what it found', async () => {
    reply = [200, AZURE_REPLY];
    const saved = [];
    const c = captioner(saved);
    c.queue('n1', 7);
    await c.idle();
    c.stop();
    assert.equal(saved.length, 1);
    const [{ caption, text, details }] = saved;
    assert.equal(caption, 'A dog lying on the grass');
    assert.equal(text, 'NO DOGS\nALLOWED');
    assert.deepEqual(details.lines[0], { text: 'NO DOGS', box: { x: 0.6, y: 0.1, w: 0.2, h: 0.1 } });
    assert.deepEqual(details.dense, [{ text: 'A brown dog', c: 0.75, box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }]);
    assert.deepEqual(details.objects, [{ name: 'dog', c: 0.9, box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }]);
    assert.equal(details.people.length, 1);
    assert.deepEqual(details.crop, { x: 0.05, y: 0, w: 0.665, h: 1 });
    assert.equal(details.width, 1000);
    const r = requests.at(-1);
    const url = new URL(r.url, 'http://x');
    assert.equal(url.pathname, '/computervision/imageanalysis:analyze');
    assert.equal(url.searchParams.get('api-version'), '2023-10-01');
    assert.equal(url.searchParams.get('features'), 'caption,denseCaptions,read,objects,people,smartCrops');
    assert.equal(url.searchParams.get('gender-neutral-caption'), 'true');
    assert.equal(url.searchParams.get('smartcrops-aspect-ratios'), '1.33');
    assert.equal(r.key, 'k1');
    assert.equal(r.type, 'application/octet-stream');
    assert.equal(r.size, JPEG.length);
  });

  test('a feature the region does not offer is left out, and the rest carry on', async () => {
    reply = [
      [400, { error: { code: 'InvalidRequest', message: 'The feature DenseCaptions is not supported in this region.' } }],
      [200, AZURE_REPLY],
    ];
    const saved = [];
    const c = captioner(saved);
    c.queue('n1', 7);
    await c.idle();
    c.stop();
    assert.equal(c.status.state, 'on');
    assert.deepEqual(c.status.unsupported, ['denseCaptions']);
    assert.equal(new URL(requests.at(-1).url, 'http://x').searchParams.get('features'), 'caption,read,objects,people,smartCrops');
    assert.equal(saved.length, 1);
  });

  test('a wrong key stops photo analysis and says why', async () => {
    reply = [401, { error: { code: '401', message: 'Access denied due to invalid subscription key.' } }];
    const saved = [];
    const c = captioner(saved);
    c.queue('n1', 7);
    await c.idle();
    c.stop();
    assert.equal(saved.length, 0);
    assert.equal(c.status.state, 'error');
    assert.match(c.status.message, /VISION_KEY/);
  });

  test('settings need both values and an https address', () => {
    assert.equal(visionSettings({}), null);
    assert.throws(() => visionSettings({ VISION_KEY: 'x' }), /both/);
    assert.throws(() => visionSettings({ VISION_ENDPOINT: 'http://x.example', VISION_KEY: 'x' }), /https/);
    assert.deepEqual(visionSettings({ VISION_ENDPOINT: 'https://v.cognitiveservices.azure.com/', VISION_KEY: ' k ' }),
      { endpoint: 'https://v.cognitiveservices.azure.com', key: 'k' });
  });
});
