// The MurDough Matrix — Baby tab. Script order is set in index.html.

// ── Baby tab v2 (midnight-to-midnight) ─────────────────────────
function todayDateStr() { return dateStr(); }
function todayStartTs() { return todayDateStr() + ' 00:00:00'; }

const WEEKDAY_NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
function formatDateHeader() {
  const d = new Date();
  const day = d.getDate();
  const suffix = (day%10===1&&day!==11) ? 'st' : (day%10===2&&day!==12) ? 'nd' : (day%10===3&&day!==13) ? 'rd' : 'th';
  return `${WEEKDAY_NAMES[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${day}${suffix}`;
}

// ── Shared note ──────────────────────────────────────────────
async function loadNote() {
  try {
    const rows = await sbFetch('mmx_note?order=id.desc&limit=1');
    const display = getEl('note-display'), input = getEl('note-input');
    if (rows && rows.length && rows[0].note?.trim()) {
      display.textContent = rows[0].note; display.classList.remove('empty');
      if (!noteEditing) input.value = rows[0].note;
    } else {
      display.textContent = 'No note yet'; display.classList.add('empty');
      if (!noteEditing) input.value = '';
    }
  } catch (err) { console.error('loadNote failed:', err); }
}

function toggleNoteEdit() {
  const display = getEl('note-display'), input = getEl('note-input'), btn = getEl('note-edit-btn');
  noteEditing = !noteEditing;
  if (noteEditing) {
    display.style.display = 'none'; input.style.display = 'block';
    input.value = display.classList.contains('empty') ? '' : display.textContent;
    input.focus(); btn.textContent = 'Save'; btn.style.color = 'var(--accent)'; btn.style.borderColor = 'var(--accent-border)';
    input.oninput = () => {
      if (noteSaveTimer) clearTimeout(noteSaveTimer);
      getEl('note-saving').textContent = '…';
      noteSaveTimer = setTimeout(() => saveNote(input.value.trim()), 1500);
    };
  } else {
    const text = input.value.trim();
    display.style.display = 'block'; input.style.display = 'none';
    if (text) { display.textContent = text; display.classList.remove('empty'); }
    else       { display.textContent = 'No note yet'; display.classList.add('empty'); }
    btn.textContent = 'Edit'; btn.style.color = ''; btn.style.borderColor = '';
    saveNote(text);
  }
}

async function saveNote(text) {
  try {
    const rows = await sbFetch('mmx_note?order=id.desc&limit=1');
    if (rows && rows.length) {
      await sbFetch(`mmx_note?id=eq.${rows[0].id}`, { method:'PATCH', prefer:'return=minimal', body:JSON.stringify({ note:text }) });
    } else {
      await sbFetch('mmx_note', { method:'POST', prefer:'return=minimal', body:JSON.stringify({ note:text }) });
    }
    getEl('note-saving').textContent = '✓';
    setTimeout(() => { getEl('note-saving').textContent = ''; }, 1500);
  } catch (err) { getEl('note-saving').textContent = ''; }
}

// ── Last Feeding with elapsed timer (not reset at midnight) ──
function formatLastEventTime(tsStr) {
  const datePart = tsStr.slice(0,10);
  const timeLabel = fmt12time(tsStr);
  if (datePart === todayDateStr()) return timeLabel;
  const y = new Date(); y.setDate(y.getDate()-1);
  const yestStr = dateStr(y);
  if (datePart === yestStr) return `Yesterday ${timeLabel}`;
  const [,m,d] = datePart.split('-');
  return `${parseInt(m)}/${parseInt(d)} ${timeLabel}`;
}

// Elapsed ms since a local-time 'YYYY-MM-DD HH:MM:SS' string, built from its local parts
// (never toISOString/Date.parse of the string, which would read it as UTC). Never negative.
function elapsedSinceTs(ts) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(ts || '');
  if (!m) return null;
  const then = new Date(+m[1], +m[2]-1, +m[3], +m[4], +m[5], +m[6]);
  return Math.max(0, Date.now() - then.getTime());
}
function formatElapsed(ms) {
  const mins = Math.floor(ms / 60000);
  const h = Math.floor(mins / 60), m = mins % 60;
  return (h > 0 ? `${h}h ${m}m` : `${m}m`) + ' ago';
}

