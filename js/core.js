// The MurDough Matrix — Core: config, auth, helpers, tabs, Supabase, update. Loaded first. Script order is set in index.html.

// ── Config ───────────────────────────────────────────────────
const SB_URL         = 'https://bwazurshtrpqzatmkdkj.supabase.co';
const SB_KEY         = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ3YXp1cnNodHJwcXphdG1rZGtqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk5MjMwMTMsImV4cCI6MjA5NTQ5OTAxM30.GLp4TEQ8geyczhNXzH8ZX3QcnAq32GntTgitXWcagdY';
const BUCKET         = 'media';
const STREAM_CH      = 'webrtc-stream';
const MAX_STORAGE_MB = 1024;   // Supabase Free plan: 1 GB total storage (project-wide). Raise if the plan changes.
const MAX_FILE_MB    = 50;     // Supabase Free plan: global upload limit per file, cannot be raised on Free.

// ── Global state ─────────────────────────────────────────────
let supabaseClient = null;

function initSupabaseClient() {
  if (!supabaseClient) supabaseClient = window.supabase.createClient(SB_URL, SB_KEY);
}

// ── Auth ─────────────────────────────────────────────────────
async function initAuth() {
  initSupabaseClient();
  const { data } = await supabaseClient.auth.getSession();
  authSession = data?.session || null;
  supabaseClient.auth.onAuthStateChange((_event, session) => {
    const wasLoggedIn = !!authSession;
    authSession = session;
    if (wasLoggedIn && !authSession) { resetProtectedFrames(); clearMediaState(); clearBPState(); clearDatesState(); } // logged out: clear Tracker/Budget embeds and the gallery
    // If we just logged out while sitting on a now-inaccessible protected tab, jump away.
    if (wasLoggedIn && !authSession && PROTECTED_TABS.includes(activeTab)) {
      switchTab(tabOrder.find(n => !hiddenTabs.includes(n) && !PROTECTED_TABS.includes(n)) || 'baby');
    } else {
      renderTabs();
    }
    if (activeTab === 'settings') renderSettingsAuthState();
  });
  renderTabs();
}

async function doLogin() {
  const email = getEl('login-email').value.trim();
  const password = getEl('login-password').value;
  const errEl = getEl('login-error');
  errEl.style.display = 'none';
  if (!email || !password) { errEl.textContent = 'Enter email and password.'; errEl.style.display = 'block'; return; }
  const btn = getEl('login-btn');
  if (btn.disabled) return;   // a login is already in flight (double-tap / Enter + tap)
  btn.disabled = true;
  try {
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) { errEl.textContent = error.message; errEl.style.display = 'block'; return; }
    getEl('login-password').value = '';
    renderSettingsAuthState();
    renderTabs();
  } catch (err) { errEl.textContent = 'Login failed. Try again.'; errEl.style.display = 'block'; }
  finally { btn.disabled = false; }
}

async function doLogout() {
  try { await supabaseClient.auth.signOut(); } catch (err) {}
  // onAuthStateChange handles the tab redirect + re-render.
}

function renderSettingsAuthState() {
  const loggedIn = !!authSession;
  getEl('settings-login-card').style.display      = loggedIn ? 'none'  : 'block';
  getEl('settings-logged-in-card').style.display   = loggedIn ? 'block' : 'none';
  getEl('settings-protected-content').style.display = loggedIn ? 'block' : 'none';
  if (loggedIn) getEl('settings-logged-in-email').textContent = 'Logged in as ' + authSession.user.email;
}

// ── Baby tab v2 state ────────────────────────────────────────
// Old mmx_baby table and its fields are left untouched — this tab writes feedings to
// mmx_baby_log2 (midnight-to-midnight). Old pumped/tummy rows, mmx_baby_d3 and the old
// feed_type values stay in the database, unused (v3.14).
let babyLog2 = [];          // today's mmx_baby_log2 rows
let editingEntry2 = null;    // row currently open in entry2-edit-modal
const DEFAULT_ML_GOAL = 720;  // used for any day with no logged goal
const BABY_NAME  = 'Isla';
const BIRTH_DATE = new Date('2026-05-20T00:00:00');
const FEED_WARN_HOURS = 2;    // Last Feeding timer turns amber once this many hours have passed
let mlGoal = DEFAULT_ML_GOAL; // shared daily feeding goal, loaded from mmx_baby_goal
let lastSeenDate = '';       // detects the calendar day changing while the app stays open
let logBusy = false;         // guards double-taps on the logging buttons
let noteSaveTimer = null, noteEditing = false;
let lastFeedingTs = null;    // ts string of the most recent feeding (any day), or null

