// The MurDough Matrix — BP tab. Script order is set in index.html.

// ── BP ────────────────────────────────────────────────────────
// Whole number within [min, max], or { err } with a plain message naming the field and range.
function parseBPField(raw, label, min, max) {
  const t = String(raw ?? '').trim();
  if (!t) return { err: `Enter ${label} (${min}–${max})` };
  if (!/^\d+$/.test(t)) return { err: `${label} must be a whole number (${min}–${max})` };
  const n = Number(t);
  if (n < min || n > max) return { err: `${label} must be ${min}–${max}` };
  return { n };
}

// Turns a failed save into plain words (sbFetch throws the raw server text; it is shared, so not changed).
function bpSaveError(err) {
  const msg = String((err && err.message) || '');
  if (/jwt|expired|\b401\b|not authenticated|invalid claim/i.test(msg)) return "Couldn't save. Log in again from Settings.";
  return "Couldn't save. Try again.";
}

async function logBP() {
  const btn = getEl('bp-btn');
  if (btn.disabled) return;   // a save is already in flight (double-tap / Enter + tap)
  const sysR = parseBPField(getEl('bp-sys').value, 'Sys', BP_SYS_MIN, BP_SYS_MAX);
  if (sysR.err) { showToast(sysR.err); return; }
  const diaR = parseBPField(getEl('bp-dia').value, 'Dia', BP_DIA_MIN, BP_DIA_MAX);
  if (diaR.err) { showToast(diaR.err); return; }
  const sys = sysR.n, dia = diaR.n;
  if (dia >= sys) { showToast('Dia must be lower than Sys'); return; }
  btn.disabled = true;
  try {
    await sbFetch('mmx_bp', { method:'POST', prefer:'return=minimal', body:JSON.stringify({ ts:nowTs(), sys, dia }) });
    vibrate(); getEl('bp-sys').value=''; getEl('bp-dia').value='';
    await loadBP(); showToast('BP reading logged');
  } catch (err) { console.error('logBP failed:', err); showToast(bpSaveError(err)); }
  finally { btn.disabled=false; }
}

// Only the newest request may draw: a slower, older response is dropped.
async function loadBP() {
  const mine = ++bpReqId;
  try {
    const since = sevenDayCutoff();
    const rows  = await sbFetch(`mmx_bp?order=ts.desc&ts=gte.${encodeURIComponent(since)}&limit=${BP_VIEW_LIMIT}`);
    if (mine !== bpReqId) return;
    allBP = rows||[]; renderBP(allBP); drawBPChart(allBP);
  } catch (err) {
    if (mine !== bpReqId) return;
    console.error('loadBP failed:', err); getEl('bp-body').innerHTML='<div class="empty-state">Could not load</div>';
  }
}

// The chart is a nice-to-have: an error here (or Chart.js not loaded) must never undo a good list.
function drawBPChart(rows) {
  try { if (typeof Chart === 'undefined') return; buildBPChart(rows); }
  catch (err) { console.error('BP chart failed:', err); }
}

// Logout: forget readings, chart and any load still in flight.
function clearBPState() {
  bpReqId++;
  allBP = [];
  if (chartBP) { try { chartBP.destroy(); } catch (e) {} chartBP = null; }
  getEl('bp-body').innerHTML = '<div class="empty-state">Loading…</div>';
  getEl('bp-count').textContent = '—';
}

function renderBP(rows) {
  const n = rows.length;
  getEl('bp-count').textContent = (n >= BP_VIEW_LIMIT ? BP_VIEW_LIMIT + '+' : n) + (n === 1 ? ' reading' : ' readings');
  if (!rows.length) { getEl('bp-body').innerHTML='<div class="empty-state">No readings in the past 7 days</div>'; return; }
  // Values are escaped; the id is forced numeric because it goes into an onclick.
  // Do not interpolate free-text row values into onclick attributes; use data-attributes + delegated listeners instead.
  getEl('bp-body').innerHTML = rows.map(row => `
    <div class="bp-reading">
      <span class="bp-time">${escapeHtml(fmt12full(row.ts))}</span>
      <span class="bp-values">${escapeHtml(row.sys)}/${escapeHtml(row.dia)}<span>mmHg</span></span>
      <button class="bp-del" aria-label="Delete reading" onclick="deleteBP(${Number(row.id)})">✕</button>
    </div>`).join('');
}

function buildBPChart(rows) {
  const rev = [...rows].reverse();
  if (chartBP) chartBP.destroy();
  // Colors are hardcoded hex rather than CSS variables because Chart.js cannot read CSS custom properties directly.
  // #f0a8a8 ≈ --danger (Sys line), #a8d8f0 ≈ --blue (Dia line). Update both here and in CSS if the palette changes.
  chartBP = new Chart(getEl('chart-bp'), {
    type:'line',
    data:{ labels:rev.map(r=>fmt12full(r.ts)), datasets:[
      { label:'Sys', data:rev.map(r=>r.sys), borderColor:'#f0a8a8', backgroundColor:'rgba(240,168,168,0.1)', tension:0.3, pointRadius:3 },
      { label:'Dia', data:rev.map(r=>r.dia), borderColor:'#a8d8f0', backgroundColor:'rgba(168,216,240,0.1)', tension:0.3, pointRadius:3 },
    ]},
    options:{ responsive:true, maintainAspectRatio:false,
      plugins:{ legend:{ labels:{ color:'#8d92a1', font:{ family:'DM Mono', size:11 }, boxWidth:10, padding:10 } } },
      scales:{
        x:{ ticks:{ color:'#8d92a1', font:{ family:'DM Mono', size:10 }, maxRotation:45 }, grid:{ color:'rgba(255,255,255,0.05)' } },
        y:{ ticks:{ color:'#8d92a1', font:{ family:'DM Mono', size:11 } }, grid:{ color:'rgba(255,255,255,0.05)' }, beginAtZero:false }
      }
    }
  });
}

async function deleteBP(id) {
  if (!confirm('Delete this reading?')) return;
  try {
    await sbFetch(`mmx_bp?id=eq.${id}`, { method:'DELETE', prefer:'return=minimal' });
    bpReqId++;   // a load started before this delete must not bring the row back
    allBP=allBP.filter(r=>r.id!==id); renderBP(allBP); drawBPChart(allBP); showToast('Reading deleted');
  } catch (err) { showToast('Delete failed'); }
}
