# CitadelOS WebOS (cloud edition) — agent notes

Static WebOS shell (root) + standalone apps + one Python serverless forwarder.
Cloud counterpart of the LOCAL desktop edition (`web_ui/` on `:9000` in the
parent iAc tree, not in this repo). Read `README.md` for the deployment/env
summary; trust code/config over prose when they conflict.

## Commands

Only Vite (^5.4) exists. No tests, lint, typecheck, or CI — do not invent them.

- `npm run dev` — Vite dev server serving the repo root as-is
  (`vite.config.js`: `appType:'mpa'`, `fs.strict:false`). This is the way to
  preview; ports default to 5173.
- `npm run build` / `preview` — ⚠ produces an **incomplete** `dist/`
  (only `index.html`, bundled `css/shell.css`, `manifest.json`): classic
  `<script src>` files are not bundled and `js/`, `apps/`, `assets/`, `sw.js`
  are not copied. A green build proves almost nothing — verify against `dev`.
- Verify JS/Python syntax the cheap way:
  `for f in js/*.js apps/*/*.js sw.js; do node --check "$f"; done`
  and `python3 -m py_compile api/webos_restfull_api.py`.
  (`node --check` misses cross-file `const` collisions — see traps below.)
- `curl` the dev server for route smoke tests (`/`, `/apps/<id>/index.html`).

## Layout & entrypoints

- `index.html` (root shell) loads, in order: `js/session.js` →
  `js/citadelos-api.js` → `js/shell.js` → `js/pwa.js`. All are plain classic
  scripts sharing globals — no modules, no imports, no `require`.
- Each app is a standalone document: `apps/<id>/index.html` loads
  `session.js` + `citadelos-api.js` + its own `<id>.js` (some add CDN
  Chart.js/marked/Font Awesome). Shared paths are **root-relative**
  (`/css/os.css`, `/js/...`, `/apps/...`); app-local css/js are relative
  (`hud.css`). Preserve this exactly — Vite serves from root, and precache/
  catalog logic depends on it.
- `apps/catalog.json` is the intended app registry (add an app there plus
  `apps/<id>/{index.html,<id>.js,<id>.css,config.json}`). ⚠ In this snapshot
  no loaded script actually fetches it — check the consumer before assuming.
- `js/citadelos-api.js` exposes `window.citadelOSAPI` (alias
  `window.CitadelLogin`) and declares global `const GATE_ORIGIN/SVC_ORIGIN`.
  Origin = `window.IAC_API_ORIGIN` if set **before** that script loads, else
  `location.origin` (`0.0.0.0`→`127.0.0.1`), else `http://127.0.0.1:9000`.
  For local dev against a real LOCAL backend, set `window.IAC_API_ORIGIN`
  before loading it — Vite has **no proxy**, so `/api/webos/*` is 404 under
  `npm run dev` and data calls fail while the shell still renders.

## Backend boundary (do not cross casually)

- `api/webos_restfull_api.py` (Vercel-style `handler`): stateless cloud
  bridge/gateway. Accepts only `/api/webos/*` and forwards the full path and
  query unchanged to `IAC_LOCAL_URL` (the LOCAL WebOS/gate entrypoint),
  injects `X-Webos-Token: $IAC_WEBOS_TOKEN`, strips hop-by-hop headers,
  20s timeout, `503` if token absent, `502` if LOCAL unreachable. The LOCAL
  gate routes onward to its backend services. No DB.
- Browser talks **same-origin only** to `/api/webos/*`. Never call the
  Cortex gate (`:8000`, loopback-only) or internal services directly from
  the browser. `/api/webos/svc/*` is the reserved direct namespace proxied
  upstream (DSK `:8003`, Rust Citadel `:8500`, LLM `:1339` per comments in
  `citadelos-api.js`); gate routes like `/api/webos/v6/rust_citadel/*` stay
  on the gate — don't shadow them into `svc/`.
- This edition is **read-only `WEBOS_USER`**: `js/session.js` is a no-op
  host shim (`verify()` always ok, empty headers) and `index.html` hides
  settings/logout/install controls. `IAC_WEBOS_TOKEN` is server-side only —
  never put it (or any token) in frontend code or shipped env. `.env` is
  gitignored (`.env.example` allowed but none exists); required vars are in
  `README.md` (`IAC_LOCAL_URL`, `IAC_WEBOS_TOKEN`, `IAC_VERCEL_URL`).
- Stale `http://127.0.0.1:8000` values in some `apps/*/config.json` and
  `js/os.js` are inert leftovers from the LOCAL tree. Most per-app
  `config.json` files are likewise inert — only `chatbox.js` fetches its own;
  `js/app-config.js` (the generic loader) is not loaded by any page here.

## PWA

- `sw.js` (registered by `js/pwa.js`, scope `/`): **never cache `/api`**
  (the gate is live; a cached session would lie). Navigations network-first
  → cached shell; static assets stale-while-revalidate; `catalog.json`
  network-first. Bump `VERSION` in `sw.js` when changing precached shell
  assets, or clients keep the old shell (`activate` deletes old caches).

## Traps & verified-broken snapshot (check before editing nearby code)

- **Script load order is load-bearing.** Classic scripts share one global
  lexical scope: redeclaring `const GATE_ORIGIN` (the declarations in
  `citadelos-api.js`) in a later script throws `SyntaxError`. Two apps do
  exactly this and cannot load: `apps/hud/hud.js:3`, `apps/leoncity/leoncity.js:3`.
- `js/shell.js` is a 9-line fragment referencing undefined `target`,
  `EDITION`, `appUrl`, `renderNativeApp/Dashboard/Apps/User` — root shell
  boot is incomplete in this snapshot. Don't build on it without checking
  the parent LOCAL tree it came from.
- `apps/apibridge/apibridge.js:129` has an unescaped `/` inside a regex
  literal (`/^\/api/webos/`) — the file fails `node --check` and the app
  won't load.
- `index.html` favicon/apple-touch-icon point at `/icons/...` (404; no such
  dir). Real icons live in `assets/icons/` (which `manifest.json` uses).
- `js/os.js`, `js/login.js`, `js/app-config.js`, `js/iacos-api.js` are
  **not loaded by any HTML in this repo**. They are leftovers/shared files
  from the parent LOCAL tree (comments reference paths like
  `docs/WEBOS_CANONICAL.md`, `core/wasm/*` that don't exist here), and
  `iacos-api.js` says no file deletion is permitted in this tree. Before
  editing/deleting/renaming any of them, assume an external consumer —
  check `<script>` tags repo-wide first.
- `dist/` and `node_modules/` are **tracked in git** (`.gitignore` doesn't
  list them). `npm run build` overwrites `dist/`; don't `git clean` them
  expecting them to be ignored.
- `js/pwa.js`/`js/os.js` hard-refuse Node (`window` guard, Doctrine 10B):
  app JS is browser-WASM-host only. Vite is dev tooling, not the runtime.
