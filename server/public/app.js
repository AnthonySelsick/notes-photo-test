// Notes & Photos website. Plain JavaScript, no build step.
// Pages: #/ (home), #/notes, #/photos, #/new, #/maintenance (audit log), #/about, #/signin. Note text is only ever put
// on the page as text, never as HTML.
'use strict';

// ---------------------------------------------------------------- small helpers
const $ = (sel, root = document) => root.querySelector(sel);

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c);
  return el;
}

const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  notes: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  image: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  menu: 'M4 6h16M4 12h16M4 18h16',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z',
  bolt: 'M13 2 3 14h9l-1 8 10-12h-9z',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  lock: 'M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM8 11V7a4 4 0 0 1 8 0v4',
  phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  x: 'M18 6 6 18M6 6l12 12',
  left: 'M15 18l-6-6 6-6',
  right: 'M9 18l6-6-6-6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  cards: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
  list: 'M4 6h16M4 12h16M4 18h16',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3',
  plus: 'M12 5v14M5 12h14',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  download: 'M12 4v12M7 11l5 5 5-5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  refresh: 'M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z',
  check: 'M5 12.5l4.5 4.5L19 7',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  pin: 'M12 21s-6.5-6.1-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.9 12 21 12 21zM12 12.3a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  tag: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM7.5 7.5h.01',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  video: 'M4 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM16 10l5-3v10l-5-3',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  printer: 'M7 9V4h10v5M7 18H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  text: 'M4 7V5h16v2M12 5v14M9 19h6',
  box: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};
function icon(name, size) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  if (size) { svg.style.width = size + 'px'; svg.style.height = size + 'px'; }
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

const fmtDateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const fmtDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const fmtMonth = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const fmtRel = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const DAY = 86400000;
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

function ago(t) {
  const s = Math.round((t - Date.now()) / 1000);
  if (Math.abs(s) < 45) return 'just now';
  const m = Math.round(s / 60);
  if (Math.abs(m) < 60) return fmtRel.format(m, 'minute');
  const hr = Math.round(m / 60);
  if (Math.abs(hr) < 24) return fmtRel.format(hr, 'hour');
  const d = Math.round(hr / 24);
  if (Math.abs(d) < 7) return fmtRel.format(d, 'day');
  return fmtDateTime.format(new Date(t));
}

function dayGroup(t) {
  const today = startOfDay(Date.now());
  const day = startOfDay(t);
  if (day === today) return 'Today';
  if (day === today - DAY) return 'Yesterday';
  if (day > today - 7 * DAY) return fmtDay.format(new Date(t));
  return fmtMonth.format(new Date(t));
}

// Puts the search words in <mark>, as text only.
function highlighted(text, query) {
  const frag = document.createDocumentFragment();
  const q = query.trim().toLowerCase();
  if (!q) { frag.append(text); return frag; }
  const lower = text.toLowerCase();
  let i = 0;
  for (;;) {
    const hit = lower.indexOf(q, i);
    if (hit === -1) break;
    frag.append(text.slice(i, hit), h('mark', { text: text.slice(hit, hit + q.length) }));
    i = hit + q.length;
  }
  frag.append(text.slice(i));
  return frag;
}

// What the phone recognised in the photo, like "Dog, Grass, Pet", as small tags.
function photoLabels(n, max) {
  const words = (n.description || '').split(',').map((w) => w.trim()).filter(Boolean);
  if (!words.length) return null;
  const shown = max ? words.slice(0, max) : words;
  return h('span', { class: 'labels', title: 'Recognised in the photo' },
    shown.map((w) => h('span', { class: 'label' }, highlighted(w, state.query))),
    words.length > shown.length && h('span', { class: 'label more', text: '+' + (words.length - shown.length) }));
}

function hasPlace(n) { return Number.isFinite(n.latitude) && Number.isFinite(n.longitude); }
function placeText(n) { return `${n.latitude.toFixed(5)}, ${n.longitude.toFixed(5)}`; }
function mapUrl(n) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${n.latitude},${n.longitude}`);
}

const initial = (n) => (n.text.trim()[0] || '•').toUpperCase();
const tone = (id) => 'v' + ([...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 4);
const title = (n) => n.text.trim() || n.caption || n.description || 'Photo';
// The words to show for a note: its own text, or else what's in its photo.
const shownText = (n, empty) => n.text || n.caption || empty;
// A sentence about the photo from Azure AI Vision, under the note's own words.
function captionLine(n, cls) {
  return n.text && n.caption ? h('p', { class: 'caption ' + (cls || '') }, highlighted(n.caption, state.query)) : null;
}

// What Azure AI Vision found in the photo (null until it has looked).
const vis = (n) => n.vision || null;
const peopleCount = (n) => vis(n)?.people?.length || 0;
// Things in the photo with how many of each: "dog ×2, car".
function objectCounts(n) {
  const counts = new Map();
  for (const o of vis(n)?.objects || []) counts.set(o.name, (counts.get(o.name) || 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name));
}
// Frames a thumbnail on the most important part of the photo.
function cropStyle(n) {
  const c = vis(n)?.crop;
  if (!c) return null;
  const pct = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 10 + '%';
  return `object-position: ${pct(c.x + c.w / 2)} ${pct(c.y + c.h / 2)}`;
}
// When a search matched text in the photo, shows the words around the match.
function photoTextLine(n) {
  const q = state.query.trim().toLowerCase();
  const text = (n.photoText || '').replace(/\s+/g, ' ');
  if (!q || !text) return null;
  const at = text.toLowerCase().indexOf(q);
  if (at === -1) return null;
  const start = Math.max(0, at - 30);
  const end = Math.min(text.length, at + q.length + 40);
  const part = (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  return h('p', { class: 'photo-text-hit' }, icon('text', 14), h('span', {}, highlighted(part, state.query)));
}
function visionBadges(n) {
  const people = peopleCount(n);
  return [
    people > 0 && h('span', { class: 'meta-vision', title: `${people} ${people === 1 ? 'person' : 'people'} in the photo` }, icon('user', 14), String(people)),
    n.photoText && h('span', { class: 'meta-vision', title: 'Has text in the photo' }, icon('text', 14)),
  ];
}

// ---------------------------------------------------------------- follow-ups
const fmtDue = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const isFollowUp = (n) => n.dueAt != null && !n.done;
const isOverdue = (n) => isFollowUp(n) && n.dueAt < Date.now();
function dueBadge(n) {
  if (n.dueAt == null) return null;
  if (n.done) return h('span', { class: 'due due-done', title: 'Follow-up done' }, icon('check', 13), 'Done');
  return h('span', { class: 'due' + (isOverdue(n) ? ' due-late' : ''), title: isOverdue(n) ? 'Follow-up overdue' : 'Follow-up due' },
    icon('flag', 13), (isOverdue(n) ? 'Overdue · ' : 'Due ') + fmtDue.format(new Date(n.dueAt)));
}
// <input type="datetime-local"> works in local time, as "2026-12-24T09:00".
function toLocalInput(ms) {
  if (ms == null) return '';
  const d = new Date(ms);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v) => (v ? new Date(v).getTime() : null);

// ---------------------------------------------------------------- photos and videos on a note
const mediaCount = (n) => (n.media || []).length;
// Everything to show in the viewer: the note's own photo first, then the rest.
function mediaItems(n) {
  const items = [];
  if (n.photoUrl) items.push({ id: null, kind: 'photo', url: n.photoUrl, main: true });
  for (const m of n.media || []) items.push(m);
  return items;
}
function mediaBadge(n) {
  const extra = mediaCount(n);
  const videos = (n.media || []).filter((m) => m.kind === 'video').length;
  return [
    extra - videos > 0 && h('span', { class: 'meta-vision', title: `${extra - videos} more ${extra - videos === 1 ? 'photo' : 'photos'}` }, icon('image', 14), '+' + (extra - videos)),
    videos > 0 && h('span', { class: 'meta-vision', title: `${videos} ${videos === 1 ? 'video' : 'videos'}` }, icon('video', 14), String(videos)),
  ];
}
const VIDEO_MAX_BYTES = 250 * 1024 * 1024;
function sizeText(bytes) {
  if (!Number.isFinite(bytes)) return '';
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
// Sends one more photo or video for a note. Photos are made smaller first, like the first one.
async function uploadMedia(noteId, file, onProgress) {
  const isVideo = file.type.startsWith('video/');
  let body = file;
  if (!isVideo) body = await preparePhoto(file);
  else if (file.size > VIDEO_MAX_BYTES) throw new Error(`${file.name || 'That video'} is too big. The limit is 250 MB, about a minute or two of phone video.`);
  const fd = new FormData();
  fd.append('mediaId', newId());
  fd.append('createdAt', String(Date.now()));
  fd.append('file', body, file.name || (isVideo ? 'video.mp4' : 'photo.jpg'));
  // XMLHttpRequest, not fetch, so a long video upload can show how far it's got.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/notes/${encodeURIComponent(noteId)}/media`);
    xhr.setRequestHeader('X-Client', 'website');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let answer = {};
      try { answer = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(answer);
      else reject(new Error(xhr.status === 413 ? 'That file is too big.' : answer.error || `The server answered with error ${xhr.status}.`));
    };
    xhr.onerror = () => reject(new Error('Could not reach the server.'));
    xhr.send(fd);
  });
}
// The note as it now stands on the server, put back into the list.
async function refreshNote(id) {
  const res = await fetch('/api/notes/' + encodeURIComponent(id)).catch(() => null);
  if (!res || !res.ok) return null;
  const fresh = await res.json();
  state.notes = state.notes.map((x) => (x.id === id ? fresh : x));
  viewing.list = viewing.list.map((x) => (x.id === id ? fresh : x));
  return fresh;
}

