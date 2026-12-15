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

    var hadController = ('serviceWorker' in navigator) && !!navigator.serviceWorker.controller;
    var reloading = false;
    var deferredInstallPrompt = null;

    function isStandalone() {
        return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    }

    function installButton() {
        var btn = document.getElementById('install-btn');
        if (btn) return btn;
        btn = document.getElementById('citadel-pwa-install');
        if (btn) return btn;
        btn = document.createElement('button');
        btn.id = 'citadel-pwa-install';
        btn.type = 'button';
        btn.textContent = 'Install CitadelOS';
        btn.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:9999;display:none;' +
            'padding:10px 18px;border-radius:999px;border:1px solid #2b3242;background:#06080d;color:#e8ecf3;' +
            'font:600 14px/1.2 system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.45)';
        btn.addEventListener('click', function () { promptInstall(); });
        if (document.body) document.body.appendChild(btn);
        return btn;
    }

    function promptInstall() {
        if (isStandalone()) return Promise.resolve('standalone');
        if (!deferredInstallPrompt) return Promise.resolve('unavailable');
        var promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        promptEvent.prompt();
        return promptEvent.userChoice.then(function (choice) {
            hideInstallButton();
            return choice.outcome;
        }).catch(function () { return 'dismissed'; });
    }

    function showInstallButton() {
        if (isStandalone()) return;
        installButton().style.display = '';
    }

    function hideInstallButton() {
        var btn = document.getElementById('citadel-pwa-install');
        if (btn) btn.style.display = 'none';
    }

    // Public install surface for the shell. The cloud shell hides its own
    // install controls; this prompt only appears when the browser offers
    // installation and never while already running standalone.
    window.CitadelPWA = {
        install: promptInstall,
        isStandalone: isStandalone,
        canInstall: function () { return !!deferredInstallPrompt; }
    };

    window.addEventListener('beforeinstallprompt', function (e) {
        e.preventDefault();
        deferredInstallPrompt = e;
        showInstallButton();
    });
    window.addEventListener('appinstalled', function () {
        deferredInstallPrompt = null;
        hideInstallButton();
    });

    function registerServiceWorker() {
        if (!('serviceWorker' in navigator)) {
            console.info('[CitadelOS-PWA] Service workers unavailable — the desktop runs online-only.');
            return;
        }
        navigator.serviceWorker.addEventListener('controllerchange', function () {
            // A waiting worker took control: reload once so the page runs
            // the new shell instead of a mix of old and new assets. Skipped
            // on first install (no controller existed when this page loaded).
            if (hadController && !reloading) {
                reloading = true;
                window.location.reload();
            }
        });
        window.addEventListener('load', function () {
            navigator.serviceWorker.register(SW_PATH, { scope: SW_SCOPE }).then(function (reg) {
                function checkForUpdate() {
                    reg.update().catch(function () { /* offline or transient */ });
                }
                window.addEventListener('focus', checkForUpdate);
                document.addEventListener('visibilitychange', function () {
                    if (document.visibilityState === 'visible') checkForUpdate();
                });
                setInterval(checkForUpdate, 60 * 60 * 1000);
                reg.addEventListener('updatefound', function () {
                    var sw = reg.installing;
                    if (!sw) return;
                    sw.addEventListener('statechange', function () {
                        // A new worker is waiting: take it now; the
                        // controllerchange handler above reloads into it.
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
