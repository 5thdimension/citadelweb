# CitadelOS — WebOS (Webcontainer API)

CLOUD edition of CitadelOS: Telegram Mini App + WebOS shell, deployed
independently from the LOCAL Desktop edition (`web_ui/` on `:9000` in the
parent iAc tree).

Repository: https://github.com/5thdimension/citadelweb.git

## Layout

- Static shell at the repo root (`index.html`, `js/`, `css/`, `apps/`)
- `api/webos_restfull_api.py` — serverless forwarder: `/api/webos/*` →
  `IAC_LOCAL_URL` (LOCAL `:9000` via Cloudflare Tunnel), injects
  `X-Webos-Token`, no DB, no state.
- `manifest.json` / `sw.js` / `js/pwa.js` — PWA (webos only; Desktop has none)

## Environment

| Var | Purpose |
|---|---|
| `IAC_LOCAL_URL` | Public HTTPS URL of LOCAL `:9000` |
| `IAC_WEBOS_TOKEN` | Read-only `WEBOS_USER` machine token |
| `IAC_VERCEL_URL` | Public Vercel URL (Telegram Mini App menu) |

## Cloud-to-local bridge

Browser requests stay same-origin under `/api/webos/*`. The cloud forwarder
`api/webos_restfull_api.py` accepts only that namespace and forwards the full
path and query unchanged to `IAC_LOCAL_URL`, the LOCAL WebOS/gate entrypoint.
It sends `X-Webos-Token: IAC_WEBOS_TOKEN` server-to-server. The LOCAL gate
then routes the request to its backend services. No token is shipped to the
browser.

CitadelGate remains the identity authority; this cloud repository does not
provision identities or own the gate's session store. Telegram Mini App
authentication uses Telegram `initData` through the same-origin
`/api/webos/auth/telegram/miniapp` route. Keep that user session distinct from
the server-side `X-Webos-Token` machine principal, which is read-only
`WEBOS_USER`.
# citadelweb