// ── State ─────────────────────────────────────────────────────
let allBP = [], chartBP = null, bpReqId = 0;
const BP_SYS_MIN = 50, BP_SYS_MAX = 300, BP_DIA_MIN = 30, BP_DIA_MAX = 200;   // whole numbers only
const BP_VIEW_LIMIT = 200;    // most readings the 7-day list loads; a full page shows as "200+"
const BP_EXPORT_PAGE = 1000;  // rows per request when exporting the CSV
let bpExporting = false;

// ── Helpers ──────────────────────────────────────────────────
const getEl = id => document.getElementById(id);
const pad   = n  => String(n).padStart(2, '0');

// localStorage can throw (private mode, blocked site data) or hold junk; these never do.
function lsGet(k)    { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function lsDel(k)    { try { localStorage.removeItem(k); } catch (e) {} }
function lsGetArray(k) {
  try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : null; }
  catch (e) { return null; }
}

// Local-time date/timestamp strings. ts values are stored in local time, so
// anything compared against them must be built from local components too
// (never toISOString(), which is UTC).
function dateStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}
function tsStr(d = new Date()) {
  return `${dateStr(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function nowTs() { return tsStr(); }
function sevenDayCutoff() { return tsStr(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)); }
function fmt12time(tsStr) {
  const [hh, mm] = tsStr.split(' ')[1].split(':');
  const h = parseInt(hh);
  return `${h%12||12}:${mm}${h>=12?'pm':'am'}`;
}
function fmt12full(tsStr) {
  const [dp, tp] = tsStr.split(' '); const [,mo,dy] = dp.split('-'); const [hh,mm] = tp.split(':');
  const h = parseInt(hh);
  return `${mo}/${dy} ${h%12||12}:${mm}${h>=12?'pm':'am'}`;
}
function vibrate()     { if (navigator.vibrate) navigator.vibrate(40); }

let toastTimer = null;
// Optional action = { label, fn } adds a tappable button (e.g. Undo) and keeps the toast up longer.
function showToast(msg, action) {
  const t = getEl('toast'); t.textContent = msg;
  t.classList.toggle('has-action', !!action);
  if (action) {
    const b = document.createElement('button');
    b.className = 'toast-action'; b.textContent = action.label;
    b.onclick = () => { t.classList.remove('show'); clearTimeout(toastTimer); action.fn(); };
    t.appendChild(b);
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 5000 : 2200);
}

// ── Tab order & visibility (managed in Settings) ──────────────
const DEFAULT_TAB_ORDER = ['baby','bp','dates','media','commbadge','tracker','budget','weather','settings'];
const TAB_LABELS = { baby:'Baby', bp:'BP', dates:'Dates', media:'Media', commbadge:'Video', tracker:'Tracker', budget:'Budget', weather:'Weather', settings:'Settings' };
const LOAD_FNS   = { baby: () => refreshBaby(), weather: () => loadWeather(), bp: () => loadBP(), dates: () => loadDates(), media: () => loadMedia(), commbadge: () => { if (!ensureFrameLoaded('commbadge-frame', syncCommBadgeSettings)) syncCommBadgeSettings(); watchVideoFrame(); }, tracker: () => ensureFrameLoaded('tracker-frame'), budget: () => ensureFrameLoaded('budget-frame'), settings: () => loadSettings() };

// Tabs that require a logged-in Supabase Auth session. Everything else is public.
const PROTECTED_TABS = ['bp', 'dates', 'media', 'budget', 'tracker'];
let authSession = null; // Supabase Auth session, or null when logged out

let tabOrder = lsGetArray('mmx_tab_order') || [...DEFAULT_TAB_ORDER];
// Reconcile with defaults: drop unknown names (removed tabs) and duplicates, then append any new tabs
// that aren't in a device's already-saved order, so new tabs always appear without resetting the order.
tabOrder = tabOrder.filter((name, i) => DEFAULT_TAB_ORDER.includes(name) && tabOrder.indexOf(name) === i);
DEFAULT_TAB_ORDER.forEach(name => {
  if (tabOrder.includes(name)) return;
  const si = tabOrder.indexOf('settings');            // a new tab goes before Settings, which stays last
  if (si >= 0) tabOrder.splice(si, 0, name); else tabOrder.push(name);
});

// Hidden tabs — per-device, via checkboxes in Settings. 'settings' can never be hidden.
let hiddenTabs = (lsGetArray('mmx_hidden_tabs') || []).filter(n => n !== 'settings' && DEFAULT_TAB_ORDER.includes(n));
function saveHiddenTabs() { lsSet('mmx_hidden_tabs', JSON.stringify(hiddenTabs)); }

let activeTab    = 'baby';

function saveTabOrder() { lsSet('mmx_tab_order', JSON.stringify(tabOrder)); }
saveTabOrder();   // persist the reconciled order

// Embedded iframes (CommBadge, Tracker, Budget) load lazily: their URL sits in data-src and is
// only applied the first time their tab is opened. After that the src is left alone, so the
// embedded app keeps its state when switching tabs. Returns true if this call started the load.
function ensureFrameLoaded(id, onLoad) {
  const frame = getEl(id);
  if (!frame || frame.getAttribute('src') || !frame.dataset.src) return false;
  if (onLoad) frame.addEventListener('load', onLoad, { once: true });
  frame.setAttribute('src', frame.dataset.src);
  return true;
}

// Video tab: an iframe gives no error event, so show a notice if CommBadge has not finished
// loading after VIDEO_LOAD_TIMEOUT_MS or the device is offline. Hidden again on the frame's load.
const VIDEO_LOAD_TIMEOUT_MS = 10000;
let videoLoaded = false, videoTimer = null;
function setVideoNotice(show) { const n = getEl('commbadge-notice'); if (n) n.hidden = !show; }
function watchVideoFrame() {
  const frame = getEl('commbadge-frame');
  if (!frame || videoLoaded || !frame.getAttribute('src')) return;
  if (!navigator.onLine) { setVideoNotice(true); return; }
  if (videoTimer) return;
  videoTimer = setTimeout(() => { videoTimer = null; if (!videoLoaded) setVideoNotice(true); }, VIDEO_LOAD_TIMEOUT_MS);
}
(function initVideoNotice() {
  const frame = getEl('commbadge-frame');
  if (!frame) return;
  frame.addEventListener('load', () => {
    if (!frame.getAttribute('src')) return;
    if (!navigator.onLine) { setVideoNotice(true); return; }   // browsers fire load for their own offline error page
    videoLoaded = true; clearTimeout(videoTimer); videoTimer = null; setVideoNotice(false);
  });
  window.addEventListener('offline', () => { if (!videoLoaded && frame.getAttribute('src')) setVideoNotice(true); });
  getEl('commbadge-reload').addEventListener('click', () => {
    videoLoaded = false; clearTimeout(videoTimer); videoTimer = null; setVideoNotice(false);
    frame.setAttribute('src', frame.dataset.src);   // real re-request
    watchVideoFrame();
  });
})();

// On logout, drop anything the login-only embeds (Tracker, Budget) had loaded. Each frame is
// swapped for a fresh copy with no src, which discards the loaded page and its history; the next
// open (after logging back in) loads it from scratch via ensureFrameLoaded.
function resetProtectedFrames() {
  ['tracker-frame', 'budget-frame'].forEach(id => {
    const frame = getEl(id);
    if (!frame || !frame.getAttribute('src')) return;
    const fresh = frame.cloneNode(false);
    fresh.removeAttribute('src');
    frame.replaceWith(fresh);
  });
}

// Send lightweight settings (currently just selected camera, if MMX has one) into the
// CommBadge iframe once it's ready. Harmless if CommBadge ignores or hasn't loaded yet.
function syncCommBadgeSettings() {
  const frame = getEl('commbadge-frame');
  if (!frame || !frame.contentWindow) return;
  const cam = lsGet('mmx_camera');
  frame.contentWindow.postMessage({ source:'commbadge-host', type:'settings', selectedCamera: cam || undefined }, 'https://ian-murtha.github.io');
}


function renderTabs() {
  const container = getEl('tabs-container');
  const prevScroll = container.scrollLeft;   // the rebuild below resets it, so keep it
  container.innerHTML = '';
  const visible = tabOrder.filter(name => !hiddenTabs.includes(name) && (!PROTECTED_TABS.includes(name) || authSession));
  visible.forEach(name => {
    const btn = document.createElement('button');
    btn.className = 'tab' + (name === activeTab ? ' active' : '');
    btn.textContent = TAB_LABELS[name];
    btn.dataset.name = name;
    btn.addEventListener('click', () => switchTab(name));
    container.appendChild(btn);
  });
  container.scrollLeft = prevScroll;
  // Keep the active tab visible (clear of the edge fades) if it is off-screen.
  const a = container.querySelector('.tab.active');
  if (a) {
    const cr = container.getBoundingClientRect(), ar = a.getBoundingClientRect(), m = 28;
    if (ar.left < cr.left + m) container.scrollLeft -= (cr.left + m) - ar.left;
    else if (ar.right > cr.right - m) container.scrollLeft += ar.right - (cr.right - m);
  }
  updateTabFades();
}

// Edge fades show only on a side that has more tabs hidden past it.
function updateTabFades() {
  const c = getEl('tabs-container'), w = getEl('tabs-wrap');
  if (!c || !w) return;
  w.classList.toggle('fade-l', c.scrollLeft > 2);
  w.classList.toggle('fade-r', c.scrollLeft + c.clientWidth < c.scrollWidth - 2);
}
getEl('tabs-container').addEventListener('scroll', updateTabFades, { passive: true });
window.addEventListener('resize', updateTabFades);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(updateTabFades);

function renderTabVisibilityList() {
  const el = getEl('tab-visibility-list');
  el.innerHTML = tabOrder.map((name, i) => {
    const locked = name === 'settings';
    const checked = locked || !hiddenTabs.includes(name);
    const label = TAB_LABELS[name];
    return `<div class="tab-visibility-row${locked ? ' locked' : ''}">
      <label for="tabvis-${name}">${label}</label>
      <button class="tab-move" id="tabmv-${name}-up" aria-label="Move ${label} earlier" ${i === 0 ? 'disabled' : ''} onclick="moveTab('${name}', -1)">▲</button>
      <button class="tab-move" id="tabmv-${name}-down" aria-label="Move ${label} later" ${i === tabOrder.length - 1 ? 'disabled' : ''} onclick="moveTab('${name}', 1)">▼</button>
      <input type="checkbox" id="tabvis-${name}" ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''} aria-label="Show ${label}" onchange="toggleTabHidden('${name}', !this.checked)">
    </div>`;
  }).join('');
  const isDefault = tabOrder.join() === DEFAULT_TAB_ORDER.join() && !hiddenTabs.length;
  getEl('tab-reset-btn').disabled = isDefault;
}

// Swap a tab with its neighbour in the saved order (dir -1 = earlier/left, +1 = later/right).
function moveTab(name, dir) {
  const i = tabOrder.indexOf(name), j = i + dir;
  if (i < 0 || j < 0 || j >= tabOrder.length) return;
  [tabOrder[i], tabOrder[j]] = [tabOrder[j], tabOrder[i]];
  saveTabOrder();
  renderTabs();
  renderTabVisibilityList();
  // Keep focus on the button just used (or its twin when it has hit the end of the list).
  const main = getEl(`tabmv-${name}-${dir < 0 ? 'up' : 'down'}`);
  const twin = getEl(`tabmv-${name}-${dir < 0 ? 'down' : 'up'}`);
  (main && !main.disabled ? main : twin)?.focus();
}

function toggleTabHidden(name, hide) {
  if (name === 'settings') return; // Settings can never be hidden
  if (hide) { if (!hiddenTabs.includes(name)) hiddenTabs.push(name); }
  else { hiddenTabs = hiddenTabs.filter(n => n !== name); }
  saveHiddenTabs();
  renderTabs();
  renderTabVisibilityList();   // refreshes the Reset button's enabled state
}

function resetTabs() {
  tabOrder = [...DEFAULT_TAB_ORDER];
  hiddenTabs = [];
  saveTabOrder();
  saveHiddenTabs();
  renderTabs();
  renderTabVisibilityList();
  showToast('Tab order reset');
}

function switchTab(name) {
  if (PROTECTED_TABS.includes(name) && !authSession) {
    name = tabOrder.find(n => !hiddenTabs.includes(n) && !PROTECTED_TABS.includes(n)) || 'baby';
  }
  activeTab = name;
  renderTabs();
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  getEl('panel-'+name).classList.add('active');
  getEl('main-content').classList.toggle('wide-tab', name === 'tracker');
  if (LOAD_FNS[name]) LOAD_FNS[name]();
}

// ── Supabase REST ────────────────────────────────────────────
async function sbFetch(path, options={}) {
  // apikey identifies the project and must always be the anon key. Authorization determines
  // the request's role for RLS purposes: the user's own access token when logged in (so
  // auth.role() = 'authenticated' and auth.uid() resolves), otherwise the anon key itself
  // (role = 'anon', which is what public "Allow all" tables already expect).
  const token = authSession?.access_token || SB_KEY;
  const res = await fetch(SB_URL+'/rest/v1/'+path, {
    ...options,
    headers: { 'apikey':SB_KEY, 'Authorization':'Bearer '+token, 'Content-Type':'application/json', 'Prefer':options.prefer||'', ...(options.headers||{}) }
  });
  if (!res.ok) throw new Error(await res.text());
  const text = await res.text(); return text ? JSON.parse(text) : null;
}

// ── Supabase Storage fetch helper ────────────────────────────
async function storageFetch(path, options={}) {
  const token = authSession?.access_token || SB_KEY;
  const res = await fetch(SB_URL+'/storage/v1/'+path, {
    ...options,
    headers: { 'apikey':SB_KEY, 'Authorization':'Bearer '+token, ...(options.headers||{}) }
  });
  if (!res.ok) throw Object.assign(new Error(await res.text()), { status: res.status });
  return res;
}

// ── Update ────────────────────────────────────────────────────
// Asks the server which version is live (bypassing every cache). Returns the version string, or null
// if the server can't be reached or the answer isn't recognisable.
async function fetchLiveVersion() {
  try {
    const res = await fetch('index.html?v=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return null;
    const m = (await res.text()).match(/const APP_VERSION\s*=\s*'([^']+)'/);
    return m ? m[1] : null;
  } catch (e) { return null; }
}

// Drops the service worker and every cache, then reloads so the next load fetches everything fresh.
// Only called once the server has been reached, so the reload can't land on an empty cache offline.
async function applyUpdate() {
  lsSet('mmx_return_tab', 'settings');
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
    await Promise.all((await caches.keys()).map(k => caches.delete(k)));
  } catch (e) { console.error('applyUpdate cleanup failed:', e); }
  window.location.reload();
}

async function checkForUpdate() {
  const btn = getEl('update-btn');
  if (btn.disabled) return;
  btn.disabled = true;
  showToast('Checking for update…');
  try {
    const live = await fetchLiveVersion();
    if (!live) { showToast("Can't reach the server — try again online"); return; }
    if (live === APP_VERSION) {
      showToast('Up to date (' + APP_VERSION + ')');
      if (swReg) swReg.update().catch(() => {});
      return;
    }
    showToast('Updating to ' + live + '…');
    await applyUpdate();
  } finally { btn.disabled = false; }
}

// Clears all cached files even when the version matches (for a device that seems stuck). Needs two
// taps within 5 seconds, and the server must be reachable, so it can't strand an offline phone.
let forceArmedAt = 0;
async function forceFullRefresh() {
  const btn = getEl('force-btn');
  if (btn.disabled) return;
  if (Date.now() - forceArmedAt > 5000) {
    forceArmedAt = Date.now();
    showToast('Tap again to clear cached files and reload');
    return;
  }
  forceArmedAt = 0;
  btn.disabled = true;
  try {
    if (!(await fetchLiveVersion())) { showToast("Can't reach the server — try again online"); return; }
    showToast('Clearing cached files…');
    await applyUpdate();
  } finally { btn.disabled = false; }
}
