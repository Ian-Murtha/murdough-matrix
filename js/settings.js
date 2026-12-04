// The MurDough Matrix — Settings tab (with Excel export). Script order is set in index.html.

// ── Excel export ──────────────────────────────────────────────
// e.g. "Isla Feeding Log - Oct 23 2026 3-45 PM ET.xlsx" (Eastern Time, no characters
// that are illegal in filenames).
function babyExportFilename() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone:'America/New_York', month:'short', day:'numeric', year:'numeric',
    hour:'numeric', minute:'2-digit', hour12:true
  }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return `${BABY_NAME} Feeding Log - ${parts.month} ${parts.day} ${parts.year} ${parts.hour}-${parts.minute} ${parts.dayPeriod} ET.xlsx`;
}

async function exportBabyXlsx() {
  if (typeof XLSX === 'undefined') { showToast('Excel library not loaded — check connection'); return; }
  try {
    const feedings = await fetchAll('mmx_baby_log2?kind=eq.feeding&order=ts.desc,id.desc');
    if (!feedings.length) { showToast('No feeding entries'); return; }

    // Goal actually in effect for each day; days with no logged value use DEFAULT_ML_GOAL.
    let goalForDate = () => DEFAULT_ML_GOAL;
    try { goalForDate = await loadGoalMap(); }
    catch (err) { console.error('loading goal log failed:', err); }

    // Most recent day first; entries within a day oldest first.
    const byDate = bucketByDate(feedings);
    const dates = Object.keys(byDate).sort().reverse();
    dates.forEach(d => byDate[d].feedings.sort((a,b) => a.ts < b.ts ? -1 : 1));

    const HEADER_FONT = { name:'Arial', bold:true, color:{ rgb:'FFFFFF' }, sz:11 };
    const HEADER_FILL = { patternType:'solid', fgColor:{ rgb:'4A6FA5' } };
    const HEADER_ALIGN = { horizontal:'center', vertical:'center' };
    const BODY_FONT = { name:'Arial', sz:11 };
    const THIN_BOTTOM_BORDER = { bottom:{ style:'thin', color:{ rgb:'D0D0D0' } } };
    const headerCell = v => ({ v, t:'s', s:{ font:HEADER_FONT, fill:HEADER_FILL, alignment:HEADER_ALIGN } });
    const bodyCell = (v, fill, align) => ({
      v, t: typeof v === 'number' ? 'n' : 's',
      s: { font:BODY_FONT, fill, border:THIN_BOTTOM_BORDER, alignment:{ horizontal: align||'left' } }
    });

    // ── Sheet 1: Feeding Log ──
    const feedRows = [[headerCell('Date'), headerCell('Time'), headerCell('Amount (mL)')]];
    dates.forEach(d => {
      byDate[d].feedings.forEach(r => {
        feedRows.push([
          bodyCell(d, null, 'left'),
          bodyCell(fmt12time(r.ts), null, 'left'),
          bodyCell(r.amount ? Math.round(parseFloat(r.amount)) : 0, null, 'center')
        ]);
      });
    });
    const ws1 = XLSX.utils.aoa_to_sheet(feedRows);
    ws1['!cols'] = [{ wch:12 }, { wch:10 }, { wch:14 }];

    // ── Sheet 2: Daily Summary ──
    const summaryRows = [[headerCell('Day'), headerCell('Day Total'), headerCell('Daily Goal (mL)')]];
    dates.forEach(d => {
      summaryRows.push([
        bodyCell(d, null, 'left'),
        { v: Math.round(byDate[d].total), t:'n', s: { font:{ name:'Arial', sz:11, bold:true }, border:THIN_BOTTOM_BORDER, alignment:{ horizontal:'center' } } },
        bodyCell(goalForDate(d), null, 'center')
      ]);
    });
    const ws2 = XLSX.utils.aoa_to_sheet(summaryRows);
    ws2['!cols'] = [{ wch:12 }, { wch:12 }, { wch:16 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws1, 'Feeding Log');
    XLSX.utils.book_append_sheet(wb, ws2, 'Daily Summary');
    XLSX.writeFile(wb, babyExportFilename());
  } catch (err) {
    console.error('exportBabyXlsx failed:', err);
    showToast('Export failed: ' + err.message);
  }
}

// ── Settings tab ─────────────────────────────────────────────
function loadSettings() {
  renderSettingsAuthState();
  renderWxSettings();
  renderTabVisibilityList();
  const goalEl = getEl('ml-goal-input');
  goalEl.value = mlGoal;
  // The goal may have been changed from another phone; pick that up unless the user is mid-edit.
  fetchMlGoal().then(() => { if (document.activeElement !== goalEl) goalEl.value = mlGoal; });
}

// Enter submits the field's form-like action (these inputs aren't in a <form>).
function bindEnterKey(id, fn) {
  getEl(id).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });
}