// Typing by talking, where the browser can (Chrome and Edge).
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
function micButton(textarea, onText) {
  if (!Speech) return null;
  let rec = null;
  const btn = h('button', { class: 'btn btn-ghost btn-sm mic', type: 'button', 'aria-pressed': 'false', title: 'Speak your note' }, icon('mic', 16), h('span', { text: 'Speak' }));
  const stop = () => { rec?.stop(); };
  btn.addEventListener('click', () => {
    if (rec) { stop(); return; }
    rec = new Speech();
    rec.lang = navigator.language || 'en-ZA';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = [...e.results].slice(e.resultIndex).filter((r) => r.isFinal).map((r) => r[0].transcript.trim()).join(' ');
      if (!said) return;
      const before = textarea.value;
      textarea.value = before + (before && !/\s$/.test(before) ? ' ' : '') + said;
      onText(textarea.value);
    };
    rec.onend = () => { rec = null; btn.setAttribute('aria-pressed', 'false'); btn.lastChild.textContent = 'Speak'; btn.classList.remove('listening'); };
    rec.onerror = (e) => { if (e.error === 'not-allowed') toast('The browser wasn\'t allowed to use the microphone.'); };
    rec.start();
    btn.setAttribute('aria-pressed', 'true');
    btn.lastChild.textContent = 'Listening… tap to stop';
    btn.classList.add('listening');
  });
  return btn;
}

// ---------------------------------------------------------------- categories
// The ones to start with; any others made in the app or here join them.
const STARTING_CATEGORIES = ['Midrand building', 'Home', 'Doornfontein buildings'];
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
function allCategories() {
  const names = [];
  for (const name of [...STARTING_CATEGORIES, ...state.categories.map((c) => c.name), ...state.notes.map((n) => n.category)]) {
    if (name && !names.some((x) => sameName(x, name))) names.push(name);
  }
  return names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}
const cleanCategory = (v) => (v || '').replace(/\s+/g, ' ').trim().slice(0, 60);

// A list to pick a category from, with "New category…" to type a new one.
// onchange(name) gets '' for no category.
function categoryPicker(current, onchange, { id, label = 'Category' } = {}) {
  const names = allCategories();
  if (current && !names.some((x) => sameName(x, current))) names.push(current);
  const select = h('select', { id, 'aria-label': label },
    h('option', { value: '', text: 'No category' }),
    names.map((name) => h('option', { value: name, text: name })),
    h('option', { value: '__new__', text: 'New category…' }));
  select.value = names.find((x) => current && sameName(x, current)) || '';
  const custom = h('input', { type: 'text', maxlength: '60', placeholder: 'Name of the new category', 'aria-label': 'New category name', hidden: true });
  select.addEventListener('change', () => {
    const isNew = select.value === '__new__';
    custom.hidden = !isNew;
    if (isNew) { custom.value = ''; custom.focus(); } else onchange(select.value);
  });
  custom.addEventListener('input', () => onchange(cleanCategory(custom.value)));
  custom.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); custom.blur(); } });
  return h('span', { class: 'category-picker' }, icon('folder', 16), select, custom);
}

function categoryChip(n) {
  return n.category ? h('span', { class: 'cat-chip', title: 'Category' }, icon('folder', 13), highlighted(n.category, state.query)) : null;
}

function toast(message, action) {
  const el = h('div', { class: 'toast', role: 'status' },
    h('span', { class: 't-icon' }, icon('sparkle', 16)),
    h('span', { text: message }),
    action && h('button', { type: 'button', text: action.label, onclick: () => { action.run(); el.remove(); } }));
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 6000);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { toast('Copy didn\'t work in this browser.'); }
}

// ---------------------------------------------------------------- state and data
const state = {
  notes: [],          // everything the current search returned, newest first
  loaded: false,
  authed: null,       // null until the first answer from the server
  query: '',
  type: 'all',        // all | photos | text
  category: 'all',    // all | '' (no category) | a category's name
  categories: [],     // from the server: [{ name, notes }]
  range: 'all',       // all | today | week | month
  sort: 'newest',
  layout: localStorage.getItem('layout') || 'cards',
  health: null,
  live: false,
  fresh: new Set(),   // notes that arrived live, shown with a "New" badge
  returnTo: '#/notes',
};

let lastRequest = 0;
async function loadCategories() {
  try {
    const res = await fetch('/api/categories');
    if (res.ok) state.categories = await res.json();
  } catch { /* the list still has the starting ones and those on screen */ }
}

async function loadNotes() {
  const mine = ++lastRequest;
  let res;
  try {
    res = await fetch('/api/notes?q=' + encodeURIComponent(state.query));
  } catch {
    if (mine === lastRequest) failed();
    return;
  }
  if (mine !== lastRequest) return;
  if (res.status === 401) {
    state.authed = false;
    stopLive();
    updateChrome();
    if (needsAuth(route().name)) { state.returnTo = location.hash; go('#/signin'); }
    else render();
    return;
  }
  if (!res.ok) { failed(); return; }
  state.notes = await res.json();
  state.loaded = true;
  loadCategories();
  state.loadError = false;
  const firstTime = state.authed !== true;
  state.authed = true;
  updateChrome();
  if (firstTime) startLive();
  render();
}

function failed() {
  if (!state.loaded) {
    state.loadError = true;
    render();
  }
}

async function loadHealth() {
  try {
    const res = await fetch('/api/health');
    state.health = await res.json();
  } catch {
    state.health = null;
  }
}

function inCategory(n, category = state.category) {
  if (category === 'all') return true;
  if (category === '') return !n.category;
  return Boolean(n.category) && sameName(n.category, category);
}

function inRange(n) {
  if (state.range === 'all') return true;
  const today = startOfDay(Date.now());
  const from = state.range === 'today' ? today : state.range === 'week' ? today - 6 * DAY : today - 29 * DAY;
  return n.createdAt >= from;
}
function visibleNotes({ type = state.type } = {}) {
  const kinds = {
    all: () => true,
    photos: (n) => n.photoUrl || mediaCount(n) > 0,
    text: (n) => !n.photoUrl && mediaCount(n) === 0,
    followups: isFollowUp,
  };
  let list = state.notes.filter((n) => (kinds[type] || kinds.all)(n) && inRange(n) && inCategory(n));
  // Follow-ups are listed by when they're due, soonest first.
  list = list.slice().sort((a, b) => (type === 'followups' ? a.dueAt - b.dueAt
    : state.sort === 'newest' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt));
  return list;
}

// ---------------------------------------------------------------- live updates
let events = null;
let missed = false;
function startLive() {
  if (events || !window.EventSource) return;
  events = new EventSource('/api/events');
  events.addEventListener('open', () => { state.live = true; updateChrome(); });
  events.addEventListener('error', () => { state.live = false; updateChrome(); });
  events.addEventListener('note', (e) => {
    let id = null;
    try { id = JSON.parse(e.data).id; } catch { /* still reload */ }
    const known = state.notes.some((n) => n.id === id);
    if (id) state.fresh.add(id);
    if (route().name === 'maintenance') auditReloadSoon();
    if (document.hidden || $('#viewer').open) { missed = true; return; }
    refreshSoon();
    if (id && ownSaves.has(id)) return;
    if (id) toast(known ? 'A note was just updated.' : 'A new note just arrived.', { label: 'View', run: () => openNoteById(id) });
  });
}
function stopLive() {
  if (events) events.close();
  events = null;
  state.live = false;
}
let refreshTimer;
function refreshSoon() { clearTimeout(refreshTimer); refreshTimer = setTimeout(loadNotes, 250); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && missed) { missed = false; loadNotes(); } });
// A slow check as well, in case live updates can't get through.
setInterval(() => { if (!document.hidden && state.authed && !state.live) loadNotes(); }, 30000);

