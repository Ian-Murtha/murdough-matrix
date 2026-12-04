// The MurDough Matrix — Weather tab (with its location setting). Script order is set in index.html.

// ── Weather ──────────────────────────────────────────────────
// The location is a per-device setting (Settings → Weather location, saved in localStorage).
// The NWS grid URLs and nearest station IDs are cached with it, since they only change if the
// location does. The last good result is cached too, so the tab paints instantly and still
// shows something (clearly labelled) when NWS is slow or the phone is offline.
const WX_DEFAULT_LOC  = { zip:'19145', lat:39.9106, lon:-75.1802, label:'Philadelphia, PA — 19145' };
const WX_LOC_KEY      = 'mmx_wx_location';
const WX_CACHE_KEY    = 'mmx_wx_cache';
const WX_USE_CACHE_MS = 12 * 60 * 60 * 1000;   // don't show a cached result older than this
let wxLoc  = readWxLoc();
let wxSeq  = 0;       // bumped per load; a superseded load discards its result
let wxBusy = false;

const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cToF    = c => Math.round(c * 9 / 5 + 32);

function readWxLoc() {
  try {
    const o = JSON.parse(localStorage.getItem(WX_LOC_KEY) || 'null');
    if (o && Number.isFinite(o.lat) && Number.isFinite(o.lon) && typeof o.label === 'string') return o;
  } catch (e) {}
  return { ...WX_DEFAULT_LOC };
}
function saveWxLoc() { try { localStorage.setItem(WX_LOC_KEY, JSON.stringify(wxLoc)); } catch (e) {} }
const wxLocKey = (l = wxLoc) => l.lat.toFixed(4) + ',' + l.lon.toFixed(4);
function readWxCache() {
  try {
    const c = JSON.parse(localStorage.getItem(WX_CACHE_KEY) || 'null');
    if (c && c.key === wxLocKey() && c.data && Date.now() - c.fetchedAt < WX_USE_CACHE_MS) return c;
  } catch (e) {}
  return null;
}
// `loc` is the location the data was fetched for (not whatever wxLoc is by the time the fetch ends).
function writeWxCache(data, loc = wxLoc) {
  try { localStorage.setItem(WX_CACHE_KEY, JSON.stringify({ key: wxLocKey(loc), fetchedAt: Date.now(), data })); } catch (e) {}
}

// fetch → JSON with a timeout and an HTTP status check (NWS returns JSON error bodies on 5xx).
async function wxJson(url, ms = 10000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
    return await res.json();
  } finally { clearTimeout(t); }
}

