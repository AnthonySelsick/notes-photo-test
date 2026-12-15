const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createPush, firebaseSettings } = require('../push');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });

test('reads the whole key file, or the three settings with \\n in the key', () => {
  const file = JSON.stringify({ project_id: 'p1', client_email: 'a@p1.iam.gserviceaccount.com', private_key: pem });
  assert.equal(firebaseSettings({ FIREBASE_SERVICE_ACCOUNT: file }).projectId, 'p1');
  const parts = firebaseSettings({
    FIREBASE_PROJECT_ID: 'p2',
    FIREBASE_CLIENT_EMAIL: 'a@p2.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: pem.replace(/\n/g, '\\n'),
  });
  assert.equal(parts.privateKey, pem.trim());
  assert.equal(firebaseSettings({}), null);
  assert.throws(() => firebaseSettings({ FIREBASE_SERVICE_ACCOUNT: '{nope' }), /not valid JSON/);
  assert.throws(() => firebaseSettings({ FIREBASE_PROJECT_ID: 'p' }), /missing client_email, private_key/);
});

test('signs in with the key and sends one data-only push per burst of notes', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
    return new Response('{}');
  };
  const push = createPush(
    { projectId: 'proj', clientEmail: 'svc@proj.iam.gserviceaccount.com', privateKey: pem, tokenUrl: 'https://oauth2.googleapis.com/token' },
    { fetchFn, delayMs: 50 },
  );
  push.noteSaved({ id: 'n1', receivedAt: 1 });
  push.noteSaved({ id: 'n2', receivedAt: 2 });
  push.noteSaved({ id: 'n3', receivedAt: 3 });
  await new Promise((r) => setTimeout(r, 120));
  await push.flush();

  assert.equal(calls.length, 2);
  const assertion = new URLSearchParams(calls[0].init.body).get('assertion');
  const [h, c, sig] = assertion.split('.');
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(sig, 'base64url')));
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  assert.equal(claims.iss, 'svc@proj.iam.gserviceaccount.com');
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/firebase.messaging');

  assert.equal(calls[1].url, 'https://fcm.googleapis.com/v1/projects/proj/messages:send');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer tok');
  const { message } = JSON.parse(calls[1].init.body);
  assert.equal(message.topic, 'notes');
  assert.deepEqual(message.data, { type: 'sync', id: 'n3', receivedAt: '3' });
  assert.equal(message.notification, undefined);

  // The sign-in is reused for the next push.
  push.noteSaved({ id: 'n4', receivedAt: 4 });
  await push.flush();
  assert.equal(calls.length, 3);
});

test('a failed push is logged, not thrown', async () => {
  const errors = [];
  const push = createPush(
    { projectId: 'proj', clientEmail: 'x', privateKey: pem, tokenUrl: 'https://oauth2.googleapis.com/token' },
    { fetchFn: async () => new Response('denied', { status: 403 }), delayMs: 10, log: { error: (m) => errors.push(m) } },
  );
  push.noteSaved({ id: 'n1', receivedAt: 1 });
  await push.flush();
  assert.equal(errors.length, 1);
  assert.match(errors[0], /403/);
});

test('without settings push is off and does nothing', async () => {
  const push = createPush(null);
  assert.equal(push.enabled, false);
  push.noteSaved({ id: 'x', receivedAt: 1 });
  await push.flush();
});
