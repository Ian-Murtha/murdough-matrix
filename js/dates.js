// The MurDough Matrix — Dates tab. Script order is set in index.html.

// ── Dates (login-only list of upcoming dates) ─────────────────
// Table mmx_dates: id, title, date (YYYY-MM-DD), category, time_of_day (HH:MM:SS or null), notes,
// repeats_yearly, created_at. All date maths uses local date parts (never toISOString()).
let datesRows = [], datesReqId = 0, datesSaving = false, editingDate = null;
const DATES_UPCOMING_LIMIT = 20;
const DATES_PAGE = 1000;

const isLeapYear = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// Month/day in a given year; Feb 29 falls back to Feb 28 in a non-leap year.
function dateInYear(y, m, d) {
  if (m === 2 && d === 29 && !isLeapYear(y)) d = 28;
  return `${y}-${pad(m)}-${pad(d)}`;
}
// The date an entry is next shown on (or last was, for a one-off that has gone by).
function dateOccurrence(row, todayS) {
  const [y, m, d] = row.date.split('-').map(Number);
  if (!row.repeats_yearly) return row.date;
  let Y = Math.max(+todayS.slice(0, 4), y);
  let occ = dateInYear(Y, m, d);
  if (occ < todayS) occ = dateInYear(Y + 1, m, d);
  return occ;
}
function dayDiff(fromS, toS) {
  const a = fromS.split('-').map(Number), b = toS.split('-').map(Number);
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
}
function dateRelLabel(n) {
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
function fmtDateShort(s, todayS) {
  const [y, m, d] = s.split('-').map(Number);
  const opts = { weekday: 'short', month: 'short', day: 'numeric' };
  if (String(y) !== todayS.slice(0, 4)) opts.year = 'numeric';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
}
function fmtTimeOfDay(t) {   // 'HH:MM[:SS]' -> '3:30pm'
  if (!t) return '';
  const [hh, mm] = t.split(':'); const h = parseInt(hh, 10);
  return `${h % 12 || 12}:${mm}${h >= 12 ? 'pm' : 'am'}`;
}

function clearDatesState() {
  datesReqId++;
  datesRows = []; editingDate = null; datesSaving = false;
  getEl('dates-modal').classList.remove('open');
  getEl('dates-upcoming').innerHTML = '<div class="empty-state">Loading…</div>';
  getEl('dates-past').innerHTML = '';
  getEl('dates-past-summary').textContent = 'Past';
  getEl('dates-count').textContent = '—';
}

async function loadDates() {
  if (!authSession) return;
  const req = ++datesReqId;
  try {
    const rows = await fetchAll('mmx_dates?order=date.asc,id.asc', DATES_PAGE);
    if (req !== datesReqId) return;
    datesRows = rows;
    renderDates();
  } catch (err) {
    if (req !== datesReqId) return;
    console.error('loadDates failed:', err);
    datesRows = [];
    getEl('dates-count').textContent = '—';
    getEl('dates-past').innerHTML = '';
    getEl('dates-past-summary').textContent = 'Past';
    getEl('dates-upcoming').innerHTML = '<div class="empty-state">Could not load dates.<br>If this is new, the database table may not be set up yet.</div>';
  }
}

function dateRowHtml(row, occ, todayS) {
  const when = fmtDateShort(occ, todayS) + (row.time_of_day ? ' · ' + fmtTimeOfDay(row.time_of_day) : '');
  const sub = [row.category, row.repeats_yearly ? '↻ yearly' : '', row.notes].filter(Boolean).join(' · ');
  return `<button type="button" class="date-row" data-id="${Number(row.id)}">
    <div class="date-line1"><span class="date-when">${escapeHtml(when)}</span><span class="date-rel">${escapeHtml(dateRelLabel(dayDiff(todayS, occ)))}</span></div>
    <div class="date-title">${escapeHtml(row.title)}</div>
    ${sub ? `<div class="date-sub">${escapeHtml(sub)}</div>` : ''}
  </button>`;
}

function renderDates() {
  const todayS = dateStr();
  const items = datesRows.map(r => ({ row: r, occ: dateOccurrence(r, todayS) }));
  // Soonest first by date, then time (untimed first within a day), then id.
  const byTime = (a, b) => (a.row.time_of_day || '').localeCompare(b.row.time_of_day || '') || a.row.id - b.row.id;
  const upcoming = items.filter(x => x.occ >= todayS)
    .sort((a, b) => a.occ.localeCompare(b.occ) || byTime(a, b))
    .slice(0, DATES_UPCOMING_LIMIT);
  const past = items.filter(x => x.occ < todayS)   // only one-offs can be here; most recent first
    .sort((a, b) => b.occ.localeCompare(a.occ) || byTime(b, a));
  getEl('dates-count').textContent = upcoming.length + (upcoming.length === 1 ? ' date' : ' dates');
  getEl('dates-upcoming').innerHTML = upcoming.length
    ? upcoming.map(x => dateRowHtml(x.row, x.occ, todayS)).join('')
    : '<div class="empty-state">No upcoming dates</div>';
  getEl('dates-past-summary').textContent = 'Past (' + past.length + ')';
  getEl('dates-past').innerHTML = past.length
    ? past.map(x => dateRowHtml(x.row, x.occ, todayS)).join('')
    : '<div class="empty-state">Nothing in the past</div>';
}

function openDatesModal(id) {
  const row = id == null ? null : datesRows.find(r => r.id === id);
  if (id != null && !row) return;
  editingDate = row;
  getEl('dates-modal-title').textContent = row ? 'Edit date' : 'Add date';
  getEl('dates-title').value    = row ? row.title : '';
  getEl('dates-date').value     = row ? row.date : dateStr();
  getEl('dates-category').value = row?.category || '';
  getEl('dates-time').value     = row?.time_of_day ? row.time_of_day.slice(0, 5) : '';
  getEl('dates-notes').value    = row?.notes || '';
  getEl('dates-yearly').checked = row ? !!row.repeats_yearly : false;
  getEl('dates-delete-btn').style.display = row ? '' : 'none';
  getEl('dates-modal').classList.add('open');
}
function closeDatesModal() { getEl('dates-modal').classList.remove('open'); editingDate = null; }

async function saveDate() {
  if (datesSaving) return;
  const title = getEl('dates-title').value.trim();
  const date  = getEl('dates-date').value;
  const time  = getEl('dates-time').value;
  if (!title) { showToast('Enter a title'); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T00:00:00'))) { showToast('Enter a valid date'); return; }
  const payload = {
    title, date,
    category: getEl('dates-category').value || null,
    time_of_day: /^\d{2}:\d{2}$/.test(time) ? time + ':00' : null,
    notes: getEl('dates-notes').value.trim() || null,
    repeats_yearly: getEl('dates-yearly').checked
  };
  datesSaving = true; getEl('dates-save-btn').disabled = true;
  try {
    if (editingDate) {
      // An RLS update that changes zero rows returns no error, so ask for the row back and check it.
      const out = await sbFetch(`mmx_dates?id=eq.${Number(editingDate.id)}`, { method:'PATCH', prefer:'return=representation', body:JSON.stringify(payload) });
      if (!out || !out.length) throw new Error('No row updated');
    } else {
      await sbFetch('mmx_dates', { method:'POST', prefer:'return=minimal', body:JSON.stringify(payload) });
    }
    const wasEdit = !!editingDate;
    closeDatesModal();
    await loadDates();
    showToast(wasEdit ? 'Date updated' : 'Date saved');
  } catch (err) { console.error('saveDate failed:', err); showToast('Could not save'); }
  finally { datesSaving = false; getEl('dates-save-btn').disabled = false; }
}

async function deleteDate() {
  if (!editingDate || datesSaving) return;
  if (!confirm('Delete this date?')) return;
  const id = Number(editingDate.id);
  datesSaving = true;
  try {
    const out = await sbFetch(`mmx_dates?id=eq.${id}`, { method:'DELETE', prefer:'return=representation' });
    if (!out || !out.length) throw new Error('No row deleted');
    datesReqId++;   // a load started before this delete must not bring the row back
    datesRows = datesRows.filter(r => r.id !== id);
    closeDatesModal(); renderDates(); showToast('Date deleted');
  } catch (err) { console.error('deleteDate failed:', err); showToast('Delete failed'); }
  finally { datesSaving = false; }
}

// Tap an entry (Upcoming or Past) to open it; ticking Birthday ticks "Repeats every year" by default.
['dates-upcoming', 'dates-past'].forEach(id => getEl(id).addEventListener('click', e => {
  const b = e.target.closest('.date-row'); if (b) openDatesModal(Number(b.dataset.id));
}));
getEl('dates-category').addEventListener('change', e => { if (e.target.value === 'Birthday') getEl('dates-yearly').checked = true; });
