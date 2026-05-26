// IFNet Pickleball Social — Check-In app
// Static SPA. Firebase for shared state when configured, localStorage otherwise.

const LOCAL_KEY = 'ifnet-pickleball-checkins-v1';

const state = {
  attendees: [],
  checkins: {},        // { [attendeeId]: timestampMs }
  tab: 'checkin',      // 'checkin' | 'checked' | 'all'
  level: 'all',
  query: '',
  mode: 'local',       // 'local' | 'firebase'
  db: null,
};

// ---------- Boot ----------
async function boot() {
  state.attendees = await fetch('attendees.json').then(r => r.json());
  loadLocalCheckins();
  initFirebaseOrFallback();
  bindUI();
  render();
}

function loadLocalCheckins() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) state.checkins = JSON.parse(raw);
  } catch {}
}

function saveLocalCheckins() {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(state.checkins));
}

// ---------- Firebase ----------
function initFirebaseOrFallback() {
  const cfg = window.FIREBASE_CONFIG || {};
  if (!cfg.databaseURL || !cfg.apiKey) {
    setMode('local');
    return;
  }

  const start = () => {
    try {
      firebase.initializeApp(cfg);
      state.db = firebase.database();
      state.mode = 'firebase';
      setMode('firebase');

      // Connection status
      state.db.ref('.info/connected').on('value', snap => {
        setConnText(snap.val() ? 'Live · synced' : 'Offline — reconnecting…');
      });

      // Subscribe to check-ins
      state.db.ref('checkins').on('value', snap => {
        state.checkins = snap.val() || {};
        render();
      });
    } catch (err) {
      console.error('Firebase init failed:', err);
      setMode('local');
    }
  };

  if (window.__firebaseReady) start();
  else document.addEventListener('firebase-ready', start);
}

function setMode(mode) {
  state.mode = mode;
  document.getElementById('modeLabel').textContent =
    mode === 'firebase' ? 'Live sync mode' : 'Local mode (this device only)';
  setConnText(mode === 'firebase' ? 'Connecting…' : 'Local · no sync');
}

function setConnText(text) {
  document.getElementById('connStatus').textContent = text;
}

// ---------- Check-in actions ----------
function checkIn(id) {
  const ts = Date.now();
  state.checkins[id] = ts;
  if (state.mode === 'firebase' && state.db) {
    state.db.ref('checkins/' + id).set(ts);
  } else {
    saveLocalCheckins();
    render();
  }
  const a = state.attendees.find(x => x.id === id);
  showToast(`✓ ${a ? a.name.split(' ')[0] : 'Guest'} checked in`);
}

function undoCheckIn(id) {
  delete state.checkins[id];
  if (state.mode === 'firebase' && state.db) {
    state.db.ref('checkins/' + id).remove();
  } else {
    saveLocalCheckins();
    render();
  }
}

function resetAll() {
  if (!confirm('Clear ALL check-ins? This cannot be undone.')) return;
  state.checkins = {};
  if (state.mode === 'firebase' && state.db) {
    state.db.ref('checkins').remove();
  } else {
    saveLocalCheckins();
    render();
  }
}

// ---------- UI binding ----------
function bindUI() {
  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab;
      document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
      render();
    });
  });

  document.querySelectorAll('.chip').forEach(btn => {
    btn.addEventListener('click', () => {
      state.level = btn.dataset.level;
      document.querySelectorAll('.chip').forEach(b => b.classList.toggle('active', b === btn));
      render();
    });
  });

  const search = document.getElementById('search');
  search.addEventListener('input', e => {
    state.query = e.target.value.trim().toLowerCase();
    render();
  });

  document.getElementById('resetLink').addEventListener('click', e => {
    e.preventDefault();
    resetAll();
  });
}

