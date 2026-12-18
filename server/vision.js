// Full-sentence photo captions from Azure AI Vision (Image Analysis 4.0), like
// "a dog lying on the grass". On only when VISION_ENDPOINT and VISION_KEY are set.
//
// Each new photo is captioned right after it's saved, and older photos without a caption
// are worked through in the background. Calls are spaced out to stay inside the free
// tier's limit of 20 a minute. A caption is saved with the note, and phones fetch it
// on their next sync like any other change.

const API_VERSION = '2023-10-01';
const SPACING_MS = 3500; // about 17 a minute, under the free tier's 20
const SWEEP_MS = 10 * 60 * 1000;

function visionSettings(env = process.env) {
  const endpoint = (env.VISION_ENDPOINT || '').trim().replace(/\/+$/, '');
  const key = (env.VISION_KEY || '').trim();
  if (!endpoint && !key) return null;
  if (!endpoint || !key) throw new Error('Photo captions need both VISION_ENDPOINT and VISION_KEY.');
  if (!/^https:\/\/[^/\s]+$/.test(endpoint)) throw new Error('VISION_ENDPOINT should look like https://my-vision.cognitiveservices.azure.com');
  return { endpoint, key };
}

/**
 * db: the notes database. onCaption(note): called after a caption is saved.
 * analyze(photo): optional stand-in for the Azure call, for tests.
 */
function createCaptioner({ settings, db, onCaption = () => {}, analyze, spacingMs = SPACING_MS, sweepMs = SWEEP_MS, log = console }) {
  const status = { enabled: Boolean(settings || analyze), state: settings || analyze ? 'on' : 'off', message: null };
  if (!status.enabled) return { status, queue() {}, sweep: async () => {}, idle: async () => {}, stop() {} };

  analyze = analyze || ((photo) => callAzure(settings, photo));
  const waiting = new Map(); // note id -> photo version
  let running = null;
  let stopped = false;
  let pausedUntil = 0;

  function queue(id, photoVersion) {
    if (stopped || status.state === 'error' || !photoVersion) return;
    waiting.set(id, photoVersion);
    if (!running) running = work().finally(() => { running = null; });
  }

  async function work() {
    while (waiting.size && !stopped && status.state !== 'error') {
      const wait = Math.max(0, pausedUntil - Date.now());
      if (wait) await sleep(wait);
      const [id, version] = waiting.entries().next().value;
      waiting.delete(id);
      try {
        const photo = await db.getPhoto(id);
        if (!photo || photo.version !== version) continue; // the photo changed or went
        const caption = await analyze(photo);
        const note = await db.setCaption(id, version, caption);
        if (note) onCaption(note);
        status.message = null;
      } catch (err) {
        if (err.fatal) {
          status.state = 'error';
          status.message = err.message;
          log.error(`Photo captions stopped: ${err.message}`);
          return;
        }
        if (err.retryAfterMs) pausedUntil = Date.now() + err.retryAfterMs;
        status.message = err.message;
        log.error(`Photo caption for ${id} failed, will try again later: ${err.message}`);
      }
      if (waiting.size) await sleep(spacingMs);
    }
  }

  // Picks up photos without a caption: older ones, and any that failed before.
  async function sweep() {
    if (stopped || status.state === 'error') return;
    try {
      for (const { id, photoVersion } of await db.listUncaptioned(20)) queue(id, photoVersion);
    } catch (err) {
      log.error(`Photo captions: couldn't list photos to caption: ${err.message}`);
    }
  }
  const timer = setInterval(sweep, sweepMs);
  timer.unref();
  setTimeout(sweep, 5000).unref();

  return {
    status,
    queue,
    sweep,
    async idle() { while (running) await running; },
    stop() { stopped = true; clearInterval(timer); },
  };
}

async function callAzure({ endpoint, key }, photo) {
  const url = `${endpoint}/computervision/imageanalysis:analyze?api-version=${API_VERSION}&features=caption&gender-neutral-caption=true`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/octet-stream' },
      body: photo.data,
      signal: AbortSignal.timeout(30000),
    });
  } catch (err) {
    throw new Error(`Couldn't reach Azure AI Vision (${err.message}).`);
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok) {
    const text = body?.captionResult?.text;
    return typeof text === 'string' ? tidy(text) : '';
  }
  const detail = body?.error?.message || body?.error?.code || `error ${res.status}`;
  if (res.status === 401 || res.status === 403) throw fatal(`Azure AI Vision didn't accept the key (${detail}). Check VISION_KEY.`);
  if (res.status === 404) throw fatal(`Azure AI Vision wasn't found at that address (${detail}). Check VISION_ENDPOINT.`);
  if (res.status === 429) {
    const err = new Error(`Azure AI Vision asked to slow down (${detail}).`);
    err.retryAfterMs = (Number(res.headers.get('retry-after')) || 60) * 1000;
    throw err;
  }
  // Captions only work in some Azure regions; the service says so with a 400.
  if (res.status === 400 && /region|not supported|NotSupported/i.test(detail)) {
    throw fatal(`Azure AI Vision can't caption in this resource's region (${detail}). Create it in West Europe, North Europe or another region that supports captions.`);
  }
  if (res.status === 400) return ''; // a photo it can't read: don't keep trying it
  throw new Error(`Azure AI Vision had a problem (${detail}).`);
}

// "a dog lying on the grass" -> "A dog lying on the grass"
function tidy(text) {
  const t = text.replace(/\s+/g, ' ').trim().slice(0, 500);
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

function fatal(message) {
  const err = new Error(message);
  err.fatal = true;
  return err;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { createCaptioner, visionSettings, tidy };
