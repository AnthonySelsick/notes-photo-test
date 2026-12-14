const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../app');

let server, base, dataDir;
// A 1x1 JPEG, enough to stand in for a phone photo.
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64'
);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-test-'));
  const app = createApp({ dataDir });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function form(fields, photo) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  if (photo) fd.append('photo', new Blob([photo], { type: 'image/jpeg' }), 'p.jpg');
  return fd;
}

test('saves a note with a photo and serves the photo', async () => {
  const res = await fetch(`${base}/api/notes`, {
    method: 'POST',
    body: form({ id: '11111111-aaaa-bbbb-cccc-000000000001', text: 'Broken gate at depot', createdAt: 1000 }, JPEG),
  });
  assert.equal(res.status, 201);
  const note = await res.json();
  assert.match(note.photoUrl, /^\/photos\/.+\.jpg$/);
  const photo = await fetch(base + note.photoUrl);
  assert.equal(photo.status, 200);
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), JPEG);
});

test('saves a note without a photo, and resending updates it', async () => {
  const id = '11111111-aaaa-bbbb-cccc-000000000002';
  let res = await fetch(`${base}/api/notes`, { method: 'POST', body: form({ id, text: 'Milk 50% off', createdAt: 2000 }) });
  assert.equal(res.status, 201);
  res = await fetch(`${base}/api/notes`, { method: 'POST', body: form({ id, text: 'Milk 50% off at Spar', createdAt: 2000 }) });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).text, 'Milk 50% off at Spar');
});

test('lists newest first and searches text', async () => {
  const all = await (await fetch(`${base}/api/notes`)).json();
  assert.deepEqual(all.map((n) => n.createdAt), [2000, 1000]);
  const hits = await (await fetch(`${base}/api/notes?q=GATE`)).json();
  assert.equal(hits.length, 1);
  assert.equal(hits[0].text, 'Broken gate at depot');
  // % is a wildcard in SQL; the search must treat it as a plain character.
  const pct = await (await fetch(`${base}/api/notes?q=${encodeURIComponent('%')}`)).json();
  assert.equal(pct.length, 1);
  assert.equal((await (await fetch(`${base}/api/notes?q=nothing-here`)).json()).length, 0);
});

test('rejects bad input', async () => {
  let res = await fetch(`${base}/api/notes`, { method: 'POST', body: form({ id: 'x', text: 'a', createdAt: 1 }) });
  assert.equal(res.status, 400);
  res = await fetch(`${base}/api/notes`, { method: 'POST', body: form({ id: '11111111-aaaa-bbbb-cccc-000000000009', text: 'a' }) });
  assert.equal(res.status, 400);
  res = await fetch(`${base}/api/notes/../../etc`);
  assert.notEqual(res.status, 200);
  res = await fetch(`${base}/photos/../notes.db`);
  assert.notEqual(res.status, 200);
});

test('serves the website', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Notes and photos/);
});