async function wxFetchGrid(lat, lon) {
  const p = (await wxJson(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`)).properties;
  if (!p?.forecast || !p?.forecastHourly || !p?.observationStations) throw new Error('HTTP 404 no NWS grid');
  return { forecast: p.forecast, forecastHourly: p.forecastHourly, stationsUrl: p.observationStations, stationIds: null };
}
async function wxGetGrid(loc) {
  if (!loc.grid) { loc.grid = await wxFetchGrid(loc.lat, loc.lon); if (loc === wxLoc) saveWxLoc(); }
  return loc.grid;
}
async function wxGetStations(loc) {
  const grid = await wxGetGrid(loc);
  if (!grid.stationIds || !grid.stationIds.length) {
    const st = await wxJson(grid.stationsUrl);
    grid.stationIds = (st.features || []).slice(0, 3).map(f => f.id);
    if (grid.stationIds.length && loc === wxLoc) saveWxLoc();
  }
  return grid.stationIds;
}

// Nearest station with a fresh (< 3h) temperature reading wins; the next station is tried if
// one is offline or stale. Also returns the highest reading since local midnight.
async function wxObservations(stationIds, startIso) {
  for (const id of stationIds) {
    try {
      const [latest, list] = await Promise.all([
        wxJson(id + '/observations/latest'),
        wxJson(id + '/observations?limit=100&start=' + encodeURIComponent(startIso)).catch(() => null)
      ]);
      const o = latest?.properties;
      const t = o?.temperature?.value;
      const age = Date.now() - Date.parse(o?.timestamp);
      if (t == null || !(age < 3 * 60 * 60 * 1000)) continue;   // missing or stale (NaN fails too)
      let maxC = t;
      for (const f of (list?.features || [])) {
        const v = f.properties?.temperature?.value;
        if (v != null && v > maxC) maxC = v;
      }
      return { tempC: t, dewC: o.dewpoint?.value ?? null, maxC,
               windKmh: o.windSpeed?.value ?? null, windDeg: o.windDirection?.value ?? null, gustKmh: o.windGust?.value ?? null };
    } catch (e) { console.error('Observation fetch failed for', id, e); }
  }
  return null;
}

// Wind helpers. Station values are km/h and degrees; hourly forecast values are strings like "5 to 10 mph" and "NW".
const WX_COMPASS = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
const wxCompass = deg => WX_COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
const kmhToMph  = k => Math.round(k / 1.609344);
// "5 to 10 mph" -> "5-10", "10 mph" -> "10", anything else -> ''
function wxSpeedNum(str) {
  const m = /(\d+)(?:\s*to\s*(\d+))?/.exec(String(str || ''));
  return m ? (m[2] ? m[1] + '-' + m[2] : m[1]) : '';
}

// "2026-10-26T15:00:00-04:00" → { str:'-04:00', min:-240 }
function wxOffsetOf(ts) {
  const m = /([+-])(\d\d):(\d\d)$/.exec(ts);
  if (!m) return { str: 'Z', min: 0 };
  return { str: m[0], min: (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) };
}

// Fetch everything and reduce it to the small, render-ready object that is also cached.
async function wxBuild() {
  const loc = wxLoc;
  let hadCachedGrid = !!loc.grid;
  let grid = await wxGetGrid(loc);
  let fcData, hrData;
  try {
    [fcData, hrData] = await Promise.all([wxJson(grid.forecast), wxJson(grid.forecastHourly)]);
  } catch (e) {
    // Cached grid URLs can go stale if NWS remaps the grid: refetch them once and retry.
    if (!hadCachedGrid || !/^HTTP 4/.test(e.message)) throw e;
    loc.grid = null;
    grid = await wxGetGrid(loc);
    [fcData, hrData] = await Promise.all([wxJson(grid.forecast), wxJson(grid.forecastHourly)]);
  }
  const periods = fcData.properties?.periods;
  const hourly  = hrData.properties?.periods;
  if (!periods?.length || !hourly?.length) throw new Error('Empty forecast');
  const current = hourly[0];

  // "Today" means today at the forecast location, not on this device: derive the location's
  // wall-clock time from the UTC offset NWS attaches to its timestamps.
  const off    = wxOffsetOf(current.startTime);
  const locNow = new Date(Date.now() + off.min * 60000).toISOString();   // wall-clock digits at the location
  const today  = locNow.slice(0, 10);

  const stationIds = await wxGetStations(loc).catch(e => { console.error('Station list failed:', e); return []; });
  const obs = stationIds.length ? await wxObservations(stationIds, today + 'T00:00:00' + off.str) : null;

  // Current Temp / Dew Point: live station data, falling back to the hourly forecast per value.
  let tempF = current.temperature;
  let dewPoint = '—';
  if (obs) {
    tempF = cToF(obs.tempC);
    if (obs.dewC != null) dewPoint = cToF(obs.dewC) + '°F';
  }
  if (dewPoint === '—' && current.dewpoint?.value != null) dewPoint = cToF(current.dewpoint.value) + '°F';

  // Today's High: the forecast high from the first daytime period that starts today (matched by
  // date, not by name, since NWS calls it "Today" or "This Afternoon" depending on the hour).
  // NWS drops that period in the evening; then the highest station reading since local midnight
  // is used. If both exist, the larger wins, so the tile never shows less than has been observed.
  const todayDay = periods.find(p => p.isDaytime && p.startTime.slice(0, 10) === today);
  const fcHigh   = todayDay ? todayDay.temperature : null;
  const obsHigh  = obs ? cToF(obs.maxC) : null;
  const highVal  = (fcHigh != null && obsHigh != null) ? Math.max(fcHigh, obsHigh) : (fcHigh ?? obsHigh);
  const nightP   = periods.find(p => !p.isDaytime);

  // Wind tile: live station values, falling back to the hourly forecast per value; gusts are station-only.
  const fcSpd = wxSpeedNum(current.windSpeed);
  const wind = {
    speed: (obs && obs.windKmh != null) ? kmhToMph(obs.windKmh) + ' mph' : (fcSpd ? fcSpd + ' mph' : ''),
    dir:   (obs && obs.windDeg != null) ? wxCompass(obs.windDeg) : (current.windDirection || ''),
    gust:  (obs && obs.gustKmh != null && kmhToMph(obs.gustKmh) > 0) ? kmhToMph(obs.gustKmh) : null
  };

  // Day/night pairs for the forecast list; a leading night period gets an empty day cell.
  const slim = p => ({ name: p.name, temperature: p.temperature, shortForecast: p.shortForecast });
  const rows = [];
  for (let i = 0; i < periods.length;) {
    const p = periods[i];
    if (p.isDaytime) {
      const n = periods[i + 1];
      if (n && !n.isDaytime) { rows.push([slim(p), slim(n)]); i += 2; }
      else { rows.push([slim(p), null]); i += 1; }
    } else { rows.push([null, slim(p)]); i += 1; }
  }

  return {
    tempF,
    dewPoint,
    high: highVal != null ? highVal + '°F' : '—',
    low:  nightP ? nightP.temperature + '°F' : '—',
    wind,
    next6: hourly.slice(0, 6).map(h => {
      const v = h.probabilityOfPrecipitation?.value;
      return { time: fmt12time(h.startTime.slice(0, 19).replace('T', ' ')), precip: v == null ? '—' : v + '%',
               wind: [wxSpeedNum(h.windSpeed), h.windDirection || ''].filter(Boolean).join(' ') };
    }),
    rows,
    updated: fmt12time(today + ' ' + locNow.slice(11, 19))   // fetch time, at the location
  };
}

function renderWeather(d, note) {
  // Cached results from before v3.15 have no wind fields: show "—" rather than throw.
  const w = (d && d.wind) || {};
  const windMain = [w.speed, w.dir].filter(Boolean).join(' ') || '—';
  const windText = windMain + (windMain !== '—' && w.gust != null ? ' · gusts ' + w.gust : '');
  const cell = p => p
    ? `<div class="forecast-cell"><div class="fc-label">${escHtml(p.name)}</div><div class="fc-temp">${escHtml(p.temperature)}°F</div><div class="fc-desc">${escHtml(p.shortForecast)}</div></div>`
    : '<div></div>';
  getEl('weather-content').innerHTML = `
    <div class="weather-grid">
      <div class="weather-cell"><div class="w-val">${escHtml(d.tempF)}°F</div><div class="w-lbl">Current Temp</div></div>
      <div class="weather-cell"><div class="w-val">${escHtml(d.dewPoint)}</div><div class="w-lbl">Dew Point</div></div>
      <div class="weather-cell"><div class="w-val">${escHtml(d.high)}</div><div class="w-lbl">Today's High</div></div>
      <div class="weather-cell"><div class="w-val">${escHtml(d.low)}</div><div class="w-lbl">Tonight's Low</div></div>
    </div>
    <div class="weather-cell wind-tile"><div class="w-val">${escHtml(windText)}</div><div class="w-lbl">Wind</div></div>
    <p class="section-label" style="margin-bottom:0.5rem">Precip chance &amp; wind (mph) — next 6 hours</p>
    <div class="precip-hours">
      ${d.next6.map(h => `<div class="precip-hour"><div class="ph-time">${escHtml(h.time)}</div><div class="ph-val">${escHtml(h.precip)}</div><div class="ph-wind">${escHtml(h.wind || '—')}</div></div>`).join('')}
    </div>
    <div class="weather-updated">${note ? escHtml(note) : 'Updated ' + escHtml(d.updated)}</div>
    <p class="section-label" style="margin-bottom:0.25rem">7-day forecast</p>
    ${d.rows.map(([day, night]) => `<div class="forecast-day-row">${cell(day)}${cell(night)}</div>`).join('')}`;
}

// opts.force: ↻ button, always refetch. opts.auto: timer / return-to-app, refetch only if the data
// is over 15 min old. Plain call (tab switch): refetch if over 2 min old. Cached data is shown
// immediately in every case.
async function loadWeather(opts = {}) {
  if (opts.auto && wxBusy) return;
  const seq = ++wxSeq;
  wxBusy = true;
  const btn = getEl('wx-refresh');
  btn.disabled = true;
  getEl('wx-location-label').textContent = wxLoc.label;
  const el     = getEl('weather-content');
  const cached = readWxCache();
  const maxAge = opts.force ? 0 : opts.auto ? 15 * 60000 : 2 * 60000;
  const fresh  = cached && Date.now() - cached.fetchedAt < maxAge;
  if (cached) renderWeather(cached.data, fresh ? null : `Showing data from ${cached.data.updated} — refreshing…`);
  else el.innerHTML = '<div class="weather-error">Loading weather…</div>';
  if (fresh) { wxBusy = false; btn.disabled = false; return; }
  const loc = wxLoc;
  try {
    const data = await wxBuild();
    if (seq !== wxSeq) return;
    writeWxCache(data, loc);
    renderWeather(data);
  } catch (err) {
    if (seq !== wxSeq) return;
    console.error('Weather load failed:', err);
    if (cached) renderWeather(cached.data, `Couldn't refresh — showing data from ${cached.data.updated}`);
    else el.innerHTML = '<div class="weather-error">Could not load weather.<br>Check connection and tap ↻ to retry.</div>';
  } finally {
    if (seq === wxSeq) { wxBusy = false; btn.disabled = false; }
  }
}

// ── Weather location setting ─────────────────────────────────
function renderWxSettings() {
  getEl('wx-loc-status').textContent = 'Current: ' + wxLoc.label;
  getEl('wx-zip-input').placeholder  = wxLoc.zip || 'ZIP code';
  getEl('wx-reset-btn').disabled     = wxLoc.zip === WX_DEFAULT_LOC.zip;
}
async function wxZipLookup(zip) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch('https://api.zippopotam.us/us/' + zip, { signal: ctl.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const pl  = (await res.json()).places?.[0];
    const lat = Number(pl?.latitude), lon = Number(pl?.longitude);
    if (!pl || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return { zip, lat, lon, label: `${pl['place name']}, ${pl['state abbreviation']} — ${zip}` };
  } finally { clearTimeout(t); }
}
async function saveWxLocation() {
  const zip = getEl('wx-zip-input').value.trim();
  if (!/^\d{5}$/.test(zip)) { showToast('Enter a 5-digit US ZIP code'); return; }
  const btn = getEl('wx-save-btn');
  btn.disabled = true;
  try {
    const loc = await wxZipLookup(zip);
    if (!loc) { showToast('ZIP code not found'); return; }
    try { loc.grid = await wxFetchGrid(loc.lat, loc.lon); }
    catch (e) {
      console.error(e);
      showToast(/^HTTP 404/.test(e.message) ? 'NWS has no forecast for that ZIP' : 'Could not reach NWS — try again');
      return;
    }
    wxLoc = loc;
    saveWxLoc();
    wxLocationChanged();
    getEl('wx-zip-input').value = '';
    renderWxSettings();
    showToast('Weather location saved: ' + loc.label);
  } catch (e) {
    console.error(e);
    showToast('Could not look up ZIP — check connection');
  } finally { btn.disabled = false; }
}
// After the location changes: drop the cached result and abandon any load still running for the old
// location (its result must not be shown or cached), and free the Weather tab's busy state.
function wxLocationChanged() {
  lsDel(WX_CACHE_KEY);
  wxSeq++;
  wxBusy = false;
  const rb = getEl('wx-refresh');
  if (rb) rb.disabled = false;
}
function resetWxLocation() {
  wxLoc = { ...WX_DEFAULT_LOC };
  lsDel(WX_LOC_KEY);
  wxLocationChanged();
  renderWxSettings();
  showToast('Weather location reset');
}
