/*
 * CitadelOS — the PreAuth gate.
 *
 * CLOUD copy (webos/): the gate is Telegram-only — Mini App initData,
 * validated by the LOCAL Gate (:8000), which mints the session (RBAC role,
 * Citadel grant) and asks the Rust Citadel; a denied grant opens nothing.
 * The username/password form below (show/submit) is the LOCAL door only:
 * full authority on :9000 (web_ui/), provisioned from .env (jesse). The
 * cloud root never renders it (showTelegram is the cloud panel).
 */

(function () {
    'use strict';

    function el(id) { return document.getElementById(id); }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    var Login = {
        _bound: false,

        show: function (message) {
            var gate = el('auth-gate');
            var container = el('auth-container');
            if (!gate || !container) return;
            gate.style.display = 'flex';
            gate.setAttribute('aria-hidden', 'false');

            if (!el('login-form')) {
                container.innerHTML = [
                    '<div class="login-screen">',
                    '  <form class="login-panel" id="login-form" novalidate>',
                    '    <div class="login-brand">',
                    '      <i class="fas fa-atom" aria-hidden="true"></i>',
                    '      <div><h1>CitadelOS</h1><p>Web Edition — the forteresse gate</p></div>',
                    '    </div>',
                    '    <div class="login-error hidden" id="login-error" role="alert"></div>',
                    '    <label for="login-username">Username</label>',
                    '    <input type="text" id="login-username" name="username" autocomplete="username" spellcheck="false" placeholder="jesse">',
                    '    <label for="login-password">Password</label>',
                    '    <input type="password" id="login-password" name="password" autocomplete="current-password" placeholder="••••••••">',
                    '    <button class="login-submit" id="login-submit" type="submit">',
                    '      <i class="fas fa-sign-in-alt" aria-hidden="true"></i><span>Sign in</span>',
                    '    </button>',
                    '    <p class="login-note">',
                    '      The principal is provisioned as <code>IAC_CREDENTIALS</code> in <code>.env</code>.',
                    '      Sessions are in-memory server-side — sign in again after any restart.',
                    '      Access is granted by the Rust Citadel; a denied grant opens nothing.',
                    '    </p>',
                    '  </form>',
                    '</div>'
                ].join('\n');
            }

            if (!this._bound) {
                var form = el('login-form');
                if (form) {
                    form.onsubmit = function (e) {
                        e.preventDefault();
                        Login.submit();
                    };
                }
                this._bound = true;
            }

            if (message) this.showError(message);
            else this.showError('');
            var username = el('login-username');
            if (username && !username.value) {
                try { username.focus(); } catch (e) { /* ignore */ }
            }
        },

        // CLOUD door (webos/): Telegram only. The username/password form
        // (show()/submit() above) is the LOCAL Gate on :9000 (web_ui/) —
        // full authority, provisioned from .env. The cloud root never
        // renders it; identity comes from the Telegram Mini App initData,
        // validated HMAC-side by the LOCAL gate, which mints the session
        // (RBAC role, Citadel grant, REDKA history) server-side.
        showTelegram: function (message) {
            var gate = el('auth-gate');
            var container = el('auth-container');
            if (!gate || !container) return;
            gate.style.display = 'flex';
            gate.setAttribute('aria-hidden', 'false');
            if (!el('tg-login-btn')) {
                container.innerHTML = [
                    '<div class="login-screen">',
                    '  <div class="login-panel">',
                    '    <div class="login-brand">',
                    '      <i class="fas fa-paper-plane"></i>',
                    '      <div><h1>CitadelOS</h1><p>WebOS Edition — Telegram gate</p></div>',
                    '    </div>',
                    '    <div class="login-error hidden" id="login-error" role="alert"></div>',
                    '    <button class="login-submit" id="login-submit" type="button">',
                    '      <i class="fas fa-paper-plane"></i><span>Sign in with Telegram</span>',
                    '    </button>',
                    '    <p class="login-note">…or send <code>/login</code> to <a href="https://t.me/iac_leon_bot" target="_blank" rel="noopener">@iac_leon_bot</a> and enter its code:</p>',
                    '    <label for="tg-code-input">CitadelOS code</label>',
                    '    <input type="text" id="tg-code-input" name="tgcode" autocomplete="off" spellcheck="false" placeholder="05ec3c7345">',
                    '    <button class="login-submit" id="tg-code-btn" type="button"><i class="fas fa-key"></i><span>Receive my session</span></button>',
                    '    <p class="login-note">',
                    '      Open this Mini App from the Telegram bot menu. Your Telegram',
                    '      identity is verified by the LOCAL Gate, which issues the',
                    '      session, role and Citadel grant. No password lives here.',
                    '    </p>',
                    '  </div>',
                    '</div>'
                ].join('\n');
                el('login-submit').addEventListener('click', function () { Login.miniApp(); });
                var codeBtn = el('tg-code-btn');
                if (codeBtn) codeBtn.addEventListener('click', function () { Login.botLogin(el('tg-code-input').value); });
                var codeInput = el('tg-code-input');
                if (codeInput) codeInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); Login.botLogin(codeInput.value); } });
            }
            this.showError(message || '');
        },

        hide: function () {
            var gate = el('auth-gate');
            if (!gate) return;
            gate.style.display = 'none';
            gate.setAttribute('aria-hidden', 'true');
        },

        showError: function (message) {
            var box = el('login-error');
            if (!box) return;
            box.textContent = message || '';
            box.classList.toggle('hidden', !message);
        },

        setBusy: function (busy) {
            var button = el('login-submit');
            if (!button) return;
            button.disabled = !!busy;
            button.classList.toggle('loading', !!busy);
            var label = button.querySelector('span');
            if (label) label.textContent = busy ? 'Signing in…' : 'Sign in';
        },

        _errorMessage: function (error) {
            var name = (error && error.name) || '';
            var text = (error && error.message) || 'Sign-in failed';
            if (name === 'AuthDenied' || /invalid credentials/i.test(text)) {
                return 'Invalid credentials.';
            }
            if (/permission denied by the citadel/i.test(text)) {
                return 'Permission denied by the Citadel — this identity is not granted.';
            }
            if (/gateway_error|failed to fetch|networkerror|load failed/i.test(text)) {
                return 'Gate unreachable — the Cortex entrypoint is not answering.';
            }
            if (/abort|timeout|timed out|signal is aborted/i.test(text)) {
                return 'The gate is taking too long to answer — try again.';
            }
            return text;
        },

        miniApp: async function () {
            var tg = window.Telegram && window.Telegram.WebApp;
            var initData = tg && tg.initData;
            if (!initData) return false;
            if (!el('login-error')) this.showTelegram();
            this.showError('');
            this.setBusy(true);
            try {
                var response = await fetch('/api/webos/auth/telegram/miniapp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ initData: initData })
                });
                var data = await response.json();
                if (!response.ok || !data.token) {
                    throw new Error(data.error || 'Mini App sign-in failed.');
                }
                var api = window.citadelOSAPI;
                if (api) {
                    api.auth = { token: data.token, username: data.username, role: data.role, citadel_grant: data.citadel_grant };
                    api.setAuthHeader();
                    try { localStorage.setItem('citadelos_auth', JSON.stringify(api.auth)); } catch (e) { /* ignore */ }
                }
                this.hide();
                if (window.CitadelShell && window.CitadelShell.enter) window.CitadelShell.enter(data);
                return true;
            } catch (error) {
                this.showError(this._errorMessage(error));
                return false;
            } finally {
                this.setBusy(false);
            }
        },

        // Bot /login door: @iac_leon_bot registers a single-use nonce at the
        // LOCAL gate (POST /api/auth/telegram, X-Bot-Token machine leg) with
        // a Citadel grant attached. The browser holding the code polls
        // GET /api/auth/telegram/poll?nonce=… and exchanges it for the real
        // session (same RBAC/grant payload as the Mini App door).
        botLogin: async function (raw) {
            var code = String(raw || '').trim();
            if (!code) { this.showTelegram('Enter the code from @iac_leon_bot (/login).'); return false; }
            if (!el('login-error')) this.showTelegram();
            this.showError('');
            this.setBusy(true);
            var variants = [code, code.toLowerCase(), code.toUpperCase()].filter(function (v, i, a) { return a.indexOf(v) === i; });
            var deadline = Date.now() + 120000, vi = 0;
            try {
                while (Date.now() < deadline) {
                    var nonce = variants[vi % variants.length]; vi++;
                    var response = await fetch('/api/webos/auth/telegram/poll?nonce=' + encodeURIComponent(nonce));
                    var data = await response.json().catch(function () { return {}; });
                    if (data && data.token) {
                        var api = window.citadelOSAPI;
                        if (api) {
                            api.auth = { token: data.token, username: data.username, role: data.role, citadel_grant: data.citadel_grant };
                            api.setAuthHeader();
                            try { localStorage.setItem('citadelos_auth', JSON.stringify(api.auth)); } catch (e) { /* ignore */ }
                        }
                        this.hide();
                        if (window.CitadelShell && window.CitadelShell.enter) window.CitadelShell.enter(data);
                        return true;
                    }
                    await new Promise(function (r) { setTimeout(r, 2000); });
                }
                this.showError('Code not recognized or expired — send /login to @iac_leon_bot again.');
                return false;
            } catch (error) {
                this.showError(this._errorMessage(error));
                return false;
            } finally {
                this.setBusy(false);
            }
        },

        // Telegram Login Widget (browser, outside the Mini App): Telegram
        // calls onTelegramAuth(user); the LOCAL gate endpoint
        // GET /api/auth/telegram re-computes the HMAC with the bot token
        // (client secret — server-side only, never in this repo) and mints
        // the same session/RBAC/grant as the Mini App door.
        widgetAuth: async function (user) {
            if (!user || !user.id || !user.hash) {
                this.showTelegram('Telegram widget returned no signed user.');
                return false;
            }
            if (!el('login-error')) this.showTelegram();
            this.showError('');
            this.setBusy(true);
            try {
                var qs = Object.keys(user).map(function (k) {
                    return encodeURIComponent(k) + '=' + encodeURIComponent(user[k]);
                }).join('&');
                var response = await fetch('/api/webos/auth/telegram?' + qs);
                var data = await response.json();
                if (!response.ok || !data.token) {
                    throw new Error(data.error || 'Telegram widget sign-in failed.');
                }
                var api = window.citadelOSAPI;
                if (api) {
                    api.auth = { token: data.token, username: data.username, role: data.role, citadel_grant: data.citadel_grant };
                    api.setAuthHeader();
                    try { localStorage.setItem('citadelos_auth', JSON.stringify(api.auth)); } catch (e) { /* ignore */ }
                }
                this.hide();
                if (window.CitadelShell && window.CitadelShell.enter) window.CitadelShell.enter(data);
                return true;
            } catch (error) {
                this.showError(this._errorMessage(error));
                return false;
            } finally {
                this.setBusy(false);
            }
        },

        submit: async function () {
            var usernameEl = el('login-username');
            var passwordEl = el('login-password');
            var username = usernameEl ? usernameEl.value.trim() : '';
            var password = passwordEl ? passwordEl.value : '';

            if (!username || !password) {
                this.showError('Enter username and password.');
                return;
            }

            this.showError('');
            this.setBusy(true);
            try {
                var api = (window.citadelOSAPI) || ((typeof citadelOSAPI !== 'undefined') ? citadelOSAPI : null);
                if (!api) throw new Error('API client not loaded (citadelos-api.js)');
                var response = await api.login({ username: username, password: password });
                var grant = response && response.citadel_grant;
                if (!response || !response.token) {
                    throw new Error('The gate returned no session token.');
                }
                if (!grant || !grant.granted) {
                    citadelOSAPI.clearAuth();
                    this.showError('Permission denied by the Citadel — no grant was issued.');
                    return;
                }
                this.hide();
                if (window.CitadelShell && typeof window.CitadelShell.enter === 'function') {
                    window.CitadelShell.enter(response);
                }
            } catch (error) {
                this.showError(this._errorMessage(error));
            } finally {
                this.setBusy(false);
                if (passwordEl) passwordEl.value = '';
            }
        }
    };

    window.CitadelLogin = Login;
    // Entry point named by data-onauth on the Login Widget script tag.
    window.onTelegramAuth = function (user) { Login.widgetAuth(user); };

    if (window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData) {
        try { window.Telegram.WebApp.ready(); } catch (e) { /* ignore */ }
        Login.miniApp();
    } else {
        // Deep link from the bot: /?nonce=<code> — receive the session now.
        var m = /[?&]nonce=([^&#]+)/.exec(window.location.search || '');
        if (m) Login.botLogin(decodeURIComponent(m[1]));
    }

    // Surface a load/runtime failure on the gate itself — a blank or frozen
    // gate is otherwise indistinguishable from a dead page.
    function surface(message) {
        try { if (window.CitadelLogin) window.CitadelLogin.showError(message); } catch (e) { /* ignore */ }
    }
    window.addEventListener('error', function (event) {
        surface('JS error: ' + (event.message || 'script failed to load'));
    });
    window.addEventListener('unhandledrejection', function (event) {
        var reason = event.reason;
        surface('Request failed: ' + ((reason && (reason.message || reason)) || 'unknown'));
    });
})();
