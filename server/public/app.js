// Notes & Photos website. Plain JavaScript, no build step.
// Pages: #/ (home), #/notes, #/photos, #/about, #/signin. Note text is only ever put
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

const initial = (n) => (n.text.trim()[0] || '•').toUpperCase();
const tone = (id) => 'v' + ([...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 4);
const title = (n) => n.text.trim() || 'Photo';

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
  range: 'all',       // all | today | week | month
  sort: 'newest',
  layout: localStorage.getItem('layout') || 'cards',
  health: null,
  live: false,
  fresh: new Set(),   // notes that arrived live, shown with a "New" badge
  returnTo: '#/notes',
};

let lastRequest = 0;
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
    if (needsAuth(route().name)) go('#/signin');
    else render();
    return;
  }
  if (!res.ok) { failed(); return; }
  state.notes = await res.json();
  state.loaded = true;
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

function inRange(n) {
  if (state.range === 'all') return true;
  const today = startOfDay(Date.now());
  const from = state.range === 'today' ? today : state.range === 'week' ? today - 6 * DAY : today - 29 * DAY;
  return n.createdAt >= from;
}
function visibleNotes({ type = state.type } = {}) {
  let list = state.notes.filter((n) =>
    (type === 'all' || (type === 'photos' ? n.photoUrl : !n.photoUrl)) && inRange(n));
  list = list.slice().sort((a, b) => (state.sort === 'newest' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt));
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
    if (document.hidden || $('#viewer').open) { missed = true; return; }
    refreshSoon();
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
const needsAuth = (name) => name === 'notes' || name === 'photos';
function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

window.addEventListener('hashchange', () => {
  closeDrawer();
  const r = route();
  if (r.name === 'notes') state.type = r.params.get('type') || 'all';
  render();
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

function render() {
  updateChrome();
  const r = route();
  const view = $('#view');
  if (needsAuth(r.name) && state.authed === false) {
    state.returnTo = location.hash || '#/notes';
    view.replaceChildren(signinPage());
    document.title = 'Sign in · Notes and photos';
    setTimeout(() => $('#key')?.focus(), 50);
    return;
  }
  const pages = { home: homePage, notes: notesPage, photos: photosPage, about: aboutPage, signin: signinPage };
  const page = pages[r.name] || homePage;
  view.replaceChildren(page());
  document.title = ({ notes: 'Notes', photos: 'Photos', about: 'About', signin: 'Sign in' }[r.name] || 'Home') + ' · Notes and photos';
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
          h('a', { class: 'btn btn-glass', href: '#/photos' }, icon('grid', 18), 'Photo gallery'))),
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
  const base = state.notes.filter(inRange);
  const counts = {
    all: base.length,
    photos: base.filter((n) => n.photoUrl).length,
    text: base.filter((n) => !n.photoUrl).length,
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
        sideItem('Text only', 'list', state.type === 'text', counts.text, () => setFilter({ type: 'text' })))),
    h('div', { class: 'side-group' }, h('h4', { text: 'When' }),
      h('div', { class: 'side-list' },
        sideItem('Any time', 'clock', state.range === 'all', null, () => setFilter({ range: 'all' })),
        sideItem('Today', 'clock', state.range === 'today', null, () => setFilter({ range: 'today' })),
        sideItem('Last 7 days', 'clock', state.range === 'week', null, () => setFilter({ range: 'week' })),
        sideItem('Last 30 days', 'clock', state.range === 'month', null, () => setFilter({ range: 'month' })))));

  const seg = (options, current, onpick, label) => h('div', { class: 'segmented', role: 'group', 'aria-label': label },
    options.map(([value, text, ic]) => h('button', {
      type: 'button', class: current === value ? 'active' : '', 'aria-pressed': String(current === value), onclick: () => onpick(value),
    }, ic && icon(ic, 16), text)));

  const toolbar = h('div', { class: 'toolbar' },
    h('span', { class: 'result' }, `${list.length} ${list.length === 1 ? 'note' : 'notes'}`),
    state.query && h('span', { class: 'chip' }, `"${state.query}"`,
      h('button', { type: 'button', 'aria-label': 'Clear search', onclick: () => setQuery('') }, icon('x', 14))),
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
      ? emptyState('phone', 'No notes yet', 'Add a note in the phone app. It shows up here the moment it\'s saved.')
      : emptyState('search', 'Nothing matches', 'Try other words, or clear the filters on the left.');
  } else {
    content = h('div', {}, groupBy(list).map(([label, items]) => [
      h('div', { class: 'group-title', text: label }),
      state.layout === 'rows'
        ? h('div', { class: 'rows' }, items.map((n) => noteRow(n, list)))
        : h('div', { class: 'cards' }, items.map((n) => noteCard(n, list))),
    ]));
  }

  return h('div', { class: 'page container' },
    h('div', { class: 'page-head' },
      h('div', {}, h('span', { class: 'eyebrow', text: 'Library' }), h('h1', { text: state.type === 'photos' ? 'Notes with photos' : 'All notes' }),
        h('p', { text: 'Everything your phone has synced, newest first. Press / to search.' }))),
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
  const media = n.photoUrl
    ? h('div', { class: 'card-media' }, h('img', { src: n.photoUrl, alt: '', loading: 'lazy' }))
    : h('div', { class: 'card-media text-only ' + tone(n.id), text: initial(n) });
  return h('button', { class: 'card' + (state.fresh.has(n.id) ? ' fresh' : ''), type: 'button', onclick: () => openNote(n, list), 'aria-label': 'Open note: ' + title(n).slice(0, 80) },
    state.fresh.has(n.id) && h('span', { class: 'badge badge-new', text: 'New' }),
    media,
    h('div', { class: 'card-body' },
      h('p', { class: 'card-text' }, highlighted(n.text || 'Photo', state.query)),
      h('div', { class: 'card-meta' }, icon('clock', 14), ago(n.createdAt), n.photoUrl && h('span', { class: 'badge badge-photo', text: 'Photo' }))));
}

