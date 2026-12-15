// Website for viewing the notes the phone app sends. Plain JavaScript, no build step.
const list = document.getElementById('notes');
const status = document.getElementById('status');
const search = document.getElementById('search');
const viewer = document.getElementById('viewer');
const login = document.getElementById('login');

// When the server asks for the access key, show the key form instead of the list.
function showLogin() {
  login.hidden = false;
  list.replaceChildren();
  status.textContent = '';
  search.disabled = true;
  document.getElementById('key').focus();
}
login.addEventListener('submit', async (e) => {
  e.preventDefault();
  const error = document.getElementById('login-error');
  error.textContent = '';
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: document.getElementById('key').value }),
  }).catch(() => null);
  if (res && res.ok) {
    login.hidden = true;
    search.disabled = false;
    load();
    listen();
  } else {
    error.textContent = res && res.status === 401 ? 'That key is not right.' : 'Could not reach the server.';
  }
});

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// Put the search words in <mark> without ever inserting HTML from the note.
function appendHighlighted(el, text, query) {
  const q = query.trim().toLowerCase();
  if (!q) { el.textContent = text; return; }
  const lower = text.toLowerCase();
  let i = 0;
  for (;;) {
    const hit = lower.indexOf(q, i);
    if (hit === -1) break;
    el.append(text.slice(i, hit));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(hit, hit + q.length);
    el.append(mark);
    i = hit + q.length;
  }
  el.append(text.slice(i));
}

function render(notes, query) {
  list.replaceChildren();
  status.textContent = notes.length === 0
    ? (query ? `No notes match "${query}".` : 'No notes yet. Add one in the phone app and tap Sync.')
    : `${notes.length} note${notes.length === 1 ? '' : 's'}${query ? ` matching "${query}"` : ''}`;

  for (const note of notes) {
    const li = document.createElement('li');
    li.className = 'note';
    if (note.photoUrl) {
      const btn = document.createElement('button');
      btn.className = 'photo';
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Open photo');
      const img = document.createElement('img');
      img.src = note.photoUrl;
      img.loading = 'lazy';
      img.alt = note.text.slice(0, 80);
      btn.append(img);
      btn.addEventListener('click', () => {
        document.getElementById('viewer-img').src = note.photoUrl;
        document.getElementById('viewer-text').textContent = note.text;
        viewer.showModal();
      });
      li.append(btn);
    }
    const body = document.createElement('div');
    body.className = 'body';
    const p = document.createElement('p');
    p.className = 'text';
    appendHighlighted(p, note.text || '(no text)', query);
    const time = document.createElement('time');
    time.dateTime = new Date(note.createdAt).toISOString();
    time.textContent = dateFormat.format(new Date(note.createdAt));
    body.append(p, time);
    li.append(body);
    list.append(li);
  }
}

let lastRequest = 0;
async function load() {
  const query = search.value;
  const mine = ++lastRequest;
  try {
    const res = await fetch('/api/notes?q=' + encodeURIComponent(query));
    if (res.status === 401) { if (mine === lastRequest) showLogin(); return; }
    if (!res.ok) throw new Error(res.status);
    const notes = await res.json();
    if (mine === lastRequest) render(notes, query);
  } catch {
    if (mine === lastRequest) status.textContent = 'Could not load the notes. If the database was asleep, it can take a minute to wake up; the page tries again by itself.';
  }
}

let timer;
search.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const url = new URL(location);
    if (search.value) url.searchParams.set('q', search.value); else url.searchParams.delete('q');
    history.replaceState(null, '', url);
    load();
  }, 250);
});

// Live updates: the server tells the page the moment a phone saves a note.
let events = null;
let missed = false;
function listen() {
  if (events || !window.EventSource) return;
  events = new EventSource('/api/events');
  events.addEventListener('note', () => {
    if (document.hidden || viewer.open) { missed = true; return; }
    clearTimeout(timer);
    timer = setTimeout(load, 200);
  });
  // The browser reconnects by itself; after a gap, catch up on anything missed.
  events.addEventListener('open', () => { if (login.hidden) load(); });
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && missed) { missed = false; load(); }
});
viewer.addEventListener('close', () => { if (missed) { missed = false; load(); } });

search.value = new URLSearchParams(location.search).get('q') || '';
load().then(() => { if (login.hidden) listen(); });
// A slower check as well, in case live updates can't get through.
setInterval(() => { if (!document.hidden && !viewer.open && login.hidden) load(); }, 60000);