// ---------------------------------------------------------------- routing
function route() {
  const [path, qs] = location.hash.replace(/^#/, '').split('?');
  const name = (path || '/').replace(/^\//, '') || 'home';
  return { name, params: new URLSearchParams(qs || '') };
}
const needsAuth = (name) => ['notes', 'photos', 'new', 'maintenance'].includes(name);
function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

window.addEventListener('hashchange', () => {
  closeDrawer();
  const r = route();
  if (r.name === 'notes') state.type = r.params.get('type') || 'all';
  render({ force: true });
  $('#view').focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
});

function updateChrome() {
  const r = route();
  for (const a of document.querySelectorAll('[data-route]')) {
    let active = a.dataset.route === r.name;
    if (a.closest('.drawer') && r.name === 'notes') {
      // In the menu, "All notes" and "Notes with photos" follow the filter.
      active = a.dataset.route === (state.type === 'photos' ? 'notes-photos' : 'notes');
    }
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  $('#live').hidden = !state.live;
  $('#new-btn').hidden = state.authed === false || r.name === 'new';
  const btn = $('#account-btn');
  if (state.authed && state.health?.accessKeyRequired) {
    btn.replaceChildren(icon('logout', 16), 'Sign out');
    btn.hidden = false;
  } else if (state.authed) {
    btn.hidden = true;
  } else {
    btn.replaceChildren('Sign in');
    btn.hidden = false;
  }
  const dark = document.documentElement.dataset.theme === 'dark';
  $('#theme-btn').replaceChildren(icon(dark ? 'sun' : 'moon'));
}

// The New note and audit log pages keep their own content up to date, so they
// aren't redrawn (and a half-written note isn't lost) when notes reload.
const SELF_DRAWN = new Set(['new', 'maintenance']);
let drawn = null;

function render({ force = false } = {}) {
  updateChrome();
  const r = route();
  const view = $('#view');
  if (needsAuth(r.name) && state.authed === false) {
    drawn = 'signin';
    state.returnTo = location.hash || '#/notes';
    view.replaceChildren(signinPage());
    document.title = 'Sign in · Notes and photos';
    setTimeout(() => $('#key')?.focus(), 50);
    return;
  }
  if (!force && SELF_DRAWN.has(r.name) && drawn === r.name) return;
  drawn = r.name;
  const pages = { home: homePage, notes: notesPage, photos: photosPage, new: newNotePage, maintenance: auditPage, about: aboutPage, signin: signinPage };
  const page = pages[r.name] || homePage;
  view.replaceChildren(page());
  document.title = ({ notes: 'Notes', photos: 'Photos', new: 'New note', maintenance: 'Audit log', about: 'About', signin: 'Sign in' }[r.name] || 'Home') + ' · Notes and photos';
  if (r.name === 'signin') setTimeout(() => $('#key')?.focus(), 50);
}

// ---------------------------------------------------------------- home
function homePage() {
  const all = state.notes;
  const photos = all.filter((n) => n.photoUrl).length;
  const today = all.filter((n) => n.createdAt >= startOfDay(Date.now())).length;
  const last = all.reduce((m, n) => Math.max(m, n.receivedAt || 0), 0);
  const showStats = state.authed && state.loaded && !state.query;

  const hero = h('section', { class: 'hero' },
    h('div', { class: 'container hero-grid' },
      h('div', {},
        h('span', { class: 'pill' }, icon('bolt', 16), 'Synced the moment you save'),
        h('h1', {}, 'Your notes and photos, ', h('em', { text: 'everywhere' }), '.'),
        h('p', { class: 'lead', text: 'Capture a note or snap a photo on your phone. It lands here instantly, ready to browse and search from any browser.' }),
        h('div', { class: 'hero-actions' },
          state.authed
            ? h('a', { class: 'btn btn-light', href: '#/notes' }, 'Open my notes', icon('arrow', 18))
            : h('a', { class: 'btn btn-light', href: '#/signin' }, icon('lock', 18), 'Sign in'),
          state.authed
            ? h('a', { class: 'btn btn-glass', href: '#/new' }, icon('plus', 18), 'New note')
            : h('a', { class: 'btn btn-glass', href: '#/photos' }, icon('grid', 18), 'Photo gallery'))),
      phoneMock()));

  const stats = showStats && h('div', { class: 'container' },
    h('div', { class: 'stats' },
      stat('notes', all.length, all.length === 1 ? 'note' : 'notes'),
      stat('image', photos, photos === 1 ? 'photo' : 'photos'),
      stat('clock', today, 'added today'),
      stat('bolt', last ? ago(last) : 'Not yet', 'last update')));

  const recent = state.authed && all.length > 0 && h('section', { class: 'section container' },
    h('div', { class: 'page-head' },
      h('div', {}, h('span', { class: 'eyebrow', text: 'Recent' }), h('h1', { text: 'Latest from your phone' })),
      h('a', { class: 'btn btn-ghost btn-sm', href: '#/notes' }, 'See all notes', icon('arrow', 16))),
    h('div', { class: 'recent-row' }, visibleNotes({ type: 'all' }).slice(0, 4).map((n, i, list) => noteCard(n, list))));

  const features = h('section', { class: 'section container' },
    h('div', { class: 'section-head' },
      h('span', { class: 'eyebrow', text: 'What you get' }),
      h('h2', { text: 'Everything in one place' }),
      h('p', { text: 'The phone app and this website stay in step, so whatever you capture is ready wherever you are.' })),
    h('div', { class: 'features' },
      feature('bolt', 'f-indigo', 'Instant sync', 'Notes appear here the moment they are saved, with no refresh needed.'),
      feature('camera', 'f-pink', 'Photos included', 'Every photo comes across in full, with a gallery to browse them all.'),
      feature('search', 'f-sky', 'Fast search', 'Find any note by a word in it, then narrow by date or photos.'),
      feature('lock', 'f-green', 'Private', 'Your notes stay behind your access key, on your own Azure database.')));

  const how = h('section', { class: 'section container' },
    h('div', { class: 'section-head' },
      h('span', { class: 'eyebrow', text: 'How it works' }),
      h('h2', { text: 'Three steps, no effort' })),
    h('div', { class: 'steps' },
      h('div', { class: 'step' }, h('h3', { text: 'Capture' }), h('p', { text: 'Write a note or take a photo in the app on your phone.' })),
      h('div', { class: 'step' }, h('h3', { text: 'Sync' }), h('p', { text: 'It goes to your website by itself, even after a spell offline.' })),
      h('div', { class: 'step' }, h('h3', { text: 'Find' }), h('p', { text: 'Browse, search and view it here, on any computer or tablet.' }))),
    h('div', { class: 'cta' },
      h('div', {}, h('h2', { text: state.authed ? 'Pick up where you left off' : 'Ready when you are' }),
        h('p', { text: state.authed ? 'Search every note and photo from your phone.' : 'Sign in with your access key to see your notes.' })),
      state.authed
        ? h('a', { class: 'btn btn-light', href: '#/notes' }, 'Go to notes', icon('arrow', 18))
        : h('a', { class: 'btn btn-light', href: '#/signin' }, 'Sign in', icon('arrow', 18))));

  return h('div', { class: 'home' }, hero, stats, recent, features, how);
}
function stat(ic, value, label) {
  return h('div', { class: 'stat' }, h('span', { class: 'stat-icon' }, icon(ic, 18)), h('b', { text: String(value) }), h('span', { text: label }));
}
function feature(ic, cls, head, body) {
  return h('div', { class: 'feature' }, h('span', { class: 'f-icon ' + cls }, icon(ic, 22)), h('h3', { text: head }), h('p', { text: body }));
}
function phoneMock() {
  const item = (cls, text, when) => h('div', { class: 'device-item' }, h('i', { class: cls }), h('div', {}, text, h('small', { text: when })));
  return h('div', { class: 'device', 'aria-hidden': 'true' },
    h('div', { class: 'device-screen' },
      h('div', { class: 'device-banner' }, h('b', { text: 'Good morning' }), h('small', { text: 'Notes and Photos' }),
        h('div', { class: 'device-stats' }, h('span', {}, h('b', { text: '24' }), 'notes'), h('span', {}, h('b', { text: '9' }), 'photos'))),
      h('div', { class: 'device-list' },
        item('', 'Site visit, gate fixed', 'Just now'),
        item('b', 'Delivery photo, dock 3', '5 min ago'),
        item('c', 'Ideas for the demo', 'Yesterday'),
        item('b', 'Invoice receipt', 'Monday'))));
}

// ---------------------------------------------------------------- notes
function notesPage() {
  const r = route();
  if (r.params.get('type')) state.type = r.params.get('type');
  if (r.params.has('category')) state.category = r.params.get('category');
  const base = state.notes.filter(inRange);
  const counts = {
    all: base.length,
    photos: base.filter((n) => n.photoUrl || mediaCount(n) > 0).length,
    text: base.filter((n) => !n.photoUrl && mediaCount(n) === 0).length,
    followups: state.notes.filter(isFollowUp).length,
  };
  const list = visibleNotes();

  const sideItem = (label, ic, active, count, onclick) =>
    h('button', { class: 'side-item' + (active ? ' active' : ''), type: 'button', onclick, 'aria-pressed': String(active) },
      icon(ic, 18), label, count != null && h('span', { class: 'count', text: String(count) }));

  const sidebar = h('aside', { class: 'sidebar', 'aria-label': 'Filters' },
    h('div', { class: 'side-group' }, h('h4', { text: 'Show' }),
      h('div', { class: 'side-list' },
        sideItem('All notes', 'notes', state.type === 'all', counts.all, () => setFilter({ type: 'all' })),
        sideItem('With photos', 'image', state.type === 'photos', counts.photos, () => setFilter({ type: 'photos' })),
        sideItem('Text only', 'list', state.type === 'text', counts.text, () => setFilter({ type: 'text' })),
        sideItem('Follow-ups', 'flag', state.type === 'followups', counts.followups, () => setFilter({ type: 'followups' })))),
    h('div', { class: 'side-group' }, h('h4', { text: 'When' }),
      h('div', { class: 'side-list' },
        sideItem('Any time', 'clock', state.range === 'all', null, () => setFilter({ range: 'all' })),
        sideItem('Today', 'clock', state.range === 'today', null, () => setFilter({ range: 'today' })),
        sideItem('Last 7 days', 'clock', state.range === 'week', null, () => setFilter({ range: 'week' })),
        sideItem('Last 30 days', 'clock', state.range === 'month', null, () => setFilter({ range: 'month' })))),
    h('div', { class: 'side-group' }, h('h4', { text: 'Category' }),
      h('div', { class: 'side-list' },
        sideItem('All categories', 'folder', state.category === 'all', null, () => setFilter({ category: 'all' })),
        allCategories().map((name) => sideItem(name, 'folder', state.category !== 'all' && state.category !== '' && sameName(state.category, name),
          base.filter((n) => inCategory(n, name)).length, () => setFilter({ category: name }))),
        sideItem('No category', 'folder', state.category === '', base.filter((n) => !n.category).length, () => setFilter({ category: '' })))));

  const seg = (options, current, onpick, label) => h('div', { class: 'segmented', role: 'group', 'aria-label': label },
    options.map(([value, text, ic]) => h('button', {
      type: 'button', class: current === value ? 'active' : '', 'aria-pressed': String(current === value), onclick: () => onpick(value),
    }, ic && icon(ic, 16), text)));

  const toolbar = h('div', { class: 'toolbar' },
    h('span', { class: 'result' }, `${list.length} ${list.length === 1 ? 'note' : 'notes'}`),
    state.query && h('span', { class: 'chip' }, `"${state.query}"`,
      h('button', { type: 'button', 'aria-label': 'Clear search', onclick: () => setQuery('') }, icon('x', 14))),
    state.category !== 'all' && h('span', { class: 'chip' }, icon('folder', 14), state.category || 'No category',
      h('button', { type: 'button', 'aria-label': 'Show all categories', onclick: () => setFilter({ category: 'all' }) }, icon('x', 14))),
    h('span', { class: 'spacer' }),
    seg([['newest', 'Newest'], ['oldest', 'Oldest']], state.sort, (v) => setFilter({ sort: v }), 'Sort'),
    seg([['cards', '', 'cards'], ['rows', '', 'list']], state.layout, (v) => { state.layout = v; localStorage.setItem('layout', v); render(); }, 'Layout'));
  // Name the layout buttons for screen readers.
  const [cardsBtn, rowsBtn] = toolbar.lastChild.children;
  cardsBtn.setAttribute('aria-label', 'Cards');
  rowsBtn.setAttribute('aria-label', 'List');

  let content;
  if (!state.loaded) {
    content = state.loadError
      ? emptyState('info', 'Couldn\'t load the notes', 'If the database was asleep it can take a minute to wake up. The page tries again by itself.')
      : h('div', { class: 'cards' }, [1, 2, 3, 4, 5, 6].map(() => h('div', { class: 'skeleton' })));
    if (state.loadError && !retryTimer) retryTimer = setTimeout(() => { retryTimer = null; loadNotes(); }, 15000);
  } else if (list.length === 0) {
    content = state.notes.length === 0 && !state.query
      ? emptyState('phone', 'No notes yet', 'Add one here or in the phone app. It shows up everywhere the moment it\'s saved.',
        h('a', { class: 'btn btn-primary btn-sm', href: '#/new' }, icon('plus', 16), 'New note'))
      : emptyState('search', 'Nothing matches', 'Try other words, or clear the filters on the left.');
  } else {
    content = h('div', {}, (state.type === 'followups' ? [['Open follow-ups, soonest first', list]] : groupBy(list)).map(([label, items]) => [
      h('div', { class: 'group-title', text: label }),
      state.layout === 'rows'
        ? h('div', { class: 'rows' }, items.map((n) => noteRow(n, list)))
        : h('div', { class: 'cards' }, items.map((n) => noteCard(n, list))),
    ]));
  }

  return h('div', { class: 'page container' },
    h('div', { class: 'page-head' },
      h('div', {}, h('span', { class: 'eyebrow', text: 'Library' }), h('h1', { text: { photos: 'Notes with photos', followups: 'Follow-ups', text: 'Text notes' }[state.type] || 'All notes' }),
        h('p', { text: 'Everything from your phone and this website, newest first. Press / to search.' })),
      h('a', { class: 'btn btn-primary btn-sm', href: '#/new' }, icon('plus', 16), 'New note')),
    h('div', { class: 'notes-layout' }, sidebar, h('div', {}, toolbar, content)));
}

let retryTimer = null;
function groupBy(list) {
  const groups = [];
  for (const n of list) {
    const label = dayGroup(n.createdAt);
    const last = groups[groups.length - 1];
    if (last && last[0] === label) last[1].push(n); else groups.push([label, [n]]);
  }
  return groups;
}

function noteCard(n, list) {
  const firstPhoto = (n.media || []).find((m) => m.kind === 'photo');
  const firstVideo = (n.media || []).find((m) => m.kind === 'video');
  const media = n.photoUrl
    ? h('div', { class: 'card-media' }, h('img', { src: n.photoUrl, alt: '', loading: 'lazy', style: cropStyle(n) }))
    : firstPhoto ? h('div', { class: 'card-media' }, h('img', { src: firstPhoto.url, alt: '', loading: 'lazy' }))
      : firstVideo ? h('div', { class: 'card-media card-video' }, icon('video', 36))
        : h('div', { class: 'card-media text-only ' + tone(n.id), text: initial(n) });
  return h('button', { class: 'card' + (state.fresh.has(n.id) ? ' fresh' : ''), type: 'button', onclick: () => openNote(n, list), 'aria-label': 'Open note: ' + title(n).slice(0, 80) },
    state.fresh.has(n.id) && h('span', { class: 'badge badge-new', text: 'New' }),
    media,
    h('div', { class: 'card-body' },
      categoryChip(n),
      h('p', { class: 'card-text' }, highlighted(shownText(n, 'Photo'), state.query)),
      captionLine(n),
      photoTextLine(n),
      photoLabels(n, 4),
      dueBadge(n),
      h('div', { class: 'card-meta' }, icon('clock', 14), ago(n.createdAt), n.photoUrl && h('span', { class: 'badge badge-photo', text: 'Photo' }),
        visionBadges(n), mediaBadge(n),
        hasPlace(n) && h('span', { class: 'meta-place', title: 'Has a GPS location' }, icon('pin', 14)))));
}

function noteRow(n, list) {
  return h('button', { class: 'row', type: 'button', onclick: () => openNote(n, list) },
    n.photoUrl
      ? h('span', { class: 'thumb' }, h('img', { src: n.photoUrl, alt: '', loading: 'lazy', style: cropStyle(n) }))
      : h('span', { class: 'thumb text-only', text: initial(n) }),
    h('span', { class: 'row-main' },
      h('p', {}, highlighted(shownText(n, 'Photo'), state.query)),
      captionLine(n),
      photoTextLine(n),
      photoLabels(n, 3),
      dueBadge(n),
      h('small', {}, fmtDateTime.format(new Date(n.createdAt)), n.category && ' · ', categoryChip(n))),
    state.fresh.has(n.id) && h('span', { class: 'badge', style: 'background:#16a34a;color:#fff', text: 'New' }),
    icon('right', 18));
}

function emptyState(ic, head, body, action) {
  return h('div', { class: 'empty' }, h('div', { class: 'e-icon' }, icon(ic, 28)), h('h3', { text: head }), h('p', { text: body }),
    action && h('div', { class: 'empty-action' }, action));
}

function setFilter(change) {
  Object.assign(state, change);
  if (route().name === 'notes' && route().params.get('type') && change.type) {
    history.replaceState(null, '', '#/notes');
  }
  render();
}

// ---------------------------------------------------------------- photos
function photosPage() {
  const list = state.notes.filter((n) => n.photoUrl || mediaCount(n) > 0).sort((a, b) => b.createdAt - a.createdAt);
  let content;
  if (!state.loaded) content = h('div', { class: 'cards' }, [1, 2, 3, 4].map(() => h('div', { class: 'skeleton' })));
  else if (list.length === 0) {
    content = state.query
      ? emptyState('search', 'No photos match', 'Try other words, or clear the search.')
      : emptyState('camera', 'No photos yet', 'Add a note with a photo, here or in the phone app, and it appears here.',
        h('a', { class: 'btn btn-primary btn-sm', href: '#/new' }, icon('upload', 16), 'Upload a photo'));
  } else {
    content = h('div', { class: 'gallery' }, list.map((n) =>
      h('button', { type: 'button', onclick: () => openNote(n, list), 'aria-label': 'Open photo: ' + title(n).slice(0, 80) },
        n.photoUrl || (n.media || []).find((m) => m.kind === 'photo')
          ? h('img', { src: n.photoUrl || n.media.find((m) => m.kind === 'photo').url, alt: (n.text || n.caption || n.description || '').slice(0, 120), loading: 'lazy', style: cropStyle(n) })
          : h('span', { class: 'gallery-video' }, icon('video', 36)),
        mediaCount(n) > 0 && h('span', { class: 'gallery-count', text: `${mediaItems(n).length}` }),
        h('span', { class: 'cap' }, h('b', { text: title(n).slice(0, 60) }), h('br'), ago(n.createdAt)))));
  }
  return h('div', { class: 'page container' },
    h('div', { class: 'page-head' },
      h('div', {}, h('span', { class: 'eyebrow', text: 'Gallery' }), h('h1', { text: 'Photos' }),
        h('p', { text: `${list.length} ${list.length === 1 ? 'photo' : 'photos'}${state.query ? ` matching "${state.query}"` : ''}` }))),
    content);
}

// ---------------------------------------------------------------- new note
const PHOTO_MAX_SIDE = 1600;   // the same size limit as the phone app
const PHOTO_MAX_BYTES = 15 * 1024 * 1024;
const SENDABLE = ['image/jpeg', 'image/png', 'image/webp'];
const ownSaves = new Set();    // notes saved here, so their live echo doesn't pop up as "new"
const draft = { text: '', photo: null, preview: null, name: '', category: null, extra: [], due: '' };

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
}

async function decodeImage(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* try the slower way */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Shrinks a big picture before upload, like the phone app does, so it sends fast
// on a phone connection. Small JPEG, PNG or WebP files go as they are.
async function preparePhoto(file) {
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) throw new Error('That file isn\'t a picture.');
  let image;
  try { image = await decodeImage(file); } catch { image = null; }
  if (!image) {
    if (SENDABLE.includes(file.type) && file.size <= PHOTO_MAX_BYTES) return file;
    throw new Error('This browser can\'t read that picture. Try a JPEG or PNG.');
  }
  const w = image.width;
  const ht = image.height;
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(w, ht));
  if (scale === 1 && SENDABLE.includes(file.type) && file.size <= 2 * 1024 * 1024) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(ht * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';              // a see-through PNG gets a white background, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (image.close) image.close();
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error('This browser can\'t read that picture. Try a JPEG or PNG.');
  return blob;
}

function newNotePage() {
  const error = h('p', { class: 'error', role: 'alert' });
  const text = h('textarea', {
    id: 'note-text', rows: '7', placeholder: 'What do you want to remember?', 'aria-label': 'Note text',
    oninput: () => { draft.text = text.value; error.textContent = ''; },
  });
  text.value = draft.text;

  const input = h('input', { type: 'file', accept: 'image/*', id: 'photo-input', class: 'visually-hidden', onchange: () => input.files[0] && setPhoto(input.files[0]) });
  const drop = h('div', { class: 'dropzone' });
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('check', 18), 'Save note');
  // Starts on the category being looked at, or else the one used last.
  if (draft.category == null) {
    draft.category = state.category !== 'all' ? state.category : (localStorage.getItem('lastCategory') || '');
  }
  const picker = categoryPicker(draft.category, (v) => { draft.category = v; }, { id: 'note-category' });

  // More photos and videos, sent after the note itself.
  const extraInput = h('input', { type: 'file', accept: 'image/*,video/*', multiple: true, id: 'extra-input', class: 'visually-hidden',
    onchange: () => { draft.extra.push(...extraInput.files); extraInput.value = ''; drawExtra(); } });
  const extraList = h('div', { class: 'extra-list' });
  function drawExtra() {
    extraList.replaceChildren(
      draft.extra.map((f, i) => h('span', { class: 'extra-item' }, icon(f.type.startsWith('video/') ? 'video' : 'image', 15),
        h('span', { class: 'extra-name', text: f.name || 'File' }), h('small', { class: 'muted', text: sizeText(f.size) }),
        h('button', { type: 'button', 'aria-label': 'Remove ' + (f.name || 'this file'), onclick: () => { draft.extra.splice(i, 1); drawExtra(); } }, icon('x', 14)))),
      h('label', { class: 'btn btn-ghost btn-sm', for: 'extra-input' }, icon('plus', 16), draft.extra.length ? 'Add more' : 'Add photos or videos'));
  }
  drawExtra();
  const videosOff = state.health && !state.health.videos;

  // A follow-up: when to come back to this note.
  const due = h('input', { type: 'datetime-local', id: 'note-due', value: draft.due, 'aria-label': 'Follow up by',
    oninput: () => { draft.due = due.value; } });
  const mic = micButton(text, (v) => { draft.text = v; });

  function drawPhoto() {
    if (draft.preview) {
      drop.className = 'dropzone has-photo';
      drop.replaceChildren(
        h('img', { src: draft.preview, alt: 'The photo you picked' }),
        h('div', { class: 'photo-bar' },
          h('span', { class: 'photo-name', text: draft.name || 'Photo' }),
          h('label', { class: 'btn btn-ghost btn-sm', for: 'photo-input' }, icon('image', 16), 'Change'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { clearPhoto(); drawPhoto(); } }, icon('trash', 16), 'Remove')));
    } else {
      drop.className = 'dropzone';
      drop.replaceChildren(h('label', { class: 'drop-target', for: 'photo-input' },
        h('span', { class: 'drop-icon' }, icon('upload', 26)),
        h('strong', { text: 'Add a photo' }),
        h('span', { class: 'muted only-wide', text: 'Drag a picture here, paste one, or click to choose' }),
        h('span', { class: 'muted only-narrow', text: 'Tap to take a photo or pick one' })));
    }
  }
  async function setPhoto(file) {
    error.textContent = '';
    drop.classList.add('busy');
    try {
      const photo = await preparePhoto(file);
      clearPhoto();
      draft.photo = photo;
      draft.name = file.name || 'Pasted picture';
      draft.preview = URL.createObjectURL(photo);
    } catch (e) {
      error.textContent = e.message;
    }
    input.value = '';
    drawPhoto();
  }
  for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.add('over'); });
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/'));
    if (file) setPhoto(file); else error.textContent = 'Drop a picture file here.';
  });
  drawPhoto();

  const form = h('form', {
    class: 'panel compose',
    onpaste: (e) => {
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); setPhoto(file); }
    },
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      if (!draft.text.trim() && !draft.photo && !draft.extra.length) { error.textContent = 'Write something or add a photo first.'; text.focus(); return; }
      const id = newId();
      const fd = new FormData();
      fd.append('id', id);
      fd.append('text', draft.text.trim());
      fd.append('createdAt', String(Date.now()));
      fd.append('category', cleanCategory(draft.category));
      if (draft.due) { fd.append('dueAt', String(fromLocalInput(draft.due))); fd.append('done', '0'); }
      if (draft.photo) fd.append('photo', draft.photo, draft.photo.type === 'image/png' ? 'photo.png' : draft.photo.type === 'image/webp' ? 'photo.webp' : 'photo.jpg');
      save.disabled = true;
      save.replaceChildren(h('span', { class: 'spinner' }), 'Saving…');
      ownSaves.add(id);
      const res = await fetch('/api/notes', { method: 'POST', headers: { 'X-Client': 'website' }, body: fd }).catch(() => null);
      save.disabled = false;
      save.replaceChildren(icon('check', 18), 'Save note');
      if (res && res.ok) {
        let note = await res.json();
        // Then the rest of the photos and videos, one by one.
        const failed = [];
        save.disabled = true;
        for (const [i, f] of draft.extra.entries()) {
          const label = `Sending ${i + 1} of ${draft.extra.length}`;
          save.replaceChildren(h('span', { class: 'spinner' }), label + '…');
          try {
            await uploadMedia(id, f, (part) => save.replaceChildren(h('span', { class: 'spinner' }), `${label}: ${Math.round(part * 100)}%`));
          } catch (err) {
            failed.push(`${f.name || 'A file'}: ${err.message}`);
          }
        }
        save.disabled = false;
        save.replaceChildren(icon('check', 18), 'Save note');
        if (draft.extra.length) {
          const fresh = await fetch('/api/notes/' + id).then((r) => (r.ok ? r.json() : null)).catch(() => null);
          if (fresh) note = fresh;
        }
        draft.extra = [];
        draft.due = '';
        if (failed.length) toast(`The note is saved, but ${failed.length === 1 ? 'one file' : failed.length + ' files'} didn't go: ${failed.join('; ')}`);
        state.notes = [note, ...state.notes.filter((n) => n.id !== note.id)];
        state.fresh.add(note.id);
        clearPhoto();
        draft.text = '';
        localStorage.setItem('lastCategory', note.category || '');
        draft.category = null;
        toast('Note saved. It\'s on its way to your phone.', { label: 'View', run: () => openNoteById(note.id) });
        go('#/notes');
        loadNotes();
        return;
      }
      ownSaves.delete(id);
      if (res && res.status === 401) {
        // Signed out somewhere else. The note stays here until they sign back in.
        state.authed = false;
        stopLive();
        state.returnTo = '#/new';
        toast('Please sign in again. Your note is kept.');
        render();
        return;
      }
      let message = 'Could not reach the server. Your note is still here, so try again.';
      if (res) {
        const body = await res.json().catch(() => ({}));
        message = res.status === 413 ? 'That photo is too big. The limit is 15 MB.' : (body.error ? `The server said: ${body.error}` : `The server answered with error ${res.status}.`);
      }
      error.textContent = message;
    },
  },
  h('div', { class: 'field-row' }, h('label', { class: 'field-label', for: 'note-text', text: 'Note' }), mic),
  text,
  h('label', { class: 'field-label', for: 'note-category', text: 'Category' }),
  picker,
  h('span', { class: 'field-label', text: 'Photo (optional)' }),
  input,
  drop,
  h('span', { class: 'field-label', text: 'More photos and videos (optional)' }),
  extraInput,
  extraList,
  videosOff && h('p', { class: 'hint muted', text: 'Videos can be added once Azure Blob Storage is set up.' }),
  h('label', { class: 'field-label', for: 'note-due', text: 'Follow up by (optional)' }),
  h('div', { class: 'due-row' }, icon('flag', 16), due,
    h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { due.value = ''; draft.due = ''; } }, 'Clear')),
  error,
  h('div', { class: 'compose-actions' },
    h('a', { class: 'btn btn-ghost', href: '#/notes' }, 'Cancel'),
    save));

  if (matchMedia('(min-width: 901px)').matches) setTimeout(() => text.focus(), 50);
  return h('div', { class: 'page container narrow' },
    h('div', { class: 'page-head' },
      h('div', {}, h('span', { class: 'eyebrow', text: 'Add' }), h('h1', { text: 'New note' }),
        h('p', { text: 'Write a note and add a photo if you like. It shows up on your phone within moments.' }))),
    form);
}

