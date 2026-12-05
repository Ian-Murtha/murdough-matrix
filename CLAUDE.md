## Codebase map

The main app is a static PWA served from GitHub Pages under `/murdough-matrix/`.

- `index.html`: all markup (one `.panel` per tab plus modals), the CDN scripts (Chart.js, supabase-js, xlsx-js-style), the inline `APP_VERSION`, and the CSS/JS includes.
- `js/core.js`: config, auth, shared helpers, tab order and visibility (`DEFAULT_TAB_ORDER`, `TAB_LABELS`, `LOAD_FNS`, `PROTECTED_TABS`, `switchTab`), Supabase REST and Storage helpers, update check.
- `js/baby.js`, `js/bp.js`, `js/dates.js`, `js/media.js` (with upload and lightbox), `js/weather.js` (with its location setting), `js/settings.js` (with Excel export): one file per tab.
- `js/init.js`: `init()`, timers, visibility handling and service-worker registration. Loaded last.
- `css/core.css`: variables, layout, tabs, inputs, buttons, lists, modal, toast. `css/<tab>.css` holds each tab's own styles.
- The Video (CommBadge), Tracker and Budget tabs are iframes. `tracker/` is a separate Vite/React app.
- `sw.js`: offline cache. `manifest.json`: PWA manifest. `.github/workflows/pages.yml`: builds `tracker/` and deploys the site on push to `main`.

Rules:
- **Script load order:** `core.js` → tab files → `init.js`. These are plain classic scripts sharing globals. Don't use ES modules, because the inline `onclick` handlers need globals. Code that runs at load time may only use things from `core.js` or its own file.
- **Version bump:** every app change bumps `APP_VERSION` in `index.html` and `CACHE` in `sw.js` together. `APP_VERSION` must stay inline in `index.html`, because the update check reads it from there.
- **New file:** add it to the `<link>`/`<script>` tags in `index.html` (keep the order) and to `ASSETS` in `sw.js`. A new top-level folder also needs a copy step in `pages.yml`.
- **New tab:** also add it to `DEFAULT_TAB_ORDER`, `TAB_LABELS` and `LOAD_FNS` in `core.js`. Add it to `PROTECTED_TABS` too if it's login-only.
- **Testing:** the main app has no automated tests. I run a Functional Test after each update.

# Working Agreement

We work in two phases. Never mix them.

## Discuss (default)

- Do NOT write, edit, or delete any files during discussion.
- When I describe a feature or change, respond with options, trade-offs, risks, and questions. Read the existing code as needed so your suggestions fit it.
- Keep proposals concrete: which files or modules would change, and roughly how.
- Wait for me to decide. Do not assume agreement until I say so.
- If a request is ambiguous, ask before proposing.

## Build (only on command)

- Only start building when I say "build" (or a clear equivalent such as "build it" or "go ahead"). Build everything we agreed in this chat.
- First post a short recap (3–6 bullets) of what you are about to build, then go straight to building. Don't wait for confirmation.
- Follow the agreed approach exactly. If you find it won't work, stop and tell me instead of improvising.
- After each change: run the tests/linter if the project has them, then make one git commit for that change with a clear message.

## General

- Prefer small, focused changes. No unrelated refactors.
- Match the existing code style and conventions.
- When a build finishes, summarize what changed per change and flag anything I should review.