// ---------- Render ----------
function render() {
  const list = document.getElementById('list');
  const empty = document.getElementById('emptyState');

  // Stats
  const checkedCount = Object.keys(state.checkins).length;
  document.getElementById('statIn').textContent = checkedCount;
  document.getElementById('statTotal').textContent = state.attendees.length;

  // Filter
  let items = state.attendees.filter(a => {
    if (state.level !== 'all' && a.level !== state.level) return false;
    if (state.query && !a.name.toLowerCase().includes(state.query)) return false;
    if (state.tab === 'checkin' && state.checkins[a.id]) return false;
    if (state.tab === 'checked' && !state.checkins[a.id]) return false;
    return true;
  });

  if (state.tab === 'checked') {
    // Most recently checked in first
    items.sort((a, b) => (state.checkins[b.id] || 0) - (state.checkins[a.id] || 0));
  } else if (state.tab === 'all') {
    // Show not-checked-in first, then checked-in
    items.sort((a, b) => {
      const ac = !!state.checkins[a.id], bc = !!state.checkins[b.id];
      if (ac !== bc) return ac - bc;
      return 0;
    });
  }

  if (items.length === 0) {
    list.innerHTML = '';
    empty.hidden = false;
    document.getElementById('emptyText').textContent =
      state.tab === 'checked' ? 'Nobody checked in yet' : 'No matches';
    return;
  }
  empty.hidden = true;

  const renderer = state.tab === 'checkin' ? renderCheckinCard
                 : state.tab === 'checked' ? renderCheckedCard
                 : renderAllCard;
  list.innerHTML = items.map(renderer).join('');

  // Attach handlers
  list.querySelectorAll('[data-checkin]').forEach(btn => {
    btn.addEventListener('click', () => checkIn(parseInt(btn.dataset.checkin, 10)));
  });
  list.querySelectorAll('[data-undo]').forEach(btn => {
    btn.addEventListener('click', () => undoCheckIn(parseInt(btn.dataset.undo, 10)));
  });
}

function renderCheckinCard(a) {
  return `
    <div class="card">
      <div class="card-row">
        <div class="name">${escapeHtml(a.name)}</div>
        ${a.ticket != null ? `<span class="ticket">#${a.ticket}</span>` : ''}
      </div>
      <div class="meta">
        <span class="level-pill level-${cssClass(a.level)}">${escapeHtml(a.level)}</span>
      </div>
      <button class="btn-checkin" data-checkin="${a.id}">Check In</button>
    </div>
  `;
}

function renderCheckedCard(a) {
  const ts = state.checkins[a.id];
  return `
    <div class="card checked">
      <div class="card-row">
        <div class="name">
          <span class="checkmark">✓</span>
          ${escapeHtml(a.name)}
        </div>
        ${a.ticket != null ? `<span class="ticket">#${a.ticket}</span>` : ''}
      </div>
      <div class="meta">
        <span class="level-pill level-${cssClass(a.level)}">${escapeHtml(a.level)}</span>
        <span class="check-time">Checked in ${formatTime(ts)}</span>
      </div>
      <button class="btn-uncheck" data-undo="${a.id}">Undo Check-In</button>
    </div>
  `;
}

function renderAllCard(a) {
  const ts = state.checkins[a.id];
  const isIn = !!ts;
  return `
    <div class="card ${isIn ? 'checked' : ''}">
      <div class="card-row">
        <div class="name">
          <span class="status-dot ${isIn ? 'in' : ''}"></span>
          ${escapeHtml(a.name)}
        </div>
        ${a.ticket != null ? `<span class="ticket">#${a.ticket}</span>` : ''}
      </div>
      <div class="meta">
        <span class="level-pill level-${cssClass(a.level)}">${escapeHtml(a.level)}</span>
      </div>
      ${isIn ? `
        <div class="checked-info">
          <span class="checked-badge"><span class="checkmark">✓</span> Checked in ${formatTime(ts)}</span>
          <button class="undo-btn" data-undo="${a.id}">Undo</button>
        </div>
      ` : ''}
    </div>
  `;
}

// ---------- Helpers ----------
const LEVEL_SLUG = {
  'First-time': 'first',
  'Beginner': 'beg',
  'Intermediate': 'int',
  'Advanced+': 'adv',
  'Other': 'other',
};
function cssClass(level) {
  return LEVEL_SLUG[level] || 'other';
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTime(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return sameDay ? `at ${t}` : `${d.toLocaleDateString()} ${t}`;
}

let toastTimer;
function showToast(msg) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

boot();