function clearPhoto() {
  if (draft.preview) URL.revokeObjectURL(draft.preview);
  draft.photo = null;
  draft.preview = null;
  draft.name = '';
}

// ---------------------------------------------------------------- maintenance: audit log
const AUDIT_PAGE = 50;
const ACTION_LABELS = {
  created: ['Added', 'a-created'],
  updated: ['Changed', 'a-updated'],
  deleted: ['Deleted', 'a-failed'],
  signin: ['Signed in', 'a-signin'],
  signin_failed: ['Sign-in failed', 'a-failed'],
  signout: ['Signed out', 'a-signin'],
};
const AUDIT_FILTERS = {
  all: null,
  created: 'created',
  updated: 'updated',
  deleted: 'deleted',
  signins: 'signin,signin_failed,signout',
};
const audit = { rows: [], loading: false, done: false, error: false, what: 'all', from: 'all', box: null };

function auditUrl(before, limit = AUDIT_PAGE) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (before) qs.set('before', String(before));
  if (AUDIT_FILTERS[audit.what]) qs.set('action', AUDIT_FILTERS[audit.what]);
  if (audit.from !== 'all') qs.set('source', audit.from);
  return '/api/audit?' + qs;
}

async function loadAudit({ more = false } = {}) {
  audit.loading = true;
  audit.error = false;
  drawAudit();
  const before = more ? audit.rows[audit.rows.length - 1]?.id : null;
  const res = await fetch(auditUrl(before)).catch(() => null);
  audit.loading = false;
  if (res && res.status === 401) {
    state.authed = false;
    stopLive();
    render();
    return;
  }
  if (!res || !res.ok) { audit.error = true; drawAudit(); return; }
  const rows = await res.json();
  audit.rows = more ? audit.rows.concat(rows) : rows;
  audit.done = rows.length < AUDIT_PAGE;
  drawAudit();
}
let auditTimer;
function auditReloadSoon() { clearTimeout(auditTimer); auditTimer = setTimeout(() => loadAudit(), 800); }

