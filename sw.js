/*
 * CitadelOS WebOS — service worker.
 *
 * The WebOS is a Progressive Web App: installable, and it keeps its shell
 * when the link drops. It is NOT an offline mirror of the system — the gate
 * is live, and the session is the gate's. So:
 *
 *   - /api/webos/*  → NEVER cached. Network only. The gate answers, or the OS
 *               shows the gate closed. A cached session would be a lie.
 *   - navigations → network-first, falling back to the cached shell, so the
 *               desktop opens offline and shows the gate re-armed.
 *   - static assets (css/js/icons/fonts) → stale-while-revalidate: instant
 *               from cache, refreshed in the background.
 *
 * Scope is the whole origin ('/') — the shell serves the worker at /sw.js
 * with `Service-Worker-Allowed: /`, so the fontawesome tree under /css
 * is covered too.
 */

const VERSION = 'citadelos-cloud-v1';
const SHELL_CACHE = `citadelos-shell-${VERSION}`;
const RUNTIME_CACHE = `citadelos-runtime-${VERSION}`;
const SHELL_ENTRY = '/index.html';
const CATALOG_PATH = '/apps/catalog.json';

const PRECACHE = [
    SHELL_ENTRY,
    '/',
    '/css/shell.css',
    '/js/citadelos-api.js',
    '/js/session.js',
    '/js/login.js',
    '/js/shell.js',
    '/js/pwa.js',
    '/css/fontawesome/all.min.css',
    '/assets/icons/icon-192.png',
    '/assets/icons/icon-512.png',
    '/manifest.json',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(SHELL_CACHE)
            .then((cache) => cache.addAll(PRECACHE))
            .catch(() => undefined)
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys
                    .filter((k) => k !== SHELL_CACHE && k !== RUNTIME_CACHE)
                    .map((k) => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('message', (event) => {
    if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function isGatePath(pathname) {
    return pathname === '/api' || pathname.indexOf('/api/webos/') === 0;
}

self.addEventListener('fetch', (event) => {
    const req = event.request;

    // Only GET is ever cached. The gate's doors (POST login, actions) and
    // every mutation go straight to the network.
    if (req.method !== 'GET') return;

    let url;
    try {
        url = new URL(req.url);
    } catch (e) {
        return;
    }

    // Another origin — never ours to cache.
    if (url.origin !== self.location.origin) return;

    // The gate is live. Never cache it, never serve it stale.
    if (isGatePath(url.pathname)) return;

    // The optional-app catalog is data, not a shell asset: network-first so
    // a newly added application is visible on the next load.
    if (url.pathname === CATALOG_PATH) {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(RUNTIME_CACHE)
                            .then((c) => c.put(req, copy))
                            .catch(() => undefined);
                    }
                    return res;
                })
                .catch(() => caches.match(req).then((cached) => cached || Response.error()))
        );
        return;
    }

    if (req.mode === 'navigate') {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    const copy = res.clone();
                    caches.open(RUNTIME_CACHE)
                        .then((c) => c.put(req, copy))
                        .catch(() => undefined);
                    return res;
                })
                .catch(() => caches.match(SHELL_ENTRY)
                    .then((cached) => cached || caches.match('/')
                        .then((entry) => entry || Response.error())))
        );
        return;
    }

    // Static assets: stale-while-revalidate.
    event.respondWith(
        caches.match(req).then((cached) => {
            const network = fetch(req)
                .then((res) => {
                    if (res && res.ok && res.type === 'basic') {
                        const copy = res.clone();
                        caches.open(RUNTIME_CACHE)
                            .then((c) => c.put(req, copy))
                            .catch(() => undefined);
                    }
                    return res;
                })
                .catch(() => cached);
            return cached || network;
        })
    );
});
