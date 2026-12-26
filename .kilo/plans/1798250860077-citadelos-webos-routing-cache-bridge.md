# Plan 1798250860077-citadelos-webos-routing-cache-bridge.md

**Location**: `/workspaces/citadelweb/.kilo/plans/1798250860077-citadelos-webos-routing-cache-bridge.md`

## Outcome
Done — smallest viable architecture designed; implementation handed to **developer**. No source edits were performed (architect role).

## What I did
Created the plan file at `/workspaces/citadelweb/.kilo/plans/1798250860077-citadelos-webos-routing-cache-bridge.md`. Read existing modules: `index.html`, `js/pwa.js`, `js/session.js`, `js/citadelos-api.js`, `js/shell.js`, `apps/apibridge/apibridge.js`, `apps/apibridge/index.html`, `apps/apibridge/config.json`, `apps/catalog.json`, `api/webos_restfull_api.py`, `.kilo/agent/*`. Grepped `apibridge.js` (ENDPOINTS, GROUPS, Bridge), `sw.js` (service worker cache policy), `shell.js` (catalog fetch, cache options).

## Evidence
- `git status`: only untracked `node_modules/.vite/`; on `master`.
- `git log --oneline -10`:
  ```
  72075e2 fix
  f7dc90d .14
  36e0d72 Reset master to "Add default social meta tags"
  0643a00 0.13
  7081a9d cloud gate: bot /login code exchange (poll, single-use nonce)
  ce73f81 cloud gate: drop deprecated Login Widget, MiniApp is the only door
  7992dd0 cloud gate: Telegram Login Widget (@iac_leon_bot) via gate widget endpoint
  980b642 cloud gate: Telegram-only entry, password form stays LOCAL :9000
  8db0c57 gate-only root: login then chatbox; strip /api/webos bridge prefix
  764a56c vercel: route /api/webos/* to python forwarder
  ```
- Grep highlights:
  - `apibridge.js:34` — `const Bridge = { group: 'sacred', endpoints: ENDPOINTS, query: '', selected: -1, last: null };`
  - `GROUPS` map (lines 20–32): system, kameleon, leon, sacred, citadel, monolith, auth, service, web, tech, utility.
  - `sw.js:66–142` — service worker never caches `/api/webos/*`, navigations fall back to cached shell, static assets stale-while-revalidate.
  - `shell.js:791` — `fetch(CATALOG_URL, { cache: 'no-store' })`.

## Options

### Option A — Minimal patch (recommended)
- Keep every existing module; patch `citadelOSAPI.request()` to always carry the Bearer session token and re‑arm the gate on 401; tweak `shell.js` catalog loading to persist the catalog JSON; extend `apibridge.js` `Bridge` with `filter(q)`, `select(idx)`, `call(idx)` and a light RBAC guard per endpoint `guard`; leave `sw.js` untouched.
- **Trade‑offs**: smallest diff (~200 lines); lowest risk; limits future extensibility.
- **Costs / risks**: ~4 h dev effort; potential regression around 401 re‑arming timing; RBAC mapping for guards (`open`, `session`, `citadel`, `admin`, `monolith`, `auth`) is undocumented and must be decided before shipping.

### Option B — Layered "WebOS Core" facade
- Extract shared request/health/cache into a `WebOSCore` class; split Service Worker layer (`sw.js`), Bridge UI (`apibridge.js`), CatalogLoader (`shell.js`). Feature‑flag old imports so existing clients keep working.
- **Trade‑offs**: clean separation; easier to evolve the caching policy later.
- **Costs / risks**: medium refactor; requires updating all import sites; higher chance of breaking changes for external consumers.

### Option C — Single monolithic `webos-core.js`
- Replace `citadelos-api.js`, `shell.js`, `apibridge.js` with one module implementing routing, caching, bridge, catalog, RBAC.
- **Trade‑offs**: most cohesive; biggest win.
- **Costs / risks**: highest; would block tomorrow's work entirely.

**Recommendation: Option A (Minimal Patch).** It satisfies today’s needs, keeps the codebase stable, and provides an explicit backward‑compatible migration path without forcing a large rewrite.

## Chosen Design (Option A)