function auditPage() {
  audit.box = h('div', { class: 'audit-box' });
  const seg = (options, current, onpick, label) => h('div', { class: 'segmented', role: 'group', 'aria-label': label },
    options.map(([value, text]) => h('button', {
      type: 'button', class: current === value ? 'active' : '', 'aria-pressed': String(current === value), onclick: () => onpick(value),
    }, text)));
  const toolbar = () => h('div', { class: 'toolbar audit-toolbar' },
    seg([['all', 'Everything'], ['created', 'Added'], ['updated', 'Changed'], ['deleted', 'Deleted'], ['signins', 'Sign-ins']], audit.what,
      (v) => { audit.what = v; redraw(); }, 'What happened'),
    seg([['all', 'Anywhere'], ['phone', 'Phone'], ['website', 'Website']], audit.from,
      (v) => { audit.from = v; redraw(); }, 'Where from'),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => loadAudit() }, icon('refresh', 16), h('span', { class: 'only-wide', text: 'Refresh' })),
    h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: exportAudit }, icon('download', 16), 'Export CSV'));
  const bar = h('div', {}, toolbar());
  function redraw() { bar.replaceChildren(toolbar()); loadAudit(); }

  const page = h('div', { class: 'page container' },
    h('div', { class: 'page-head' },
      h('div', {}, h('span', { class: 'eyebrow', text: 'Maintenance' }), h('h1', { text: 'Audit log' }),
        h('p', { text: 'Every note added or changed, from the phone or this website, and every sign-in here. Newest first.' }))),
    bar,
    audit.box);
  loadAudit();
  return page;
}

