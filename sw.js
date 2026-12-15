/*
 * CitadelOS WebOS — service worker.
 *
 * The WebOS is a Progressive Web App: installable, and it keeps its shell
 * when the link drops. It is NOT an offline mirror of the system — the gate
 * is live, and the session is the gate's. So:
 *
 *   - /api/webos/*  → NEVER cached. Network only. The gate answers, or the OS
 *               shows the gate closed. A cached session would be a lie.
 *   - navigations → network-first, falling back to the exact cached page,
 *               then the cached shell, then /offline.html, so the desktop
 *               opens offline and shows the gate re-armed.
 *   - static assets (css/js/icons/fonts) → stale-while-revalidate: instant
 *               from cache, refreshed in the background.
 *
 * Scope is the whole origin ('/') — the shell serves the worker at /sw.js
 * with `Service-Worker-Allowed: /`, so the fontawesome tree under /css
 * is covered too.
 */

const VERSION = 'citadelos-cloud-v2';
const SHELL_CACHE = `citadelos-shell-${VERSION}`;
const RUNTIME_CACHE = `citadelos-runtime-${VERSION}`;
const SHELL_ENTRY = '/index.html';
const OFFLINE_ENTRY = '/offline.html';
const CATALOG_PATH = '/apps/catalog.json';

const PRECACHE = [
    SHELL_ENTRY,
    '/',
    OFFLINE_ENTRY,
    '/css/shell.css',
    '/css/os.css',
    '/css/fontawesome/all.min.css',
    '/css/fontawesome/webfonts/fa-solid-900.woff2',
    '/css/fontawesome/webfonts/fa-regular-400.woff2',
    '/css/fontawesome/webfonts/fa-brands-400.woff2',
    '/css/fontawesome/webfonts/fa-v4compatibility.woff2',
    '/js/session.js',
    '/js/citadelos-api.js',
    '/js/shell.js',
    '/js/pwa.js',
    '/assets/icons/favicon-64.png',
    '/assets/icons/apple-touch-icon-180.png',
    '/assets/icons/icon-192.png',
    '/assets/icons/icon-512.png',
    '/assets/icons/icon-maskable-512.png',
    '/manifest.json',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(SHELL_CACHE)
            // Tolerate a single missing asset: addAll() would reject the
            // whole batch and leave no precache at all.
            .then((cache) => Promise.allSettled(PRECACHE.map((url) => cache.add(url))))
            .then((results) => {
                results.forEach((r, i) => {
                    if (r.status === 'rejected') console.warn('[CitadelOS-PWA] precache failed:', PRECACHE[i], r.reason);
                });
            })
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

    // The worker script itself is always revalidated by the browser.
    if (url.pathname === '/sw.js') return;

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
                .catch(() => caches.match(req)
                    .then((exact) => exact || caches.match(SHELL_ENTRY))
                    .then((cached) => cached || caches.match(OFFLINE_ENTRY))
                    .then((entry) => entry || Response.error()))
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
                .catch(() => cached || Response.error());
            return cached || network;
        })
    );
});
