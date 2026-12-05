// The MurDough Matrix — Startup, timers and service worker. Loaded last, after every tab file. Script order is set in index.html.

// ── Init ─────────────────────────────────────────────────────
async function init() {
  getEl('app-version').textContent = 'The MurDough Matrix ' + APP_VERSION;
  bindEnterKey('login-email', doLogin);
  bindEnterKey('login-password', doLogin);
  bindEnterKey('wx-zip-input', saveWxLocation);
  bindEnterKey('ml-goal-input', saveMlGoal);
  bindEnterKey('bp-sys', logBP);
  bindEnterKey('bp-dia', logBP);
  await initAuth();
  lastSeenDate = todayDateStr();
  updateBabyHeader();
  loadMlGoal(); // also logs today's goal, even when landing on another tab

  // Resolve which tab to land on: saved return-tab (after an update reload) takes
  // priority, otherwise the default 'baby' tab — falling back to the first visible
  // tab if the resolved choice has been hidden or is a protected tab we're not logged into.
  const returnTab = lsGet('mmx_return_tab');
  if (returnTab) lsDel('mmx_return_tab');
  let target = returnTab || 'baby';
  if (hiddenTabs.includes(target) || (PROTECTED_TABS.includes(target) && !authSession)) {
    target = tabOrder.find(n => !hiddenTabs.includes(n) && !PROTECTED_TABS.includes(n)) || target;
  }
  switchTab(target);
}

// Everything on the Baby tab that can change from another phone.
function refreshBaby() {
  checkDayRollover();
  fetchMlGoal();
  loadBabyLog2();
  loadNote();
}
// Poll only while the app is visible AND the Baby tab is showing. Switching back to the tab
// (LOAD_FNS.baby) or returning to the app refreshes immediately, so nothing looks stale.
setInterval(() => { if (!document.hidden && activeTab === 'baby') refreshBaby(); }, 30000);
// Last Feeding timer: recompute every minute while the Baby tab is showing (also redrawn on each reload above).
setInterval(() => { if (!document.hidden && activeTab === 'baby') renderLastFeeding(); }, 60000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (activeTab === 'baby') refreshBaby(); else checkDayRollover();
  if (activeTab === 'weather') loadWeather({ auto: true });
  if (swReg) swReg.update().catch(() => {});
});
// Weather: while the app sits open on the Weather tab, refresh once the data is over 15 min old.
setInterval(() => { if (!document.hidden && activeTab === 'weather') loadWeather({ auto: true }); }, 60000);
init();
// Ask the browser to check for a new sw.js hourly and whenever the app returns to the foreground
// (a timer inside the worker itself dies when the browser stops the idle worker).
let swReg = null;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    swReg = reg;
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch(()=>{});
}