// Redraws the Last Feeding row (time + running timer). Cheap; called after each load and every minute.
function renderLastFeeding() {
  const timeEl = getEl('last-feeding-time'), agoEl = getEl('last-feeding-ago');
  const ms = lastFeedingTs ? elapsedSinceTs(lastFeedingTs) : null;
  if (ms === null) { timeEl.textContent = '—'; agoEl.textContent = ''; agoEl.classList.remove('warn'); return; }
  timeEl.textContent = formatLastEventTime(lastFeedingTs);
  agoEl.textContent = ' · ' + formatElapsed(ms);
  agoEl.classList.toggle('warn', ms >= FEED_WARN_HOURS * 3600000);
}

async function loadLastEvents() {
  try {
    const feedRows = await sbFetch('mmx_baby_log2?kind=eq.feeding&order=ts.desc,id.desc&limit=1');
    lastFeedingTs = (feedRows && feedRows.length) ? feedRows[0].ts : null;
    renderLastFeeding();
  } catch (err) { console.error('loadLastEvents failed:', err); }
}

// Fetch every row for a path by paging, so nothing is silently cut off at a fixed limit.
// `path` must include a deterministic order= clause.
async function fetchAll(path, pageSize = 1000) {
  const out = [];
  for (let offset = 0; ; offset += pageSize) {
    const rows = await sbFetch(`${path}&limit=${pageSize}&offset=${offset}`);
    if (!rows || !rows.length) break;
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}

// One row per calendar day. Uses a single upsert when the table has a unique
// constraint on `date` (see the v3.8 SQL); otherwise falls back to read-then-write.
async function upsertByDate(table, date, fields) {
  try {
    await sbFetch(`${table}?on_conflict=date`, { method:'POST', prefer:'resolution=merge-duplicates,return=minimal', body:JSON.stringify({ date, ...fields }) });
    return;
  } catch (err) { console.warn(`upsert on ${table} failed, using fallback:`, err.message); }
  const rows = await sbFetch(`${table}?date=eq.${date}&order=id.asc&limit=1`);
  if (rows && rows.length) {
    await sbFetch(`${table}?id=eq.${rows[0].id}`, { method:'PATCH', prefer:'return=minimal', body:JSON.stringify(fields) });
  } else {
    await sbFetch(table, { method:'POST', prefer:'return=minimal', body:JSON.stringify({ date, ...fields }) });
  }
}

// Groups feeding rows by calendar day with a per-day total (mL).
function bucketByDate(rows) {
  const byDate = {};
  (rows||[]).forEach(r => {
    if (r.kind !== 'feeding') return;
    const d = r.ts.slice(0,10);
    const day = byDate[d] || (byDate[d] = { feedings:[], total:0 });
    day.feedings.push(r);
    day.total += parseFloat(r.amount) || 0;
  });
  return byDate;
}

// Returns a function date -> goal in effect that day: the most recent logged goal on or before
// that date (carried forward through days the app wasn't opened). Dates before the first
// logged goal use DEFAULT_ML_GOAL. With sinceDate, also fetches the one entry just before it
// so the first day in the range carries forward correctly.
async function loadGoalMap(sinceDate) {
  const q = sinceDate
    ? Promise.all([
        fetchAll(`mmx_baby_goal_log?date=gte.${sinceDate}&order=date.asc`),
        sbFetch(`mmx_baby_goal_log?date=lt.${sinceDate}&order=date.desc&limit=1`)
      ]).then(([inRange, before]) => (before || []).concat(inRange))
    : fetchAll('mmx_baby_goal_log?order=date.asc');
  const entries = (await q).filter(r => r.ml_goal != null).sort((a, b) => a.date < b.date ? -1 : 1);
  return d => {
    let goal = DEFAULT_ML_GOAL;
    for (const e of entries) { if (e.date <= d) goal = e.ml_goal; else break; }
    return goal;
  };
}

// Called every poll and when the app returns to the foreground. If the calendar day
// has changed while the app stayed open, refresh everything that is day-scoped.
function checkDayRollover() {
  const today = todayDateStr();
  if (lastSeenDate && lastSeenDate !== today) {
    lastSeenDate = today;
    updateBabyHeader();
    loadMlGoal(); // also logs the new day's goal
    loadBabyLog2();
  }
  lastSeenDate = today;
}

// Runs fn unless another logging action is already in flight (prevents double-tap duplicates).
async function guarded(fn) {
  if (logBusy) return;
  logBusy = true;
  try { await fn(); } finally { logBusy = false; }
}

async function loadBabyLog2() {
  try {
    const since = todayStartTs();
    const rows  = await sbFetch(`mmx_baby_log2?kind=eq.feeding&order=ts.desc&ts=gte.${encodeURIComponent(since)}&limit=500`);
    babyLog2 = rows || [];
    renderFeedingLog();
    renderBabyTotals();
    loadLastEvents(); // fire-and-forget — not scoped to today, doesn't block the main render
  } catch (err) {
    console.error('loadBabyLog2 failed:', err);
    getEl('feeding-log-body').innerHTML = '<div class="empty-state">Could not load</div>';
  }
}

// ── Feeding modal ──
function openFeedingModal() {
  getEl('feeding-amt').value = '';
  getEl('feeding-modal').classList.add('open');
}
function closeFeedingModal() { getEl('feeding-modal').classList.remove('open'); }

async function submitFeeding() {
  const amt = parseFloat(getEl('feeding-amt').value);
  if (isNaN(amt) || amt <= 0) { showToast('Enter a valid amount'); return; }
  await guarded(async () => {
    try {
      await sbFetch('mmx_baby_log2', { method:'POST', prefer:'return=minimal', body:JSON.stringify({ ts:nowTs(), kind:'feeding', amount:amt }) });
      vibrate(); closeFeedingModal(); await loadBabyLog2(); showToast('Feeding logged');
    } catch (err) { showToast('Error: '+err.message); }
  });
}

function renderFeedingLog() {
  const feedings = babyLog2.filter(r => r.kind==='feeding').slice().sort((a,b) => a.ts < b.ts ? 1 : -1);
  if (!feedings.length) { getEl('feeding-log-body').innerHTML = '<div class="empty-state">No feedings yet today</div>'; return; }
  getEl('feeding-log-body').innerHTML = feedings.map(row => `
    <div class="entry-row">
      <div class="entry-line1">
        <span class="entry-time">${fmt12time(row.ts)}</span>
        <span class="entry-notes"></span>
        <div class="entry-actions">
          <button class="act-btn edit" onclick="openEntry2Edit(${row.id})">edit</button>
          <button class="act-btn del"  onclick="deleteEntry2(${row.id})">✕</button>
        </div>
      </div>
      <div class="entry-line2">
        ${row.amount ? `<span class="entry-amount">${row.amount} mL</span>` : ''}
      </div>
    </div>`).join('');
}

function renderBabyTotals() {
  const feedings = babyLog2.filter(r => r.kind==='feeding');
  const mlTotal      = feedings.reduce((s,r) => s + (parseFloat(r.amount)||0), 0);
  getEl('baby-ml-total').textContent = `${Math.round(mlTotal)} / ${mlGoal}ml`;
  const pct = mlGoal > 0 ? Math.min(100, (mlTotal / mlGoal) * 100) : 0;
  getEl('baby-ml-fill').style.width = pct + '%';
}

// Records the mL goal actually in effect for a given calendar day, so exports
// can later show the true historical goal instead of whatever it is "now".
async function logDailyGoal(date, val) {
  try { await upsertByDate('mmx_baby_goal_log', date, { ml_goal:val }); }
  catch (err) { console.error('logDailyGoal failed:', err); }
}

// Reads the shared goal (it can be changed from another phone). Returns true if the read worked.
async function fetchMlGoal() {
  let ok = false;
  try {
    const rows = await sbFetch('mmx_baby_goal?order=id.asc&limit=1');
    if (rows && rows.length && rows[0].ml_goal) mlGoal = rows[0].ml_goal;
    ok = true;
  } catch (err) { console.error('fetchMlGoal failed:', err); }
  renderBabyTotals();
  return ok;
}

// Startup / day rollover: read the goal and record it as today's goal. If the read failed we don't
// log, so a fallback value is never written into the goal history.
async function loadMlGoal() {
  if (await fetchMlGoal()) logDailyGoal(todayDateStr(), mlGoal);
}

const ML_GOAL_MIN = 50, ML_GOAL_MAX = 3000;   // sanity bounds against typos (e.g. 72000)
let goalSaving = false;
async function saveMlGoal() {
  if (goalSaving) return;
  const raw = getEl('ml-goal-input').value.trim();
  if (!/^\d+$/.test(raw)) { showToast('Enter a whole number of mL'); return; }
  const val = Number(raw);
  if (val < ML_GOAL_MIN || val > ML_GOAL_MAX) { showToast(`Goal must be ${ML_GOAL_MIN}–${ML_GOAL_MAX} mL`); return; }
  goalSaving = true;
  getEl('ml-goal-save').disabled = true;
  try {
    const rows = await sbFetch('mmx_baby_goal?order=id.asc&limit=1');
    if (rows && rows.length) {
      await sbFetch(`mmx_baby_goal?id=eq.${rows[0].id}`, { method:'PATCH', prefer:'return=minimal', body:JSON.stringify({ ml_goal:val }) });
    } else {
      await sbFetch('mmx_baby_goal', { method:'POST', prefer:'return=minimal', body:JSON.stringify({ ml_goal:val }) });
    }
    mlGoal = val;
    renderBabyTotals();
    logDailyGoal(todayDateStr(), mlGoal);
    showToast('Goal saved');
  } catch (err) { showToast('Could not save goal'); }
  finally { goalSaving = false; getEl('ml-goal-save').disabled = false; }
}

// ── Edit / delete a feeding ──
function openEntry2Edit(id) {
  const row = babyLog2.find(r => r.id===id); if (!row) return;
  editingEntry2 = row;
  getEl('entry2-edit-time').value = row.ts.slice(11,16); // 'YYYY-MM-DD HH:MM:SS' -> 'HH:MM'
  getEl('entry2-edit-amt').value = row.amount || '';
  getEl('entry2-edit-modal').classList.add('open');
}
function closeEntry2Edit() { getEl('entry2-edit-modal').classList.remove('open'); editingEntry2 = null; }

async function saveEntry2Edit() {
  if (!editingEntry2) return;
  // Date is intentionally fixed to the entry's existing day — only the time can change,
  // since entries are always scoped to the day they were logged in this midnight-to-midnight model.
  const datePart = editingEntry2.ts.slice(0,10);
  const timeVal  = getEl('entry2-edit-time').value; // 'HH:MM'
  if (!/^\d{2}:\d{2}$/.test(timeVal)) { showToast('Enter a valid time'); return; }
  const amt = parseFloat(getEl('entry2-edit-amt').value);
  if (isNaN(amt) || amt <= 0) { showToast('Enter a valid amount'); return; }
  const payload  = { ts: `${datePart} ${timeVal}:00`, amount: amt };
  try {
    await sbFetch(`mmx_baby_log2?id=eq.${editingEntry2.id}`, { method:'PATCH', prefer:'return=minimal', body:JSON.stringify(payload) });
    closeEntry2Edit(); await loadBabyLog2(); showToast('Entry updated');
  } catch (err) { showToast('Update failed: '+err.message); }
}

async function deleteEntry2(id) {
  if (!confirm('Delete this feeding?')) return;
  try {
    await sbFetch(`mmx_baby_log2?id=eq.${id}`, { method:'DELETE', prefer:'return=minimal' });
    await loadBabyLog2(); showToast('Entry deleted');
  } catch (err) { showToast('Delete failed'); }
}

function deleteEntry2FromModal() {
  if (!editingEntry2) return;
  const id = editingEntry2.id;
  closeEntry2Edit();
  deleteEntry2(id);
}

// ── Past 7 days review ──
function toggleReviewPanel() {
  const panel = getEl('review-panel');
  const isOpen = panel.style.display !== 'none';
  if (isOpen) { panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  loadReviewData();
}

function sevenDayStartTs() {
  // Midnight, 6 days ago (local time) — combined with today gives exactly 7 calendar days.
  const d = new Date();
  d.setDate(d.getDate() - 6);
  return dateStr(d) + ' 00:00:00';
}

async function loadReviewData() {
  const tbody = getEl('review-table-body');
  tbody.innerHTML = '<tr><td colspan="3" style="color:var(--muted)">Loading…</td></tr>';
  try {
    const since = sevenDayStartTs();
    const sinceDate = since.slice(0,10);
    const [logRows, goalForDate] = await Promise.all([
      fetchAll(`mmx_baby_log2?kind=eq.feeding&ts=gte.${encodeURIComponent(since)}&order=ts.desc,id.desc`),
      loadGoalMap(sinceDate)
    ]);

    const byDate = bucketByDate(logRows);

    // Build the 7 date strings, today first
    const dates = [];
    for (let i=0; i<7; i++) {
      const d = new Date(); d.setDate(d.getDate()-i);
      dates.push(dateStr(d));
    }

    tbody.innerHTML = dates.map(dayStr => {
      const total = Math.round((byDate[dayStr] || { total:0 }).total);
      const diff = total - goalForDate(dayStr);
      const diffClass = diff < 0 ? 'diff-neg' : 'diff-pos';
      const diffLabel = diff > 0 ? `+${diff}` : `${diff}`;
      const [, m, dd] = dayStr.split('-');
      return `<tr>
        <td>${m}/${dd}</td>
        <td>${total}</td>
        <td class="${diffClass}">${diffLabel}</td>
      </tr>`;
    }).join('');
  } catch (err) {
    console.error('loadReviewData failed:', err);
    tbody.innerHTML = '<tr><td colspan="3" style="color:var(--muted)">Could not load</td></tr>';
  }
}

async function exportBPCSV() {
  if (bpExporting) return;
  bpExporting = true;
  const btn = getEl('bp-export-btn'); btn.disabled = true;
  try {
    const rows = await fetchAll('mmx_bp?order=ts.desc,id.desc', BP_EXPORT_PAGE);
    if (!rows.length) { showToast('No BP entries'); return; }
    downloadCSV([['Timestamp','Sys','Dia'],...rows.map(r=>[r.ts,r.sys,r.dia])], 'bp_log_'+dateStr()+'.csv');
  } catch (err) {
    console.error('exportBPCSV failed:', err);
    showToast('Export failed. Try again.');
  } finally { bpExporting = false; btn.disabled = false; }
}
function downloadCSV(lines, filename) {
  const csv  = lines.map(l=>l.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
  const url  = URL.createObjectURL(new Blob([csv], { type:'text/csv;charset=utf-8' }));
  const a    = document.createElement('a');
  a.href = url; a.download = filename; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);   // not immediately: some browsers need a moment to start the download
}

function computeAgeLabel() {
  const now = new Date();
  const totalDays = Math.floor((now - BIRTH_DATE) / (1000 * 60 * 60 * 24));
  if (totalDays < 0) return '';

  let label;
  if (totalDays < 30) {
    const weeks = Math.floor(totalDays / 7);
    const days  = totalDays % 7;
    label = weeks > 0
      ? `${weeks} week${weeks!==1?'s':''}, ${days} day${days!==1?'s':''}`
      : `${days} day${days!==1?'s':''}`;
  } else {
    let months = (now.getFullYear() - BIRTH_DATE.getFullYear()) * 12 + (now.getMonth() - BIRTH_DATE.getMonth());
    if (now.getDate() < BIRTH_DATE.getDate()) months--;
    if (months < 24) {
      const afterMonths = new Date(BIRTH_DATE);
      afterMonths.setMonth(afterMonths.getMonth() + months);
      const remDays = Math.floor((now - afterMonths) / (1000 * 60 * 60 * 24));
      const weeks   = Math.floor(remDays / 7);
      const days    = remDays % 7;
      const parts   = [`${months} month${months!==1?'s':''}`];
      if (weeks > 0) parts.push(`${weeks} week${weeks!==1?'s':''}`);
      if (days  > 0) parts.push(`${days} day${days!==1?'s':''}`);
      label = parts.join(', ');
    } else {
      const years  = Math.floor(months / 12);
      const remMon = months % 12;
      label = remMon > 0
        ? `${years} year${years!==1?'s':''}, ${remMon} month${remMon!==1?'s':''}`
        : `${years} year${years!==1?'s':''}`;
    }
  }
  return label;
}

function updateBabyHeader() {
  const ageLabel = computeAgeLabel();
  const header = getEl('baby-date-header');
  if (ageLabel) {
    header.innerHTML = `${formatDateHeader()}<br>${BABY_NAME} is<br>${ageLabel} old!`;
  } else {
    header.textContent = formatDateHeader();
  }
}
