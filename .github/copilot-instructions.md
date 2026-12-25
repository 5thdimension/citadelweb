# Copilot instructions: CitadelOS WebOS

## Repository summary

This is the cloud/static WebOS shell for CitadelOS. It serves the shell and standalone apps directly and uses one Python serverless handler as a same-origin proxy to the local CitadelOS backend.

- `index.html`, `css/`, `js/`, `assets/`, `manifest.json`, and `sw.js` implement the PWA shell.
- `apps/<id>/` contains standalone app documents with app-local HTML, CSS, and JavaScript.
- `js/citadelos-api.js` is the shared browser API client. It declares shared `GATE_ORIGIN` and `SVC_ORIGIN` globals and exposes `window.citadelOSAPI` plus `window.CitadelLogin`.
- `api/webos_restfull_api.py` is the only backend file. It forwards `/api/webos/*` to `IAC_LOCAL_URL` and injects the server-only `IAC_WEBOS_TOKEN`.
- `apps/catalog.json` describes optional apps and their `/apps/<id>/index.html` entry points.
- `js/session.js` is a host-session shim that reports the read-only `WEBOS_USER` machine identity; it is separate from Telegram Mini App user authentication.

## Commands and validation

Only Vite 5.4 tooling is configured. There is no test runner, linter, type checker, or CI suite.

- Install dependencies: `npm install`
- Start the browser preview: `npm run dev` (normally Vite on port 5173)
- Production build: `npm run build`
- Preview a build: `npm run preview`
- Check all shipped JavaScript syntax:
  `for f in js/*.js apps/*/*.js sw.js; do node --check "$f"; done`
- Check the forwarder syntax: `python3 -m py_compile api/webos_restfull_api.py`
- Smoke-test served routes:
  `npm run dev` in one process, then `curl -I http://localhost:5173/` and `curl -I http://localhost:5173/apps/<id>/index.html`

There is no single-test command because no test suite is present. `npm run build` is not an adequate runtime verification: Vite's output is incomplete for this app because classic scripts and most static directories are not copied/bundled. Verify changes against `npm run dev` in the browser and with the syntax/route checks above.

The repository tracks `dist/` and `node_modules/`; do not assume `dist/` represents a complete deployable app.

The Playwright MCP server is configured in `.vscode/mcp.json` for browser-level smoke tests. Start `npm run dev` before using it against local routes.

## Architecture and boundaries

Browser code must use same-origin `/api/webos/*` routes. Do not call Cortex, DSK, Rust Citadel, or LLM hosts directly from browser code.

- Gate routes such as `/api/webos/v6/rust_citadel/*` and `/api/webos/dsk/status` stay on the gate namespace.
- Reserved direct-service routes use `/api/webos/svc/dsk`, `/api/webos/svc/dsk7`, `/api/webos/svc/citadel`, and `/api/webos/svc/llm`.
- The Python forwarder accepts only `/api/webos/*`, preserves the full path and query when forwarding to `IAC_LOCAL_URL` (the public HTTPS URL of the host's LOCAL `:9000` entrypoint, not the `:8000` gate), adds `X-Webos-Token` server-to-server, and rejects missing server tokens with 503. The host `:9000` entrypoint routes onward to the gate/backend services; `IAC_LOCAL_URL` is server-side only and never called by browser code.
- Under local Vite, `/api/webos/*` is not proxied. Set `window.IAC_API_ORIGIN` before `citadelos-api.js` loads only when testing against a real local backend; otherwise browser API calls fail even though the static shell renders.
- Never place `IAC_WEBOS_TOKEN` or other credentials in frontend code, Vite configuration, manifests, app config JSON, or shipped environment files.

The bridge's `WEBOS_USER` machine identity is read-only. Preserve the hidden settings/logout/install controls and host-session behavior from `session.js`; do not give this machine identity user or write authority.

CitadelGate is the identity authority and owns user sessions. Do not add identity provisioning or a cloud-owned session store. Telegram Mini App sign-in uses Telegram `initData` through `/api/webos/auth/telegram/miniapp`. Keep the user's gate session separate from the server-only `X-Webos-Token` machine principal (`WEBOS_USER`); never expose that machine token to browser code.

## Script and app conventions

The root and each app use classic scripts, not ES modules. Shared script order matters:

- Root: `session.js`, `citadelos-api.js`, `shell.js`, then `pwa.js`.
- Apps: load root-relative `/js/session.js` and `/js/citadelos-api.js`, then load `<app-id>.js` relative to the app document.

Keep classic-script globals in the shared lexical scope compatible. Do not redeclare `GATE_ORIGIN` or `SVC_ORIGIN` in app scripts after `citadelos-api.js` has loaded. Do not add `import`, `require`, or module syntax to browser JS.

Root-relative paths should remain `/css/...`, `/js/...`, `/apps/...`, `/assets/...`, and `/api/webos/...`. App-local resources should remain relative to the app HTML.

For a standalone app, update `apps/catalog.json` as well as add `apps/<id>/index.html`, `<id>.js`, `<id>.css`, and `config.json` when appropriate. Check the actual consumer before relying on per-app `config.json`; the generic app-config loader is not loaded by any page. (The standalone Chatbox app was removed from this edition; its archived copy lives in the parent iAc tree under `L-OMEGA/archive/web_ui_chatbox_removal_20261219/chatbox/`.)

Use `window.citadelOSAPI` for shared API calls. API methods default to authenticated requests and use the same-origin `/api/webos` prefix. Use raw/request behavior deliberately where an app needs to display 404/409/500 responses instead of throwing.

## PWA conventions

`sw.js` owns shell caching and must keep API requests live.

- Never cache `/api` or `/api/webos/*`.
- Bump `VERSION` in `sw.js` when changing precached shell assets.
- Navigations are network-first with a cached-shell fallback.
- Static assets are stale-while-revalidate.
- `catalog.json` is network-first.

Do not move or rename `sw.js`, `manifest.json`, or PWA icon paths without checking precache and manifest references.

## Known repository traps

- `js/shell.js` is currently incomplete and references undefined routing/render functions. Read and adjust it cautiously.
- `apps/hud/hud.js` and `apps/leoncity/leoncity.js` redeclare shared `GATE_ORIGIN` globals and fail at runtime under the app's classic-script load order.
- `apps/apibridge/apibridge.js` contains an invalid regex literal near the `/api/webos` path handling and fails `node --check`.
- `js/os.js`, `js/login.js`, `js/app-config.js`, and `js/iacos-api.js` are not loaded by current HTML entry points; treat them as shared/legacy files and verify all `<script>` references before changing or deleting them.
- Stale `127.0.0.1:8000` config values and localhost-facing leftovers in app config files are often inactive; prefer the shared API client and same-origin routes.
- `index.html` favicon and Apple-touch paths currently point to `/icons/...`, but real PWA icons are in `assets/icons/`.