function drawAudit() {
  const box = audit.box;
  if (!box) return;
  const { rows } = audit;
  if (!rows.length) {
    if (audit.error) {
      box.replaceChildren(emptyState('info', 'Couldn\'t load the audit log', 'If the database was asleep it can take a minute to wake up.',
        h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => loadAudit() }, icon('refresh', 16), 'Try again')));
    } else if (audit.loading) {
      box.replaceChildren(h('div', { class: 'table-wrap' }, [1, 2, 3, 4, 5].map(() => h('div', { class: 'skeleton skeleton-row' }))));
    } else {
      const filtered = audit.what !== 'all' || audit.from !== 'all';
      box.replaceChildren(filtered
        ? emptyState('search', 'Nothing matches', 'Try another filter.')
        : emptyState('history', 'Nothing logged yet', 'Changes show up here as soon as a note is added or changed.'));
    }
    return;
  }
  const table = h('table', { class: 'audit-table' },
    h('thead', {}, h('tr', {}, ['When', 'What', 'Note', 'From', 'Details'].map((t) => h('th', { scope: 'col', text: t })))),
    h('tbody', {}, rows.map(auditRow)));
  box.replaceChildren(
    h('div', { class: 'table-wrap' }, table),
    h('div', { class: 'audit-foot' },
      h('span', { class: 'muted', text: `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} shown. Changes from before the log was added aren't in it.` }),
      !audit.done && h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: audit.loading, onclick: () => loadAudit({ more: true }) },
        audit.loading ? 'Loading…' : 'Load more')),
    audit.error && h('p', { class: 'error', role: 'alert', text: 'Couldn\'t load more just now. Try again in a moment.' }));
}

function auditRow(r) {
  const [label, cls] = ACTION_LABELS[r.action] || [r.action, ''];
  const when = new Date(r.at);
  const note = r.noteId
    ? h('button', { class: 'link-btn', type: 'button', onclick: () => openAuditNote(r.noteId), title: 'Open this note' }, r.summary || 'Photo note')
    : h('span', { class: 'muted', text: '–' });
  return h('tr', {},
    h('td', { class: 'c-when' }, h('time', { datetime: when.toISOString(), title: fmtDateTime.format(when), text: ago(r.at) }),
      h('small', { class: 'muted', text: fmtDateTime.format(when) })),
    h('td', { class: 'c-what' }, h('span', { class: 'abadge ' + cls, text: label })),
    h('td', { class: 'c-note' }, note),
    h('td', { class: 'c-from' },
      h('span', { class: 'from' }, icon(r.source === 'website' ? 'globe' : 'phone', 16), r.source === 'website' ? 'Website' : 'Phone'),
      r.device && h('small', { class: 'muted', text: r.device })),
    h('td', { class: 'c-details' },
      r.details && h('span', { text: r.details }),
      r.ip && h('small', { class: 'muted', text: 'IP ' + r.ip })));
}

async function openAuditNote(id) {
  const known = state.notes.find((n) => n.id === id);
  if (known) { openNote(known, [known]); return; }
  const res = await fetch('/api/notes/' + encodeURIComponent(id)).catch(() => null);
  if (res && res.ok) { const n = await res.json(); openNote(n, [n]); } else toast('Couldn\'t open that note.');
}

