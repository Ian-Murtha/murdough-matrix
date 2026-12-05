# Build Queue

## v4.0: Split index.html into a core JS/CSS file plus one file per tab
- **Status:** done
- **Goal:** Break the 2,530-line `index.html` into smaller, focused files (a core JS/CSS file plus one file per tab). Each change then touches less code, diffs are cleaner, and shared dependencies are explicit. Pure move: no behaviour changes.
- **Agreed approach:**
  - **Plain classic `<script src>` tags, no build step** (option 1). Functions stay global, so the existing inline `onclick` handlers keep working unchanged.
  - **JS split.** Each section moves as-is, with no logic changes:
    - `js/core.js`: Config (except `APP_VERSION`), global state, Auth, Baby v2 state / State, Helpers, Tab order & visibility (including `switchTab`, `LOAD_FNS`, `PROTECTED_TABS`), Supabase REST, Supabase Storage helper, Update.
    - `js/baby.js`: Baby tab v2, shared note, last feeding, feeding modal, edit/delete feeding, past 7 days review.
    - `js/bp.js`: BP.
    - `js/dates.js`: Dates.
    - `js/media.js`: Media, Upload, Lightbox.
    - `js/weather.js`: Weather, Weather location setting.
    - `js/settings.js`: Settings tab, Excel export.
    - `js/init.js`: `init()`, `refreshBaby()`, the `setInterval` timers, the `visibilitychange` listener, the `init()` call and service-worker registration. **Loaded last**, so every tab function is defined before anything runs.
    - If a section has top-level code that runs at load time and depends on something in a later file, adjust the order or the placement so it still runs after its dependencies. If that can't be done without changing logic, stop and report.
  - **CSS split.** `css/core.css` (variables, layout, tabs, shared components), plus `css/<tab>.css` for tabs with their own block of styles (for example Dates, Weather, BP, Media, Baby). Tiny or shared leftovers stay in core. Rule order must keep the current cascade.
  - **`index.html`** keeps all panel HTML, the CDN `<script>` tags and the `<head>` meta. It links the CSS files in `<head>`. It keeps **`const APP_VERSION = 'v4.0';` in a small inline `<script>`**, because `fetchLiveVersion()` regex-searches `index.html` for that exact line. It then loads `js/core.js` → the tab files → `js/init.js`.
  - **`sw.js`.** Bump `CACHE` to `murdough-matrix-v4.0`. Add every new `js/` and `css/` file to `ASSETS` so offline works. Give `/murdough-matrix/js/` and `/murdough-matrix/css/` requests the same **network-first** handling as `index.html`, so a phone can never pair new HTML with stale tab code.
  - **`.github/workflows/pages.yml`.** Copy `js/` and `css/` into `_site`.
  - **Version:** `v4.0` (in `APP_VERSION` and the `CACHE` name).
  - **Ruled out:**
    - ES modules: they would break the inline `onclick` handlers.
    - A Vite build for the main app: a rewrite, not a split.
    - Moving panel HTML out of `index.html`.
    - Moving `APP_VERSION` out of `index.html`.
    - Any refactor or behaviour change beyond the move.
- **Files likely touched:**
  - `index.html`, `sw.js`, `.github/workflows/pages.yml`
  - New: `js/core.js`, `js/baby.js`, `js/bp.js`, `js/dates.js`, `js/media.js`, `js/weather.js`, `js/settings.js`, `js/init.js`, `css/core.css`, `css/<tab>.css` (as needed)
- **Acceptance criteria:**
  - `index.html` contains only markup, CDN scripts, CSS `<link>`s, the inline `APP_VERSION = 'v4.0'` line and the ordered `<script src>` tags. No other inline JS or CSS remains.
  - The moved code matches the original apart from file placement and the version strings.
  - The app loads with no console errors, and every tab (logged in and logged out) works as in v3.16. Settings shows "The MurDough Matrix v4.0".
  - `sw.js` precaches all new files, serves `js/` and `css/` network-first, and uses cache `murdough-matrix-v4.0`.
  - The Pages workflow deploys `js/` and `css/`.
  - Functional Test extra checks (update path):
    1. On a phone on v3.16, tapping **Update** in Settings moves it to v4.0 and returns to Settings.
    2. After that, opening the app in airplane mode renders every tab.

## Add a short codebase map to CLAUDE.md
- **Status:** ready
- **Goal:** Let Claude go straight to the right file for each request, and not forget the cross-file rules (load order, version bump, new-file steps). This saves context on every request.
- **Agreed approach:**
  - Add a short `## Codebase map` section at the top of `CLAUDE.md`, above the Working Agreement. Aim for about 25 lines, with no long prose.
  - It covers:
    - **Files:** one line each for `index.html` (markup, CDN scripts, inline `APP_VERSION`, CSS/JS includes), `js/core.js`, each `js/<tab>.js`, `js/init.js`, `css/core.css` and `css/<tab>.css`, `sw.js`, `manifest.json`, `.github/workflows/pages.yml`, and `tracker/` (a separate Vite/React app built by the workflow). Note that the Video (CommBadge), Tracker and Budget tabs are iframes.
    - **Script load order:** `core.js` → tab files → `init.js` (last). Plain classic scripts with shared globals; no ES modules, because the inline `onclick` handlers rely on globals. Code that runs at load time may only use things from `core.js` or its own file.
    - **Version bump rule:** every app change bumps `APP_VERSION` (inline in `index.html`; it must stay there because the update check reads it from that file) and `CACHE` in `sw.js` together.
    - **Adding a new tab or file:** add it to the `<link>`/`<script>` tags in `index.html` (keeping the order), to `ASSETS` in `sw.js`, and, for a new top-level folder, to the copy step in `pages.yml`. A new tab also needs `DEFAULT_TAB_ORDER`, `TAB_LABELS`, `LOAD_FNS` and, if login-only, `PROTECTED_TABS` in `core.js`.
    - **Testing:** no automated tests for the main app; the user runs a Functional Test after each update.
  - The existing Working Agreement text stays unchanged.
  - No app version bump: `CLAUDE.md` is not deployed, and no app file changes.
  - **Ruled out:** automated smoke tests (only if hand-found breakages start happening); splitting files further.
- **Files likely touched:** `CLAUDE.md`
- **Acceptance criteria:**
  - `CLAUDE.md` starts with a `## Codebase map` section of about 25 lines that covers the files, load order, version bump rule, new-file/new-tab steps and testing note above.
  - Every file and identifier it names exists in the repo with that name.
  - The Working Agreement section is unchanged.
  - No other files are changed apart from `QUEUE.md`.
