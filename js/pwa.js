/*
 * CitadelOS — PWA bootstrap.
 *
 * RUNTIME CONTRACT — WASM is the runtime, Node is not authorized.
 * This module runs in the system browser, which is the WASM host. It carries
 * no Node module semantics (no require/module.exports) and refuses to load
 * under a Node runtime (Doctrine Article 10B).
 *
 * The service worker holds the SHELL, not the system: it never caches /api/webos/*,
 * because the gate is live and the session is the gate's. Navigations are
 * network-first with a cached-shell fallback; static assets are
 * stale-while-revalidate. See web_os/sw.js and docs/WEBOS_CANONICAL.md.
 */

if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('CitadelOS requires the browser WASM host — Node.js is not authorized in this system');
}

(function () {
    'use strict';

    var SW_PATH = '/sw.js';
    var SW_SCOPE = '/';

    function registerServiceWorker() {
        if (!('serviceWorker' in navigator)) {
            console.info('[CitadelOS-PWA] Service workers unavailable — the desktop runs online-only.');
            return;
        }
        window.addEventListener('load', function () {
            navigator.serviceWorker.register(SW_PATH, { scope: SW_SCOPE }).then(function (reg) {
                reg.addEventListener('updatefound', function () {
                    var sw = reg.installing;
                    if (!sw) return;
                    sw.addEventListener('statechange', function () {
                        // A new worker is waiting: take it, then let the page
                        // pick it up on the next navigation.
                        if (sw.state === 'installed' && navigator.serviceWorker.controller) {
                            sw.postMessage('SKIP_WAITING');
                        }
                    });
                });
            }).catch(function (e) {
                console.warn('[CitadelOS-PWA] Service worker not registered:', e);
            });
        });
    }

    function armGateFallback() {
        // The gate is armed by the shell (shell.js → boot). If the shell never
        // settles, the operator must still get the sign-in surface rather than
        // a dead page.
        setTimeout(function () {
            var shell = document.getElementById('shell');
            if (shell && !shell.classList.contains('hidden')) return;   // session settled
            var gate = document.getElementById('auth-gate');
            if (!gate) return;
            if (!document.getElementById('login-form') && window.CitadelLogin) {
                window.CitadelLogin.show('');
            } else {
                gate.style.display = 'flex';
            }
        }, 4000);
    }

    registerServiceWorker();
    armGateFallback();
})();
