// Photo analysis with Azure AI Vision (Image Analysis 4.0). On only when VISION_ENDPOINT
// and VISION_KEY are set. One call per photo asks for:
//   caption        a sentence about the photo, like "A dog lying on the grass"
//   denseCaptions  short sentences about parts of the photo, each with its box
//   read           printed and handwritten text in the photo (OCR), saved so it's searchable
//   objects        things in the photo with their boxes
//   people         people with their boxes, so the website can count them
//   smartCrops     the most important part of the photo, used to frame thumbnails
//
// Azure counts each feature as one transaction, so one photo uses 6 of the free tier's
// 5,000 a month (about 830 photos), and the calls are spaced to stay under its 20 a minute.
// If the resource's region doesn't offer a feature, that feature is left out and the rest
// carry on.
//
// Each new photo is analysed right after it's saved, and older photos are worked through
// in the background. Results are saved with the note, and phones fetch them on their next
// sync like any other change.

const API_VERSION = '2023-10-01';
const FEATURES = ['caption', 'denseCaptions', 'read', 'objects', 'people', 'smartCrops'];
const PER_MINUTE = 20; // the free tier's limit
const SWEEP_MS = 10 * 60 * 1000;
const CARD_ASPECT = 1.33; // the website's photo cards are 4:3
const MIN_CONFIDENCE = { objects: 0.5, people: 0.6, dense: 0.5 };

function visionSettings(env = process.env) {
  const endpoint = (env.VISION_ENDPOINT || '').trim().replace(/\/+$/, '');
  const key = (env.VISION_KEY || '').trim();
  if (!endpoint && !key) return null;
  if (!endpoint || !key) throw new Error('Photo analysis needs both VISION_ENDPOINT and VISION_KEY.');
  if (!/^https:\/\/[^/\s]+$/.test(endpoint)) throw new Error('VISION_ENDPOINT should look like https://my-vision.cognitiveservices.azure.com');
  return { endpoint, key };
}

/**
 * db: the notes database. onResult(note): called after a photo's results are saved.
 * analyze(photo): optional stand-in for the Azure call, for tests. It returns
 *   { caption, text, details } (or just a caption string).
 * spacingMs: time between calls; by default worked out from how many features each call uses.
 */