function noteRow(n, list) {
  return h('button', { class: 'row', type: 'button', onclick: () => openNote(n, list) },
    n.photoUrl
      ? h('span', { class: 'thumb' }, h('img', { src: n.photoUrl, alt: '', loading: 'lazy' }))
      : h('span', { class: 'thumb text-only', text: initial(n) }),
    h('span', { class: 'row-main' },
      h('p', {}, highlighted(n.text || 'Photo', state.query)),
      h('small', { text: fmtDateTime.format(new Date(n.createdAt)) })),
    state.fresh.has(n.id) && h('span', { class: 'badge', style: 'background:#16a34a;color:#fff', text: 'New' }),
    icon('right', 18));
}

function emptyState(ic, head, body) {
  return h('div', { class: 'empty' }, h('div', { class: 'e-icon' }, icon(ic, 28)), h('h3', { text: head }), h('p', { text: body }));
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
  const list = state.notes.filter((n) => n.photoUrl).sort((a, b) => b.createdAt - a.createdAt);
  let content;
  if (!state.loaded) content = h('div', { class: 'cards' }, [1, 2, 3, 4].map(() => h('div', { class: 'skeleton' })));
  else if (list.length === 0) {
    content = state.query
      ? emptyState('search', 'No photos match', 'Try other words, or clear the search.')
      : emptyState('camera', 'No photos yet', 'Take a photo note in the phone app and it appears here.');
  } else {
    content = h('div', { class: 'gallery' }, list.map((n) =>
      h('button', { type: 'button', onclick: () => openNote(n, list), 'aria-label': 'Open photo: ' + title(n).slice(0, 80) },
        h('img', { src: n.photoUrl, alt: n.text.slice(0, 120), loading: 'lazy' }),
        h('span', { class: 'cap' }, h('b', { text: title(n).slice(0, 60) }), h('br'), ago(n.createdAt)))));
  }
  return h('div', { class: 'page container' },
    h('div', { class: 'page-head' },
      h('div', {}, h('span', { class: 'eyebrow', text: 'Gallery' }), h('h1', { text: 'Photos' }),
        h('p', { text: `${list.length} ${list.length === 1 ? 'photo' : 'photos'}${state.query ? ` matching "${state.query}"` : ''}` }))),
    content);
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
          row('Phone push', hl ? (hl.push ? 'On' : 'Off (Firebase not set up)') : '…', hl?.push ? 'ok' : ''),
          row('Notes', state.loaded ? String(state.notes.length) : '…')))));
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
  viewing = { list, index: Math.max(0, list.indexOf(n)) };
  state.fresh.delete(n.id);
  drawViewer();
  if (!viewer.open) viewer.showModal();
}

function drawViewer() {
  const { list, index } = viewing;
  const n = list[index];
  if (!n) return;
  const nav = (dir) => { viewing.index = (index + dir + list.length) % list.length; drawViewer(); };
  const many = list.length > 1;
  viewer.replaceChildren(h('div', { class: 'viewer' + (n.photoUrl ? '' : ' no-photo') },
    n.photoUrl && h('div', { class: 'viewer-media' }, h('img', { src: n.photoUrl, alt: n.text.slice(0, 120) })),
    h('div', { class: 'viewer-side' },
      h('div', { class: 'viewer-top' },
        many && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous note', onclick: () => nav(-1) }, icon('left')),
        many && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Next note', onclick: () => nav(1) }, icon('right')),
        many && h('span', { class: 'muted', text: `${index + 1} of ${list.length}` }),
        h('span', { class: 'grow' }),
        n.text && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Copy the note text', onclick: () => copy(n.text) }, icon('copy')),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => viewer.close() }, icon('x'))),
      h('p', { class: 'viewer-text' }, highlighted(n.text || 'Photo without text', state.query)),
      h('dl', { class: 'viewer-meta' },
        h('div', {}, h('dt', { text: 'Written' }), h('dd', { text: fmtDateTime.format(new Date(n.createdAt)) })),
        h('div', {}, h('dt', { text: 'Last synced' }), h('dd', { text: n.receivedAt ? ago(n.receivedAt) : '–' })),
        h('div', {}, h('dt', { text: 'Photo' }), h('dd', { text: n.photoUrl ? 'Yes' : 'No' }))))));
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