async function exportAudit() {
  // Fetches the whole log for the current filter, not just the rows on screen.
  const all = [];
  let before = null;
  for (let i = 0; i < 40; i++) {
    const res = await fetch(auditUrl(before, 500)).catch(() => null);
    if (!res || !res.ok) { toast('Couldn\'t export the log just now.'); return; }
    const rows = await res.json();
    all.push(...rows);
    if (rows.length < 500) break;
    before = rows[rows.length - 1].id;
  }
  const cell = (v) => {
    let t = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;   // stop spreadsheets reading it as a formula
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const lines = [['When', 'What', 'Note', 'Note ID', 'From', 'Device', 'IP address', 'Details'].join(',')];
  for (const r of all) {
    lines.push([fmtDateTime.format(new Date(r.at)), (ACTION_LABELS[r.action] || [r.action])[0], r.summary, r.noteId,
      r.source === 'website' ? 'Website' : 'Phone', r.device, r.ip, r.details].map(cell).join(','));
  }
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `audit-log-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`Exported ${all.length} ${all.length === 1 ? 'entry' : 'entries'}.`);
}

// ---------------------------------------------------------------- about
function aboutPage() {
  if (!state.health) loadHealth().then(() => { if (route().name === 'about') render(); });
  const hl = state.health;
  const row = (k, v, cls) => h('div', {}, h('dt', { text: k }), h('dd', { class: cls || '', text: v }));
  return h('div', { class: 'page container' },
    h('div', { class: 'page-head' },
      h('div', {}, h('span', { class: 'eyebrow', text: 'About' }), h('h1', { text: 'About and status' }),
        h('p', { text: 'How this website and the phone app fit together.' }))),
    h('div', { class: 'about-grid' },
      h('div', { class: 'panel' },
        h('h2', { text: 'Connect a phone' }),
        h('ol', {},
          h('li', { text: 'Install the Notes and Photos app on your phone.' }),
          h('li', { text: 'Open the menu and tap Server settings.' }),
          h('li', { text: 'Enter this website\'s address and your access key, then save.' }),
          h('li', { text: 'Notes sync by themselves from then on, both ways.' })),
        h('div', { class: 'copy-row' },
          h('code', { text: location.origin }),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => copy(location.origin) }, icon('copy', 16), 'Copy'))),
      h('div', { class: 'panel' },
        h('h2', { text: 'Status' }),
        h('dl', { class: 'status-list' },
          row('Website', hl ? (hl.ok ? 'Running' : 'Database waking up') : 'Checking…', hl?.ok ? 'ok' : 'warn'),
          row('Database', hl?.database || '…'),
          row('Live updates', state.live ? 'Connected' : state.authed ? 'Reconnecting' : 'After sign in', state.live ? 'ok' : ''),
          row('Photo analysis', hl ? photoAnalysisStatus(hl) : '…',
            hl?.photoCaptions === 'on' ? 'ok' : hl?.photoCaptions === 'error' ? 'warn' : ''),
        row('Videos', hl ? (hl.videos ? `On (${hl.videoStorage})` : hl.videoProblem ? `Off: ${hl.videoProblem}` : 'Off (Azure Blob Storage not set up)') : '…', hl?.videos ? 'ok' : hl?.videoProblem ? 'warn' : ''),
        row('Phone push', hl ? (hl.push ? 'On' : 'Off (Firebase not set up)') : '…', hl?.push ? 'ok' : ''),
          row('Notes', state.loaded ? String(state.notes.length) : '…')))));
}

const FEATURE_NAMES = { caption: 'captions', denseCaptions: 'details', read: 'text', objects: 'objects', people: 'people', smartCrops: 'smart crop' };
function photoAnalysisStatus(hl) {
  if (hl.photoCaptions === 'error') return 'Stopped: check the Vision settings';
  if (hl.photoCaptions !== 'on') return 'Off (Azure AI Vision not set up)';
  const missing = (hl.photoFeaturesUnavailable || []).map((f) => FEATURE_NAMES[f] || f);
  return 'On (Azure AI Vision)' + (missing.length ? `, without ${missing.join(', ')} in this region` : '');
}

// ---------------------------------------------------------------- sign in
function signinPage() {
  const error = h('p', { class: 'error', role: 'alert' });
  const input = h('input', { id: 'key', type: 'password', autocomplete: 'current-password', placeholder: 'Access key', 'aria-label': 'Access key', required: true });
  const button = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Sign in', icon('arrow', 18));
  const form = h('form', {
    class: 'signin',
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      button.disabled = true;
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: input.value }),
      }).catch(() => null);
      button.disabled = false;
      if (res && res.ok) {
        state.authed = null;
        await loadHealth();
        await loadNotes();
        toast('Signed in.');
        go(state.returnTo && !state.returnTo.includes('signin') ? state.returnTo : '#/notes');
      } else {
        error.textContent = res && res.status === 401 ? 'That key is not right.' : 'Could not reach the server.';
        input.select();
      }
    },
  },
  h('span', { class: 'brand-mark', 'aria-hidden': 'true' }),
  h('h1', { text: 'Welcome back' }),
  h('p', { text: 'Enter the access key to see your notes and photos.' }),
  h('div', { class: 'field' }, input),
  button,
  error,
  h('p', { class: 'hint muted', text: 'It\'s the same key you typed into the phone app.' }));
  return h('div', { class: 'signin-wrap' }, form);
}

// ---------------------------------------------------------------- note viewer
const viewer = $('#viewer');
let viewing = { list: [], index: 0 };

function openNoteById(id) {
  const list = visibleNotes();
  const n = list.find((x) => x.id === id) || state.notes.find((x) => x.id === id);
  if (n) openNote(n, list.includes(n) ? list : [n]);
}

function openNote(n, list) {
  viewing = { list, index: Math.max(0, list.indexOf(n)), mediaIndex: 0 };
  state.fresh.delete(n.id);
  drawViewer();
  if (!viewer.open) viewer.showModal();
}

function drawViewer() {
  const { list, index } = viewing;
  const n = list[index];
  if (!n) return;
  const nav = (dir) => { viewing.index = (index + dir + list.length) % list.length; viewing.mediaIndex = 0; drawViewer(); };
  const many = list.length > 1;
  const items = mediaItems(n);
  if (!(viewing.mediaIndex < items.length)) viewing.mediaIndex = 0;
  viewer.replaceChildren(h('div', { class: 'viewer' + (items.length ? '' : ' no-photo') },
    items.length > 0 && viewerMedia(n, items[viewing.mediaIndex]),
    h('div', { class: 'viewer-side' },
      h('div', { class: 'viewer-top' },
        many && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous note', onclick: () => nav(-1) }, icon('left')),
        many && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Next note', onclick: () => nav(1) }, icon('right')),
        many && h('span', { class: 'muted', text: `${index + 1} of ${list.length}` }),
        h('span', { class: 'grow' }),
        n.text && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Copy the note text', title: 'Copy the text', onclick: () => copy(n.text) }, icon('copy')),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Print or save as PDF', title: 'Print or save as PDF', onclick: () => printNote(n) }, icon('printer')),
        h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': 'Delete this note', title: 'Delete', onclick: () => deleteNote(n) }, icon('trash')),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => viewer.close() }, icon('x'))),
      h('p', { class: 'viewer-text' }, highlighted(n.text || (items.length ? 'Photo without text' : ''), state.query)),
      mediaStrip(n, items),
      n.photoUrl && (viewing.mediaIndex === 0) && inThePhoto(n),
      followUpBox(n),
      h('dl', { class: 'viewer-meta' },
        h('div', {}, h('dt', { text: 'Category' }), h('dd', {}, viewerCategory(n))),
        h('div', {}, h('dt', { text: 'Written' }), h('dd', { text: fmtDateTime.format(new Date(n.createdAt)) })),
        h('div', {}, h('dt', { text: 'Last synced' }), h('dd', { text: n.receivedAt ? ago(n.receivedAt) : '–' })),
        h('div', {}, h('dt', { text: 'Photos and videos' }), h('dd', { text: String(items.length || 'None') })),
        hasPlace(n) && h('div', {}, h('dt', { text: 'Location' }),
          h('dd', {}, h('a', { href: mapUrl(n), target: '_blank', rel: 'noopener noreferrer', title: 'Open in Google Maps' }, icon('pin', 14), placeText(n))))))));
}

// Sends a change to some of the note's fields; the phone gets it on its next sync.
async function saveNoteFields(n, fields) {
  const fd = new FormData();
  fd.append('id', n.id);
  fd.append('text', n.text);
  fd.append('createdAt', String(n.createdAt));
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  ownSaves.add(n.id);
  const res = await fetch('/api/notes', { method: 'POST', headers: { 'X-Client': 'website' }, body: fd }).catch(() => null);
  if (!res || !res.ok) {
    ownSaves.delete(n.id);
    toast(res && res.status === 401 ? 'Please sign in again.' : 'Couldn\'t save that change. Try again.');
    return null;
  }
  const saved = await res.json();
  Object.assign(n, saved);
  state.notes = state.notes.map((x) => (x.id === saved.id ? n : x));
  return saved;
}

// Thumbnails of every photo and video on the note, to pick one, remove one, or add more.
function mediaStrip(n, items) {
  const add = h('input', { type: 'file', accept: 'image/*,video/*', multiple: true, class: 'visually-hidden', id: 'viewer-add',
    onchange: async () => {
      const files = [...add.files];
      add.value = '';
      for (const [i, f] of files.entries()) {
        status.textContent = `Sending ${i + 1} of ${files.length}…`;
        try {
          ownSaves.add(n.id);
          await uploadMedia(n.id, f, (part) => { status.textContent = `Sending ${i + 1} of ${files.length}: ${Math.round(part * 100)}%`; });
        } catch (err) {
          toast(`${f.name || 'A file'} didn't go: ${err.message}`);
        }
      }
      const fresh = await refreshNote(n.id);
      if (fresh) Object.assign(n, fresh);
      drawViewer();
    } });
  const status = h('span', { class: 'muted strip-status' });
  return h('div', { class: 'media-strip' },
    items.length > 1 && items.map((m, i) => h('span', { class: 'strip-item' + (i === viewing.mediaIndex ? ' active' : '') },
      h('button', { type: 'button', class: 'strip-thumb', 'aria-label': `Show ${m.kind} ${i + 1}`, onclick: () => { viewing.mediaIndex = i; drawViewer(); } },
        m.kind === 'video' ? h('span', { class: 'strip-video' }, icon('video', 20)) : h('img', { src: m.url, alt: '', loading: 'lazy' })),
      !m.main && h('button', { type: 'button', class: 'strip-remove', 'aria-label': `Remove this ${m.kind}`, title: 'Remove',
        onclick: async () => {
          if (!confirm(`Remove this ${m.kind} from the note? It goes from the phone too.`)) return;
          ownSaves.add(n.id);
          const res = await fetch(`/api/notes/${encodeURIComponent(n.id)}/media/${encodeURIComponent(m.id)}`, { method: 'DELETE', headers: { 'X-Client': 'website' } }).catch(() => null);
          if (!res || !res.ok) { toast('Couldn\'t remove it. Try again.'); return; }
          const fresh = await refreshNote(n.id);
          if (fresh) Object.assign(n, fresh);
          viewing.mediaIndex = 0;
          drawViewer();
        } }, icon('x', 12)))),
    h('div', { class: 'strip-actions' }, add,
      h('label', { class: 'btn btn-ghost btn-sm', for: 'viewer-add' }, icon('plus', 16), 'Add photos or videos'), status));
}

// When to come back to this note, and whether that's done.
function followUpBox(n) {
  const input = h('input', { type: 'datetime-local', value: toLocalInput(n.dueAt), 'aria-label': 'Follow up by' });
  input.addEventListener('change', async () => {
    const when = fromLocalInput(input.value);
    if (await saveNoteFields(n, { dueAt: when ? String(when) : '', done: '0' })) {
      toast(when ? `Follow-up set for ${fmtDue.format(new Date(when))}.` : 'Follow-up removed.');
      drawViewer();
    }
  });
  const doneBox = n.dueAt != null && h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: n.done || null, onchange: async (e) => {
      if (await saveNoteFields(n, { done: e.target.checked ? '1' : '0' })) drawViewer();
    } }), 'Done');
  return h('div', { class: 'follow-up' + (isOverdue(n) ? ' late' : '') },
    h('span', { class: 'muted' }, icon('flag', 15), n.dueAt == null ? 'Follow up by' : isOverdue(n) ? 'Follow-up overdue' : n.done ? 'Follow-up done' : 'Follow up by'),
    h('div', { class: 'due-row' }, input, doneBox,
      n.dueAt != null && h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => {
        if (await saveNoteFields(n, { dueAt: '', done: '0' })) { toast('Follow-up removed.'); drawViewer(); }
      } }, 'Remove')));
}

async function deleteNote(n) {
  if (!confirm('Delete this note, with its photos and videos? It goes from the phone too, at its next sync.')) return;
  ownSaves.add(n.id);
  const res = await fetch('/api/notes/' + encodeURIComponent(n.id), { method: 'DELETE', headers: { 'X-Client': 'website' } }).catch(() => null);
  if (!res || !res.ok) { toast(res && res.status === 401 ? 'Please sign in again.' : 'Couldn\'t delete it. Try again.'); return; }
  state.notes = state.notes.filter((x) => x.id !== n.id);
  viewing.list = viewing.list.filter((x) => x.id !== n.id);
  if (viewing.list.length) { viewing.index = Math.min(viewing.index, viewing.list.length - 1); viewing.mediaIndex = 0; drawViewer(); } else viewer.close();
  toast('Note deleted.');
  render();
}

// A page with the note's text, details and photos, for the browser to print or save as a PDF.
function printNote(n) {
  const photos = mediaItems(n).filter((m) => m.kind === 'photo');
  const videos = mediaItems(n).filter((m) => m.kind === 'video').length;
  const page = h('div', { class: 'print-note' },
    h('h1', { text: title(n).split('\n')[0].slice(0, 80) }),
    h('p', { class: 'print-meta', text: [fmtDateTime.format(new Date(n.createdAt)), n.category, hasPlace(n) && `GPS ${placeText(n)}`].filter(Boolean).join(' · ') }),
    n.dueAt != null && h('p', { class: 'print-meta', text: (n.done ? 'Follow-up done. Was due ' : 'Follow up by ') + fmtDue.format(new Date(n.dueAt)) }),
    n.text && h('p', { class: 'print-text', text: n.text }),
    n.caption && h('p', { class: 'print-meta', text: 'In the photo: ' + n.caption }),
    n.photoText && h('p', { class: 'print-meta', text: 'Text in the photo: ' + n.photoText.replace(/\s+/g, ' ') }),
    hasPlace(n) && h('p', { class: 'print-meta', text: 'Map: ' + mapUrl(n) }),
    photos.map((m) => h('img', { src: m.url, alt: '' })),
    videos > 0 && h('p', { class: 'print-meta', text: `${videos} ${videos === 1 ? 'video is' : 'videos are'} on the website with this note.` }));
  $('#print-area')?.remove();
  document.body.append(h('div', { id: 'print-area' }, page));
  // Waits for the photos, so they're on the page that's printed.
  const waits = [...page.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; })));
  Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 4000))]).then(() => {
    document.title = title(n).slice(0, 60) + ' · Note';
    window.print();
    setTimeout(() => { $('#print-area')?.remove(); render(); }, 1000);
  });
}