function createCaptioner({ settings, db, onResult = () => {}, analyze, spacingMs, sweepMs = SWEEP_MS, log = console }) {
  const enabled = Boolean(settings || analyze);
  const status = { enabled, state: enabled ? 'on' : 'off', message: null, features: enabled ? [...FEATURES] : [], unsupported: [] };
  if (!enabled) return { status, queue() {}, sweep: async () => {}, idle: async () => {}, stop() {} };

  const azure = settings ? createAzureAnalyzer(settings, { status, log }) : null;
  analyze = analyze || azure;
  const spacing = () => spacingMs ?? Math.ceil((60000 / PER_MINUTE) * Math.max(1, status.features.length)) + 500;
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
        const result = normalise(await analyze(photo));
        const note = await db.setVision(id, version, result);
        if (note) onResult(note);
        status.message = null;
      } catch (err) {
        if (err.fatal) {
          status.state = 'error';
          status.message = err.message;
          log.error(`Photo analysis stopped: ${err.message}`);
          return;
        }
        if (err.retryAfterMs) pausedUntil = Date.now() + err.retryAfterMs;
        status.message = err.message;
        log.error(`Photo analysis for ${id} failed, will try again later: ${err.message}`);
      }
      if (waiting.size) await sleep(spacing());
    }
  }

  // Picks up photos not analysed yet: older ones, and any that failed before.
  async function sweep() {
    if (stopped || status.state === 'error') return;
    try {
      for (const { id, photoVersion } of await db.listUnanalysed(20)) queue(id, photoVersion);
    } catch (err) {
      log.error(`Photo analysis: couldn't list photos to analyse: ${err.message}`);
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

function normalise(result) {
  if (typeof result === 'string' || result == null) result = { caption: result || '' };
  return {
    caption: typeof result.caption === 'string' ? tidy(result.caption) : '',
    text: typeof result.text === 'string' ? result.text.trim().slice(0, 4000) : '',
    details: result.details && typeof result.details === 'object' ? result.details : {},
  };
}

function createAzureAnalyzer({ endpoint, key }, { status, log = console }) {
  return async function analyze(photo) {
    for (;;) {
      const features = status.features;
      if (!features.length) throw fatal('None of the photo features are available in this Azure region.');
      const params = new URLSearchParams({ 'api-version': API_VERSION, features: features.join(',') });
      if (features.includes('caption') || features.includes('denseCaptions')) params.set('gender-neutral-caption', 'true');
      if (features.includes('smartCrops')) params.set('smartcrops-aspect-ratios', String(CARD_ASPECT));
      let res;
      try {
        res = await fetch(`${endpoint}/computervision/imageanalysis:analyze?${params}`, {
          method: 'POST',
          headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/octet-stream' },
          body: photo.data,
          signal: AbortSignal.timeout(30000),
        });
      } catch (err) {
        throw new Error(`Couldn't reach Azure AI Vision (${err.message}).`);
      }
      const body = await res.json().catch(() => ({}));
      if (res.ok) return parseAnalysis(body);

      const detail = body?.error?.message || body?.error?.code || `error ${res.status}`;
      if (res.status === 401 || res.status === 403) throw fatal(`Azure AI Vision didn't accept the key (${detail}). Check VISION_KEY.`);
      if (res.status === 404) throw fatal(`Azure AI Vision wasn't found at that address (${detail}). Check VISION_ENDPOINT.`);
      if (res.status === 429) {
        const err = new Error(`Azure AI Vision asked to slow down (${detail}).`);
        err.retryAfterMs = (Number(res.headers.get('retry-after')) || 60) * 1000;
        throw err;
      }
      // Some features only work in some regions; the service says so with a 400.
      // Leave out the feature it names and ask again without it.
      if (res.status === 400 && /region|not supported|NotSupported|not available/i.test(detail)) {
        const named = features.filter((f) => new RegExp(`\\b${f}\\b`, 'i').test(detail.replace(/[\s_-]/g, ' ').replace(/dense captions?/i, 'denseCaptions').replace(/smart crops?/i, 'smartCrops')));
        if (!named.length) {
          throw fatal(`Azure AI Vision can't analyse photos in this resource's region (${detail}). Create it in West Europe, North Europe or another region that supports captions.`);
        }
        status.features = features.filter((f) => !named.includes(f));
        status.unsupported.push(...named);
        log.error(`Azure AI Vision: ${named.join(', ')} isn't available in this region, so it's left out (${detail}).`);
        continue;
      }
      if (res.status === 400) return { caption: '', text: '', details: {} }; // a photo it can't read: don't keep trying it
      throw new Error(`Azure AI Vision had a problem (${detail}).`);
    }
  };
}

// Turns Azure's answer into what the website shows. Boxes become fractions of the photo's
// width and height, so they can be drawn over the photo at any size.
function parseAnalysis(body) {
  const width = Number(body?.metadata?.width) || 0;
  const height = Number(body?.metadata?.height) || 0;
  const box = (b) => {
    if (!b || !width || !height) return null;
    const r = (v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;
    return { x: r(b.x / width), y: r(b.y / height), w: r(b.w / width), h: r(b.h / height) };
  };
  const polygonBox = (points) => {
    if (!Array.isArray(points) || !points.length) return null;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return box({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
  };
  const conf = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const caption = body?.captionResult?.text || '';

  const lines = [];
  for (const block of body?.readResult?.blocks || []) {
    for (const line of block?.lines || []) {
      const text = String(line?.text || '').trim();
      if (text) lines.push({ text, box: polygonBox(line.boundingPolygon) });
    }
  }

  const covers = (b) => b && b.w > 0.95 && b.h > 0.95; // a whole-photo caption repeats the main one
  const dense = (body?.denseCaptionsResult?.values || [])
    .map((v) => ({ text: tidy(String(v?.text || '')), c: conf(v?.confidence), box: box(v?.boundingBox) }))
    .filter((v) => v.text && v.c >= MIN_CONFIDENCE.dense && !covers(v.box))
    .slice(0, 10);

  const objects = (body?.objectsResult?.values || [])
    .map((v) => ({ name: String(v?.tags?.[0]?.name || '').trim(), c: conf(v?.tags?.[0]?.confidence), box: box(v?.boundingBox) }))
    .filter((v) => v.name && v.c >= MIN_CONFIDENCE.objects && v.box)
    .slice(0, 30);

  const people = (body?.peopleResult?.values || [])
    .map((v) => ({ c: conf(v?.confidence), box: box(v?.boundingBox) }))
    .filter((v) => v.c >= MIN_CONFIDENCE.people && v.box)
    .slice(0, 50);

  const crop = box(body?.smartCropsResult?.values?.[0]?.boundingBox);

  const details = { width, height, dense, objects, people, lines: lines.slice(0, 60) };
  if (crop) details.crop = crop;
  return { caption, text: lines.map((l) => l.text).join('\n'), details };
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

module.exports = { createCaptioner, visionSettings, parseAnalysis, tidy, FEATURES };