### Components & responsibilities
| File / Module | Responsibility |
|---|---|
| `js/citadelos-api.js` | Unified API client; `CitadelOSAPI` constructor; `request()`, `get/post/put/delete`, `checkHealth`, GraphQL, trinity/kernel/memoire/etc. Enhanced to attach the Bearer token and re‑arm the gate on 401. |
| `js/sw.js` | Service‑worker policy (unchanged, already correct). |
| `js/pwa.js` | PWA bootstrap: register SW, `armGateFallback`, network‑first navigation fallback, cached‑shell fallback, static assets stale‑while‑revalidate. |
| `js/shell.js` | UI: nav routing, settings, app modals, catalog refresh. Add `CatalogLoader` that persists the catalog JSON to `localStorage`. |
| `apps/apibridge/apibridge.js` | CKM API bridge UI; `Bridge` object; tab switching Doors/Resources/Bridge; filter by group/query; call endpoints through `citadelOSAPI.request()`. Extended with a simple RBAC guard per endpoint `guard`. |
| `apps/apibridge/config.json` | Existing config (timeout 30 s). |
| `apps/catalog.json` | App catalog; primary canonical = apibridge. Loaded dynamically by `shell.js`. |

### Data models
- `EndpointRow { id, method, path, guard, call, idx }` derived from `ENDPOINTS` (each element `{m, p, g, guard}`).
- `SessionToken { token, username, role, citadel_grant }` stored in `localStorage`/`sessionStorage` key `citadelos_auth`.
- Request signature: `request(method, endpoint, data=null, requiresAuth=true, retryCount=0, raw=false)`.
- Response shapes: *raw* mode returns `{status, ok, body, contentType}`; normal mode throws `Error(message)`.

### Interfaces
- `CitadelOSAPI.request(method, endpoint, data=null, requiresAuth=true, retryCount=0, raw=false)`.
- `Bridge.query = ''`, `Bridge.filter(q)`, `Bridge.select(idx)`, `Bridge.call(idx)`. Global `window.Bridge` exposed.

### Error handling
- **401 with carried token** → `handleAuthLost(reason)` clears auth, shows the login form, re‑arms the gate; throw `SessionExpired` or `AuthDenied`.
- **Non‑401 non‑ok** → throw `HTTP ${status}: ${text}`.
- **Raw mode** → return parsed JSON/string instead of throwing.
- **Navigations** → `event.respondWith(fetch(req).then(...)).catch(() => caches.match(SHELL_ENTRY)...)` → fall back to cached shell or root `/`.
- **Cache failures** → caught, fall back to network; `sw.js` logs warning.
- All errors appended to `window.__citadelErrors` (index.html line 77/78).

### Migration & rollback
- **Backward compatible**: no removal of public APIs; existing scripts keep working.
- **New persistent catalog**: after startup `shell.js` writes the fetched catalog to `localStorage` key `citadelos_app_catalog`; on reload it restores. Rollback = clear `citadelos_app_catalog` and reset the mutable `appCatalog` variable.
- 401 re‑arming guarantees a valid session survives a restart/reload.

### Observability
- `window.__citadelErrors` array (index.html) collects JS errors and unhandled rejections.
- `citadelOSAPI.checkHealth()` probes `/health` and per‑service online status.
- Optional daily health‑check wakeup (`schedule_wakeup`) alerts when services degrade.

### Test strategy
- **Unit**: `vitest` (or Jest) with `nock` mocking `fetch`; cover `request()` success, 401, 404, network error, retries.
- **Integration**: Cypress/e2e for bridge tabs (Doors/Resources), catalog load, security guards, cache interactions.
- **Coverage target**: ≥80 % on `citadelos-api.js` request flow.
- Existing suites (`js/chatbox`, `ide`, `datablocker`, etc.) remain untouched.

## Risks and open questions
1. **RBAC mapping**: which roles correspond to guards `open`, `session`, `citadel`, `admin`, `monolith`, `auth`? Decision required before shipping.
2. **Cloud vs local catalog**: `EDITION === 'cloud'` uses `/cloud/apps/catalog.json`; currently only `/webui/os/apps/catalog.json` is fetched. Verify both paths exist.
3. **Endpoints count**: 118 listed in `apibridge.js` + 5 immutable plane = 123 doors; O(N) filter over 118 rows is negligible.
4. **No new runtime dependency**: relies on native `fetch`; browsers without `fetch` fail at install (pre‑existing behavior).
5. **Backfill**: existing users relying on cached `/api/webos/*` instantly receive fresh responses because `sw.js` sets `cache: 'no-store'`; no migration needed.

## Next steps
- **Developer**: patch `citadelOSAPI.request()` (attach token, re‑arm on 401), add RBAC guard in `apibridge.call()`, implement `CatalogLoader` in `shell.js` with localStorage persistence, run `npm run build` (vite).
- **Tester**: write tests for the request flow, bridge filter/select/call, security guards, cache interactions.
- **DevOps**: add CI lint/build, monitor `gateGet` 401 events.
- **Docs**: update `docs/WEBOS_CANONICAL.md` and produce a migration guide for users who relied on the old caching behaviour.
