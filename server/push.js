// Push messages through Firebase Cloud Messaging, so phones get new notes even
// with the app closed. Off unless the Firebase settings are there.
//
// Settings (in Azure, under Environment variables), either:
//   FIREBASE_SERVICE_ACCOUNT  the whole service account key file (JSON), or
//   FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY from that file.
//
// The message carries no note text: it only tells the phone to sync, and the phone
// then fetches the note from this server with its access key.
const crypto = require('node:crypto');

const TOPIC = 'notes';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

function firebaseSettings(env = process.env) {
  let account = null;
  if (env.FIREBASE_SERVICE_ACCOUNT && env.FIREBASE_SERVICE_ACCOUNT.trim()) {
    try {
      account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON. Paste the whole key file, from { to }.');
    }
  } else if (env.FIREBASE_PROJECT_ID || env.FIREBASE_CLIENT_EMAIL || env.FIREBASE_PRIVATE_KEY) {
    account = {
      project_id: env.FIREBASE_PROJECT_ID,
      client_email: env.FIREBASE_CLIENT_EMAIL,
      private_key: env.FIREBASE_PRIVATE_KEY,
    };
  }
  if (!account) return null;
  const projectId = (account.project_id || '').trim();
  const clientEmail = (account.client_email || '').trim();
  // Copied from the key file, the key's line breaks are often the two characters \n.
  const privateKey = (account.private_key || '').replace(/\\n/g, '\n').trim();
  const missing = [
    !projectId && 'project_id',
    !clientEmail && 'client_email',
    !privateKey.includes('PRIVATE KEY') && 'private_key',
  ].filter(Boolean);
  if (missing.length) throw new Error(`The Firebase settings are missing ${missing.join(', ')}.`);
  return { projectId, clientEmail, privateKey, tokenUrl: account.token_uri || TOKEN_URL };
}

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

/**
 * settings: from firebaseSettings(), or null to turn push off.
 * fetchFn, fcmBase: replaceable for tests.
 * delayMs: notes sent in a burst share one push.
 */
function createPush(settings, { fetchFn = fetch, fcmBase = 'https://fcm.googleapis.com', delayMs = 1500, log = console } = {}) {
  if (!settings) return { enabled: false, noteSaved() {}, async flush() {}, close() {} };

  let token = null;
  let tokenExpires = 0;
  let timer = null;
  let pending = null;
  let sending = Promise.resolve();

  async function accessToken() {
    const now = Math.floor(Date.now() / 1000);
    if (token && now < tokenExpires - 60) return token;
    const header = b64url({ alg: 'RS256', typ: 'JWT' });
    const claims = b64url({ iss: settings.clientEmail, scope: SCOPE, aud: settings.tokenUrl, iat: now, exp: now + 3600 });
    const signature = crypto.createSign('RSA-SHA256').update(`${header}.${claims}`).sign(settings.privateKey).toString('base64url');
    const res = await fetchFn(settings.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claims}.${signature}`,
      }).toString(),
    });
    if (!res.ok) throw new Error(`Google sign-in for push failed (${res.status}). Check the Firebase settings.`);
    const body = await res.json();
    token = body.access_token;
    tokenExpires = now + (Number(body.expires_in) || 3600);
    return token;
  }

  async function send(note) {
    const res = await fetchFn(`${fcmBase}/v1/projects/${encodeURIComponent(settings.projectId)}/messages:send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await accessToken()}` },
      body: JSON.stringify({
        message: {
          topic: TOPIC,
          data: { type: 'sync', id: note.id, receivedAt: String(note.receivedAt) },
          android: { priority: 'HIGH', ttl: '3600s' },
        },
      }),
    });
    if (res.status === 401) token = null;
    if (!res.ok) throw new Error(`Push failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }

  function fire() {
    timer = null;
    const note = pending;
    pending = null;
    if (!note) return;
    sending = sending.then(() => send(note)).catch((err) => log.error(err.message));
  }

  return {
    enabled: true,
    noteSaved(note) {
      pending = note;
      if (!timer) timer = setTimeout(fire, delayMs);
    },
    // For tests and shutdown: send what's waiting now.
    async flush() {
      if (timer) { clearTimeout(timer); fire(); }
      await sending;
    },
    close() { if (timer) clearTimeout(timer); timer = null; pending = null; },
  };
}

module.exports = { createPush, firebaseSettings, TOPIC };
