# CitadelOS WebOS (cloud edition) — agent notes

Static WebOS shell (root) + standalone apps + one Python serverless forwarder.
Cloud counterpart of the LOCAL desktop edition (`web_ui/` on `:9000` in the
parent iAc tree, not in this repo). Read `README.md` for the deployment/env
summary and `.github/copilot-instructions.md` for the GitHub-facing mirror;
trust code/config over prose when they conflict.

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
- The CitadelGate canonical validation (`test_gate.py`,
  `test_citadelos_lifecycle.py`, `start.sh --check`, curls against
  `:9000`/`:8000`) belongs to the LOCAL tree — none of those files exist
  here. Don't run or copy them into this repo; use the checks above.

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
  bridge/gateway between cloud webos and the host. Accepts only
  `/api/webos/*` and forwards the full path and query unchanged to
  `IAC_LOCAL_URL` — the **public HTTPS URL of the host's LOCAL `:9000`**
  entrypoint (code default `http://127.0.0.1:9000`; in prod typically
  exposed via Cloudflare Tunnel), **not** the `:8000` gate. `:9000` then
  routes internally to the gate/backend services. Injects
  `X-Webos-Token: $IAC_WEBOS_TOKEN`, strips hop-by-hop headers, 20s
  timeout, `503` if token absent, `502` if LOCAL unreachable. No DB.
  `IAC_LOCAL_URL` is server-side env only — the browser never sees or
  calls it directly (it stays same-origin on `/api/webos/*`).
- Browser talks **same-origin only** to `/api/webos/*`. Never call the
  Cortex gate (`:8000`, loopback-only) or internal services directly from
  the browser. `/api/webos/svc/*` is the reserved direct namespace proxied
  upstream (DSK `:8003`, Rust Citadel `:8500`, LLM `:1339` per comments in
  `citadelos-api.js`); gate routes like `/api/webos/v6/rust_citadel/*` stay
  on the gate — don't shadow them into `svc/`.
- The cloud bridge uses the read-only `WEBOS_USER` machine principal via
  server-side `IAC_WEBOS_TOKEN`; `js/session.js` is only a no-op host-session
  shim (`verify()` always ok, empty headers), and `index.html` hides
  settings/logout/install controls.
- **Identity (CitadelGate canonical, 2026-12-01):** CitadelGate
  (`ckm_api.py` `:8000`) is the sole identity authority — provisioning,
  password login, sessions, RBAC, Citadel grant, audit. All of that code is
  in the LOCAL parent tree (`gate/`, `web_ui/`, `iac_security.py`,
  `core/security/*` — none exist here). Do **not** add user provisioning, a
  register endpoint, or a cloud session store in this repo. Upstream
  provisioning = LOCAL `IAC_CREDENTIALS` in `.env` (single-quoted JSON) +
  restart `:8000`; there is no public register endpoint. Upstream chain:
  `:9000` entrypoint → `:8000` gate (`/api/auth/*`) → Rust Citadel `:8500`
  grant (**fail-closed**: denied/down → `403`, no session) → REDKA
  `session:<token>` + IMMUDB audit. Password login (`/#/login`) is the LOCAL
  Desktop door and is **out of scope for cloud webos**; cloud user sign-in is
  Telegram `initData` → same-origin `/api/webos/auth/telegram/miniapp`
  (HMAC-verified upstream, invalid → `403`). Keep that gate user session
  (client-stored `citadelos_auth`) distinct from the bridge machine token.
  Never put `IAC_WEBOS_TOKEN` in frontend code or shipped env (`.env` is
  gitignored; `.env.example` lists the three vars).
- Machine principals: `X-Webos-Token` → read-only `WEBOS_USER` (bridge;
  not a gate RBAC user role) vs Telegram bot `X-Bot-Token` → `REFLEX_AGENT`
  (LOCAL only — not implemented here, don't add). The cloud forwarder never
  logs in; upstream gate codes include `400` bad JSON, `401` bad/expired
  credentials, `403` Citadel-denied / remote `ROOT_IAC` (denied by design) /
  bad `initData`, `429` rate-lockout (5 fails → 900 s), `500` backend.
- Sessions are gate-owned server-side (REDKA, in-memory fallback upstream):
  idle `1800 s`, absolute `43200 s`; `GET .../auth/session` refreshes
  `last_seen`; logout / revoke-boot invalidate. Restart does **not** always
  kill sessions (REDKA survives; revoke-boot clears the old boot — client
  sends `webos_boot`/`X-Webos-Boot`, `js/citadelos-api.js:153,248`). Stale
  in-repo comments claiming in-memory-only / always-re-login-after-restart
  (`js/citadelos-api.js`, `js/login.js`) are overridden by the canonical doc.
  Trust server validation: only a `401` that carried a token clears the
  client session; network/proxy errors must not wipe it.
- Stale `http://127.0.0.1:8000` values in some `apps/*/config.json` and
  `js/os.js` are inert leftovers from the LOCAL tree. Most per-app
  `config.json` files are likewise inert — the generic app-config loader is
  not loaded by any page here. (The standalone Chatbox app was removed from
  this edition; its archived copy lives in the parent iAc tree.)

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
- Some apps bounce auth failures to `/#/login` (`apps/trinity/trinity.js:276`) — the LOCAL Desktop hash route. The cloud
  root shell has no such route; don't assume `/#/login` works here.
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