// Moves the note to another category; the phone gets the change on its next sync.
function viewerCategory(n) {
  let pending = n.category || '';
  const picker = categoryPicker(n.category, (v) => { pending = v; if (!picker.querySelector('input:not([hidden])')) moveTo(v); }, { label: 'Category of this note' });
  const custom = picker.querySelector('input');
  custom.addEventListener('blur', () => { if (pending && !custom.hidden) moveTo(pending); });
  async function moveTo(category) {
    if ((n.category || '') === category) return;
    const fd = new FormData();
    fd.append('id', n.id);
    fd.append('text', n.text);
    fd.append('createdAt', String(n.createdAt));
    fd.append('category', category);
    ownSaves.add(n.id);
    const res = await fetch('/api/notes', { method: 'POST', headers: { 'X-Client': 'website' }, body: fd }).catch(() => null);
    if (!res || !res.ok) {
      ownSaves.delete(n.id);
      toast(res && res.status === 401 ? 'Please sign in again.' : 'Couldn\'t change the category. Try again.');
      drawViewer();
      return;
    }
    const saved = await res.json();
    Object.assign(n, saved);
    state.notes = state.notes.map((x) => (x.id === saved.id ? n : x));
    toast(saved.category ? `Moved to ${saved.category}.` : 'Taken out of its category.');
    loadCategories();
    drawViewer();
  }
  return picker;
}

// The photo, with what Vision found drawn over it when "Show boxes" is on.
let showBoxes = localStorage.getItem('showBoxes') === '1';
function viewerMedia(n, item) {
  if (item.kind === 'video') {
    viewing.frame = null;
    return h('div', { class: 'viewer-media' },
      h('video', { src: item.url, controls: true, playsinline: true, preload: 'metadata', class: 'viewer-video' }));
  }
  if (!item.main) {
    viewing.frame = null;
    return h('div', { class: 'viewer-media' }, h('div', { class: 'photo-frame' }, h('img', { src: item.url, alt: 'Another photo on this note' })));
  }
  const v = vis(n);
  const pct = (x) => (Math.round(x * 10000) / 100) + '%';
  const place = (b) => `left:${pct(b.x)};top:${pct(b.y)};width:${pct(b.w)};height:${pct(b.h)}`;
  const boxes = [];
  for (const o of v?.objects || []) boxes.push(h('span', { class: 'vbox vbox-object', style: place(o.box) }, h('em', { text: o.name })));
  for (const p of v?.people || []) boxes.push(h('span', { class: 'vbox vbox-person', style: place(p.box) }, h('em', { text: 'Person' })));
  for (const l of v?.lines || []) if (l.box) boxes.push(h('span', { class: 'vbox vbox-text', style: place(l.box), title: l.text }));
  const focus = h('span', { class: 'vbox vbox-focus', hidden: true });
  const overlay = h('div', { class: 'vbox-layer' + (showBoxes ? '' : ' hidden') }, boxes);
  const frame = h('div', { class: 'photo-frame' },
    h('img', { src: n.photoUrl, alt: (n.text || n.caption || n.description || '').slice(0, 120) }),
    overlay, focus);
  frame.showFocus = (b) => {
    focus.hidden = !b;
    if (b) focus.setAttribute('style', place(b));
  };
  const toggle = boxes.length && h('button', {
    class: 'btn btn-sm vbox-toggle', type: 'button', 'aria-pressed': String(showBoxes),
    onclick: (e) => {
      showBoxes = !showBoxes;
      localStorage.setItem('showBoxes', showBoxes ? '1' : '0');
      overlay.classList.toggle('hidden', !showBoxes);
      e.currentTarget.setAttribute('aria-pressed', String(showBoxes));
      e.currentTarget.lastChild.textContent = showBoxes ? 'Hide boxes' : 'Show boxes';
    },
  }, icon('box', 16), h('span', { text: showBoxes ? 'Hide boxes' : 'Show boxes' }));
  viewing.frame = frame;
  return h('div', { class: 'viewer-media' }, frame, toggle);
}

// The "In the photo" part of the viewer: everything recognised in the photo.
function inThePhoto(n) {
  const v = vis(n);
  const people = peopleCount(n);
  const objects = objectCounts(n);
  const dense = v?.dense || [];
  const nothing = !n.caption && !n.description && !n.photoText && !people && !objects.length && !dense.length;
  const notYet = v == null
    ? (state.health?.photoCaptions === 'on' ? 'Azure AI Vision hasn\'t looked at this photo yet.' : n.description == null ? 'Not looked at yet. The phone app does this on its next sync.' : null)
    : null;
  return h('div', { class: 'viewer-labels' },
    h('span', { class: 'muted' }, icon('tag', 15), 'In the photo'),
    n.caption && h('p', { class: 'caption caption-lg' }, highlighted(n.caption, state.query)),
    photoLabels(n),
    (people > 0 || objects.length > 0) && h('div', { class: 'vision-facts' },
      people > 0 && h('span', { class: 'fact' }, icon('user', 15), `${people} ${people === 1 ? 'person' : 'people'}`),
      objects.length > 0 && h('span', { class: 'fact' }, icon('box', 15), objects.join(', '))),
    n.photoText && h('div', { class: 'photo-text' },
      h('div', { class: 'photo-text-head' },
        h('span', { class: 'muted' }, icon('text', 15), 'Text in the photo'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => copy(n.photoText) }, icon('copy', 14), 'Copy')),
      h('p', {}, highlighted(n.photoText, state.query))),
    dense.length > 0 && h('div', { class: 'vision-details' },
      h('span', { class: 'muted' }, icon('eye', 15), 'Details'),
      h('ul', {}, dense.map((d) => h('li', {
        tabindex: d.box ? '0' : null,
        onmouseenter: () => viewing.frame?.showFocus(d.box),
        onmouseleave: () => viewing.frame?.showFocus(null),
        onfocus: () => viewing.frame?.showFocus(d.box),
        onblur: () => viewing.frame?.showFocus(null),
      }, highlighted(d.text, state.query))))),
    nothing && h('span', { class: 'muted', text: notYet || 'Nothing recognised' }));
}

viewer.addEventListener('click', (e) => { if (e.target === viewer) viewer.close(); });
viewer.addEventListener('keydown', (e) => {
  if (viewing.list.length < 2) return;
  if (e.key === 'ArrowRight') { viewing.index = (viewing.index + 1) % viewing.list.length; drawViewer(); }
  if (e.key === 'ArrowLeft') { viewing.index = (viewing.index - 1 + viewing.list.length) % viewing.list.length; drawViewer(); }
});
viewer.addEventListener('close', () => {
  if (missed) { missed = false; loadNotes(); } else render();
});

// ---------------------------------------------------------------- menu, search, theme, account
const drawer = $('#drawer');
const backdrop = $('#drawer-backdrop');
function openDrawer() { drawer.hidden = false; backdrop.hidden = false; $('#menu-btn').setAttribute('aria-expanded', 'true'); drawer.querySelector('a')?.focus(); }
function closeDrawer() { drawer.hidden = true; backdrop.hidden = true; $('#menu-btn').setAttribute('aria-expanded', 'false'); }
$('#menu-btn').append(icon('menu'));
$('#new-btn').prepend(icon('plus', 18));
$('#menu-btn').addEventListener('click', () => (drawer.hidden ? openDrawer() : closeDrawer()));
backdrop.addEventListener('click', closeDrawer);
for (const a of drawer.querySelectorAll('a[data-icon]')) a.prepend(icon(a.dataset.icon));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !drawer.hidden) closeDrawer();
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if (e.key === '/' && !typing && !viewer.open) { e.preventDefault(); search.focus(); }
});

const search = $('#search');
$('.search-icon').append(icon('search', 18));
let searchTimer;
function setQuery(q) {
  state.query = q;
  search.value = q;
  const url = new URL(location);
  if (q) url.searchParams.set('q', q); else url.searchParams.delete('q');
  history.replaceState(null, '', url);
  loadNotes();
}
search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const name = route().name;
    if (search.value && name !== 'notes' && name !== 'photos') location.hash = '#/notes';
    setQuery(search.value);
  }, 250);
});
search.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const name = route().name;
    if (name !== 'notes' && name !== 'photos') location.hash = '#/notes';
  }
});

$('#theme-btn').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
  localStorage.setItem('theme', dark ? 'dark' : 'light');
  updateChrome();
});

$('#account-btn').addEventListener('click', async () => {
  if (state.authed) {
    await fetch('/api/logout', { method: 'POST' }).catch(() => null);
    stopLive();
    state.authed = false;
    state.notes = [];
    state.loaded = false;
    toast('Signed out.');
    go('#/');
  } else {
    state.returnTo = '#/notes';
    go('#/signin');
  }
});

// Close the menu when a link in it is used, even for the page already showing.
drawer.addEventListener('click', (e) => { if (e.target.closest('a')) closeDrawer(); });

// ---------------------------------------------------------------- start
state.query = new URLSearchParams(location.search).get('q') || '';
search.value = state.query;
render();
loadHealth().then(updateChrome);
loadNotes();
