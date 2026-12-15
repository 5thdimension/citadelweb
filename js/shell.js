/*
 * CitadelOS — Web Edition console shell.
 *
 * The shell is the authenticated surface: Dashboard, Apps and Settings. It
 * knows no application by name — the optional applications are catalogued in
 * `/webui/apps/catalog.json` and open as standalone documents in a new
 * tab, each guarding its own session through `session.js`.
 *
 * Authentication is the gate's: the Rust Citadel must grant the identity, and
 * any 401 from the gate re-arms the login view.
 */

(function () {
    'use strict';

    var ROUTES = ['desktop', 'home', 'user', 'hud', 'apps', 'settings'];
    var appCatalog = [];
    var EDITION = window.__CITADELOS_EDITION__ || (location.pathname.indexOf('/cloud') === 0 ? 'cloud' : 'local');
    var CATALOG_URL = EDITION === 'cloud' ? '/cloud/apps/catalog.json' : '/webui/apps/catalog.json';
    function appUrl(u) { return EDITION === 'cloud' ? String(u || '').replace('/webui', '/cloud') : u; }
    var installPrompt = null;
    var currentRoute = null;
    var currentUser = null;
    var pendingSettings = null;
    var settingsMenuWired = false;
    var lastSacred = null;
    var lastCorrection = null;

    function el(id) { return document.getElementById(id); }

    function esc(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function short(value, length) {
        if (!value) return '—';
        var text = String(value);
        return text.length > length ? text.slice(0, length) + '…' : text;
    }

    function grantOf(user) {
        return (user && user.citadel_grant) || {};
    }

    // ── Gate I/O ──────────────────────────────────────────────────────────
    async function gateGet(path) {
        var res = await fetch(window.IAC_API_ORIGIN + path, {
            headers: window.CitadelSession.headers(),
            cache: 'no-store'
        });
        if (res.status === 401) {
            authLost();
            throw new Error('Session expired');
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
    }

    // Mutating gate call: same origin, same Bearer session, JSON body. A 401
    // re-arms the gate exactly like gateGet; a 4xx carries the gate's own
    // error message so the Settings forms can show it verbatim.
    async function gateSend(method, path, body) {
        var init = {
            method: method,
            headers: Object.assign({ 'Content-Type': 'application/json' }, window.CitadelSession.headers()),
            cache: 'no-store'
        };
        if (body !== undefined) init.body = JSON.stringify(body);
        var res = await fetch(window.IAC_API_ORIGIN + path, init);
        if (res.status === 401) {
            authLost();
            throw new Error('Session expired');
        }
        var text = await res.text();
        var data = null;
        if (text) {
            try { data = JSON.parse(text); } catch (e) { data = text; }
        }
        if (!res.ok) {
            var message = (data && (data.error || data.message)) || ('HTTP ' + res.status);
            var error = new Error(message);
            error.status = res.status;
            error.body = data;
            throw error;
        }
        return data;
    }

    function authLost() {
        if (window.__CITADELOS_EDITION__ === 'webos') return;
        window.CitadelSession.clear();
        try { citadelOSAPI.clearAuth(); } catch (e) { /* ignore */ }
        stopPolling();
        currentUser = null;
        hideShell();
        if (window.CitadelLogin) window.CitadelLogin.show('Session expired — sign in again.');
        if (window.location.hash !== '#/login') window.location.hash = '#/login';
    }

    // ── Boot ──────────────────────────────────────────────────────────────
    async function boot() {
        if (window.__CITADELOS_EDITION__ === 'webos') {
            currentUser = { username: 'webos', role: 'WEBOS_USER', citadel_grant: { granted: true }, token: '' };
            try {
                citadelOSAPI.auth = { token: '', username: 'webos', role: 'WEBOS_USER', citadel_grant: { granted: true } };
                citadelOSAPI.setAuthHeader();
            } catch (e) { /* ignore */ }
            showShell();
            route();
            return;
        }
        window.addEventListener('beforeinstallprompt', function (event) {
            event.preventDefault();
            installPrompt = event;
            var button = el('install-btn');
            if (button) button.classList.remove('hidden');
        });

        var result = await window.CitadelSession.verify();
        if (result.ok) {
            var grant = grantOf(result.user);
            if (!grant.granted) {
                window.CitadelSession.clear();
                if (window.CitadelLogin) {
                    window.CitadelLogin.show('This session carries no Citadel grant — sign in again.');
                }
                return;
            }
            try { citadelOSAPI.loadAuth(); citadelOSAPI.setAuthHeader(); } catch (e) { /* ignore */ }
            enter(result.auth, true);
            return;
        }

        hideShell();
        if (result.expired) {
            if (window.CitadelLogin) window.CitadelLogin.show('');
        } else {
            if (window.CitadelLogin) {
                window.CitadelLogin.show('Gate unreachable — the Cortex entrypoint is not answering.');
            }
        }
    }

    function enter(auth, keepRoute) {
        if (!auth) return;
        var grant = grantOf(auth);
        if (!grant.granted) {
            window.CitadelSession.clear();
            hideShell();
            if (window.CitadelLogin) window.CitadelLogin.show('Permission denied by the Citadel — no grant was issued.');
            return;
        }

        currentUser = {
            username: auth.username || 'operator',
            role: auth.role || '—',
            citadel_grant: grant,
            token: auth.token || ''
        };

        try {
            citadelOSAPI.auth = {
                token: currentUser.token,
                username: currentUser.username,
                role: currentUser.role,
                citadel_grant: grant
            };
            citadelOSAPI.setAuthHeader();
        } catch (e) { /* ignore */ }

        if (window.CitadelLogin) window.CitadelLogin.hide();
        showShell();
        renderChrome();
        wireSettingsMenu();
        scrollSettings();
        if (!keepRoute) {
            window.location.hash = '#/desktop';
        }
        route();
        startPolling();
    }

    function showShell() {
        var shell = el('shell');
        if (shell) shell.classList.remove('hidden');
        var gate = el('auth-gate');
        if (gate) {
            gate.style.display = 'none';
            gate.setAttribute('aria-hidden', 'true');
        }
    }

    function hideShell() {
        var shell = el('shell');
        if (shell) shell.classList.add('hidden');
    }

    // ── Chrome ────────────────────────────────────────────────────────────
    function updateTaskbarMetrics(sys) {
        var cpu = el('tb-cpu'), ram = el('tb-ram');
        if (cpu) cpu.textContent = 'CPU ' + (sys && typeof sys.cpu_percent === 'number' ? Math.round(sys.cpu_percent) + '%' : '—');
        if (ram) ram.textContent = 'RAM ' + (sys && typeof sys.ram_percent === 'number' ? Math.round(sys.ram_percent) + '%' : '—');
    }

    function tickClock() {
        var clock = el('tb-clock');
        if (clock) clock.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    function renderChrome() {
        var user = currentUser || {};
        var grant = grantOf(user);
        var chip = el('session-chip');
        if (chip) {
            chip.textContent = user.username + ' · ' + (user.role || '—') +
                (user.token ? ' · ' + user.token.slice(0, 8) : '');
            chip.title = 'Gate session — principal, role and session id';
        }
        var badge = el('grant-badge');
        if (badge) {
            badge.textContent = 'Citadel grant · ' + (grant.granted ? 'GRANTED' : 'DENIED');
            badge.classList.toggle('granted', !!grant.granted);
            badge.classList.toggle('denied', !grant.granted);
            badge.title = grant.granted
                ? 'ooc ' + (grant.ooc_level || '—') + ' · physical ' + (grant.physical_level || '—') + ' · ' + (grant._leg || '')
                : 'No Citadel grant';
        }
    }

    // ── App modal ─────────────────────────────────────────────────────────
    function openApp(url, id) {
        var modal = el('modal');
        var card = el('modal-card');
        if (!modal || !card || !url) return;
        var name = id || 'Application';
        card.innerHTML = '<div class="app-modal-head">' +
            '<strong>' + esc(name) + '</strong>' +
            '<button class="icon-btn" type="button" id="app-modal-close" aria-label="Close"><i class="fas fa-xmark"></i></button></div>' +
            '<iframe class="app-modal-frame" src="' + esc(url) + '" allow="clipboard-write; fullscreen"></iframe>';
        modal.classList.remove('hidden');
        var close = el('app-modal-close');
        if (close) close.addEventListener('click', closeApp);
        if (history.replaceState) history.replaceState(null, '', '#/app/' + encodeURIComponent(id || ''));
    }

    function closeApp() {
        var modal = el('modal');
        if (modal) modal.classList.add('hidden');
        var card = el('modal-card');
        if (card) card.innerHTML = '';
        if (history.replaceState) history.replaceState(null, '', '#/home');
    }

    function renderNativeApp(url, title) {
        var view = el('view');
        if (!view) return;
        view.innerHTML = '<section class="page">' +
            '<header class="page-head"><h2>' + esc(title) + '</h2></header>' +
            '<iframe class="app-modal-frame" src="' + esc(url) + '" allow="clipboard-write; fullscreen"></iframe>' +
            '</section>';
    }

    function renderUser() {
        var view = el('view');
        if (!view) return;
        var a = (citadelOSAPI && citadelOSAPI.auth) || {};
        var grant = a.citadel_grant || {};
        var profile = {};
        try { profile = JSON.parse(localStorage.getItem('citadelos_profile') || '{}'); } catch (e) { profile = {}; }
        var boot = '';
        try { boot = sessionStorage.getItem('citadelos_boot') || ''; } catch (e) { boot = ''; }
        var token = a.token || '';
        view.innerHTML = '<section class="page">' +
            '<header class="page-head"><h2>User</h2><p>Profile, session and local preferences.</p></header>' +
            '<div class="grid-2">' +
            '<div class="card"><h3><i class="fas fa-user"></i> Profile</h3>' +
            '<dl class="facts">' +
            '<dt>Username</dt><dd>' + esc(a.username || '—') + '</dd>' +
            '<dt>Role</dt><dd>' + esc(a.role || '—') + '</dd>' +
            '<dt>Citadel grant</dt><dd>' + (grant.granted ? 'GRANTED' : 'DENIED') + '</dd>' +
            '<dt>Session</dt><dd>' + (token ? token.slice(0, 12) + '…' : '—') + '</dd>' +
            '<dt>Boot</dt><dd>' + esc(boot.slice(0, 12) || '—') + '</dd>' +
            '</dl></div>' +
            '<div class="card"><h3><i class="fas fa-sliders"></i> Preferences</h3>' +
            '<label class="muted">Display name</label>' +
            '<input id="user-name" value="' + esc(profile.name || a.username || '') + '" style="width:100%;margin:6px 0 10px">' +
            '<label class="muted">Accent</label>' +
            '<input id="user-accent" type="color" value="' + esc(profile.accent || '#00d4aa') + '">' +
            '<div class="actions" style="margin-top:10px"><button class="btn primary" id="user-save" type="button">Save</button>' +
            '<button class="btn" id="user-logout" type="button">Logout</button></div></div>' +
            '</div></section>';
        var save = el('user-save');
        if (save) save.addEventListener('click', function () {
            var name = (el('user-name') || {}).value || '';
            var accent = (el('user-accent') || {}).value || '#00d4aa';
            try { localStorage.setItem('citadelos_profile', JSON.stringify({ name: name, accent: accent })); } catch (e) { /* ignore */ }
            document.documentElement.style.setProperty('--teal', accent);
            if (window.toast) toast('Profile saved');
        });
        var out = el('user-logout');
        if (out) out.addEventListener('click', function () { logout(); });
    }

    // ── Router ────────────────────────────────────────────────────────────
    function normalizeRoute() {
        var raw = (window.location.hash || '').replace(/^#\/?/, '').toLowerCase();
        if (!raw || raw === 'login') return raw === 'login' ? 'login' : 'home';
        if (raw === 'dashboard') return 'home';
        if (ROUTES.indexOf(raw) !== -1) return raw;
        if (raw.indexOf('app/') === 0) return raw;
        // Legacy desktop deep links (#cockpit, #hud, …) — applications are
        // optional now and live on the Apps page.
        return 'desktop';
    }

    function route() {
        var target = normalizeRoute();
        if (!currentUser) {
            if (!document.getElementById('login-form') && window.CitadelLogin) {
                window.CitadelLogin.show('');
            }
            hideShell();
            return;
        }
        if (target === 'login') {
            if (window.location.hash !== '#/desktop') window.location.hash = '#/desktop';
            return;
        }
        if (target.indexOf('app/') === 0) {
            var appId = target.slice(4);
            var app = appCatalog.find(function (a) { return a.id === appId; });
            if (app) openApp(appUrl(app.url), app.id);
            return;
        }
        if (target === 'desktop' && EDITION !== 'cloud' && currentUser.role !== 'ROOT_IAC') {
            target = 'hud';
            if (history.replaceState) history.replaceState(null, '', '#/hud');
        }
        currentRoute = target;
        Array.prototype.forEach.call(document.querySelectorAll('.nav-btn'), function (btn) {
            var on = btn.dataset.route === target;
            btn.classList.toggle('active', on);
            if (on) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
        });
        var title = el('page-title');
        Array.prototype.forEach.call(document.querySelectorAll('[data-task]'), function (b) {
            b.classList.toggle('active', b.getAttribute('data-task') === target);
        });
        if (title) title.textContent = target === 'desktop'
            ? (EDITION === 'cloud' ? 'HUD' : 'Cockpit')
            : target.charAt(0).toUpperCase() + target.slice(1);
        if (target === 'desktop') {
            if (EDITION === 'cloud') renderNativeApp(appUrl('/webui/apps/hud/index.html'), 'Personal HUD');
            else renderNativeApp(appUrl('/webui/apps/cockpit/index.html'), 'Cockpit');
        }
        else if (target === 'home') renderDashboard();
        else if (target === 'apps') renderApps();
        else if (target === 'user') renderUser();
        else if (target === 'hud') renderNativeApp(appUrl('/webui/apps/hud/index.html'), 'HUD');
        else if (EDITION === 'cloud') renderNativeApp(appUrl('/webui/apps/hud/index.html'), 'HUD');
        else renderSettings();
        window.scrollTo(0, 0);
    }

    // ── Dashboard ─────────────────────────────────────────────────────────
    // The control tower: TRINITY (Rust supervisors + infra) and CKM (Python)
    // in one view, plus the LLM leg. Fast telemetry (15 s) and slow inventory
    // (120 s) never overlap — opening the desktop must not burst the gate.
    function renderDashboard() {
        var view = el('view');
        if (!view) return;
        view.innerHTML = [
            '<section class="page">',
            '  <header class="page-head"><h2>Dashboard</h2>',
            '    <p>Live control tower — metrics collected from Settings (same collector as the 18 sections).</p>',
            '    <div class="actions" style="margin-top:10px"><button class="btn" type="button" id="dash-refresh"><i class="fas fa-sync"></i> Refresh</button></div></header>',
            '  <div class="kpis">',
            '    <div class="kpi"><span class="kpi-label">CPU</span><strong id="kpi-cpu">—</strong></div>',
            '    <div class="kpi"><span class="kpi-label">Memory</span><strong id="kpi-ram">—</strong></div>',
            '    <div class="kpi"><span class="kpi-label">Disk</span><strong id="kpi-disk">—</strong></div>',
            '    <div class="kpi"><span class="kpi-label">Services</span><strong id="kpi-services">—</strong></div>',
            '    <div class="kpi"><span class="kpi-label">Cache hit</span><strong id="kpi-cache">—</strong></div>',
            '    <div class="kpi"><span class="kpi-label">Equilibrium</span><strong id="kpi-eq">—</strong><span class="kpi-sub" id="kpi-eq-state"></span></div>',
            '    <div class="kpi"><span class="kpi-label">Homeostasis</span><strong id="kpi-homeo">—</strong><span class="kpi-sub" id="kpi-homeo-state"></span></div>',
            '  </div>',
            '  <div class="grid-2">',
            '    <article class="card"><h3>Session &amp; Citadel grant</h3><dl class="facts" id="facts-session"></dl></article>',
            '    <article class="card"><h3>Services</h3><div class="service-list" id="service-list">',
            '      <p class="muted">Loading…</p></div></article>',
            '  </div>',
            '  <div class="grid-2">',
            '    <article class="card"><h3>TRINITY — Rust</h3><dl class="facts" id="facts-trinity"></dl></article>',
            '    <article class="card"><h3>CKM — Python</h3><dl class="facts" id="facts-ckm"></dl></article>',
            '  </div>',
            '  <div class="grid-2">',
            '    <article class="card"><h3>Sacred Router</h3><dl class="facts" id="facts-router"></dl></article>',
            '    <article class="card"><h3>LLM — ATC</h3><dl class="facts" id="facts-llm"></dl></article>',
            '  </div>',
            '  <article class="card"><h3>Physics</h3><dl class="facts" id="facts-physics"></dl></article>',
            '  <div class="grid-2">',
            '    <article class="card"><h3>Alerts</h3><div id="dash-alerts"><p class="muted">—</p></div></article>',
            '    <article class="card"><h3>Recent activity</h3><div id="dash-activity"><p class="muted">—</p></div></article>',
            '  </div>',
            '  <article class="card"><h3>Storage — /L-OMEGA</h3><dl class="facts" id="facts-storage"></dl></article>',
            '  <article class="card"><h3>Hardware</h3><dl class="facts" id="facts-hw"></dl></article>',
            '</section>'
        ].join('\n');
        renderSessionFacts();
        var refresh = el('dash-refresh');
        if (refresh) refresh.addEventListener('click', refreshAll);
        refreshAll();
    }

    function facts(target, rows) {
        var elTarget = el(target);
        if (!elTarget) return;
        elTarget.innerHTML = rows.map(function (row) {
            return '<dt>' + esc(row[0]) + '</dt><dd>' + row[1] + '</dd>';
        }).join('');
    }

    function renderSessionFacts() {
        var user = currentUser || {};
        var grant = grantOf(user);
        var rbac = grant.rbac || {};
        facts('facts-session', [
            ['Principal', esc(user.username)],
            ['Role', esc(user.role)],
            ['Session', esc(short(user.token, 8))],
            ['Grant', grant.granted ? '<span class="badge ok">GRANTED</span>' : '<span class="badge bad">DENIED</span>'],
            ['Authority', esc(rbac.authority || '—')],
            ['Quadrants', esc((rbac.quadrants || []).join(' · ') || '—')],
            ['ooc / physical', esc(String(grant.ooc_level || '—') + ' / ' + String(grant.physical_level || '—'))],
            ['HMAC', esc(short(grant.hmac_chain, 16))],
            ['PQC', esc(short(grant.pqc_signature, 16))],
            ['Leg', esc(grant._leg || '—')]
        ]);
    }

    var FAST_POLL_MS = 15000;
    var SLOW_POLL_MS = 120000;
    var fastTimer = null;
    var slowTimer = null;
    var fastBusy = false;
    var slowBusy = false;

    function svcByName(services, name) {
        for (var i = 0; i < services.length; i++) {
            if (services[i] && services[i].name === name) return services[i];
        }
        return null;
    }

    function statusText(svc) {
        if (!svc) return '—';
        return svc.status + (svc.pid ? ' · pid ' + svc.pid : '');
    }

    async function refreshFast() {
        if (!currentUser || currentRoute !== 'desktop' && currentRoute !== 'home' || fastBusy) return;
        fastBusy = true;
        try {
            var results = await Promise.allSettled([
                gateGet('/api/webos/system/stats'),
                gateGet('/api/webos/sacred/metrics'),
                gateGet('/api/webos/sacred/equation'),
                gateGet('/api/webos/v6/wave-function')
            ]);
            if (!currentUser || currentRoute !== 'desktop' && currentRoute !== 'home') return;

            var sys = results[0].status === 'fulfilled' ? results[0].value : null;
            var sacred = results[1].status === 'fulfilled' ? results[1].value : null;
            lastSacred = sacred;
            var equation = results[2].status === 'fulfilled' ? results[2].value : null;
            var wave = results[3].status === 'fulfilled' ? results[3].value : null;
            window.__citadelSettingsMetrics = { sys: sys, sacred: sacred, equation: equation, wave: wave };
            var frame = document.querySelector('#view iframe');
            if (frame && frame.contentWindow) {
                try { frame.contentWindow.postMessage({ type: 'citadel:settings', data: window.__citadelSettingsMetrics }, location.origin); } catch (e) { /* ignore */ }
            }

            setText('kpi-cpu', sys && typeof sys.cpu_percent === 'number' ? Math.round(sys.cpu_percent) + '%' : '—');
            setText('kpi-ram', sys && typeof sys.ram_percent === 'number' ? Math.round(sys.ram_percent) + '%' : '—');

            var eq = sacred && (sacred.equilibrium != null ? sacred.equilibrium : sacred.balance);
            if (typeof eq !== 'number' && equation && typeof equation.balance === 'number') eq = equation.balance;
            var eqState = '—';
            if (equation && typeof equation.balance === 'number' && typeof equation.target === 'number') {
                var delta = Math.abs(equation.balance - equation.target);
                eqState = delta <= (equation.tolerance || 0) ? 'STABLE' : 'ADJUSTING';
            }
            setText('kpi-eq', typeof eq === 'number' ? eq.toFixed(3) : (eq != null ? String(eq) : '—'));
            setText('kpi-eq-state', eqState);

            // The invariants decide the load: high CPU or ADJUSTING equilibrium
            // puts the shell in backoff (slower polls, optional calls skipped).
            var cpu = sys && typeof sys.cpu_percent === 'number' ? sys.cpu_percent : 0;
            var wasBackoff = thermal.backoff;
            thermal.cpu = cpu;
            if (lastCorrection && lastCorrection.action === 'backoff') thermal.backoff = true;
            else if (cpu >= 75 || eqState === 'ADJUSTING') thermal.backoff = true;
            else if (cpu <= 55 && eqState === 'STABLE') thermal.backoff = false;
            thermal.reason = thermal.backoff ? ('cpu ' + Math.round(cpu) + '% · ' + eqState) : 'nominal';
            if (wasBackoff !== thermal.backoff) {
                scheduleFast();
                scheduleSlow();
            }

            // Homeostasis: live stability from the wave function + CPU load.
            var stability = wave && typeof wave.stability === 'number' ? wave.stability : null;
            var trend = wave && wave.trend ? String(wave.trend) : '—';
            var homeoState = stability == null ? '—'
                : (stability >= 0.8 && trend !== 'diverging' ? 'STABLE' : 'ADJUSTING');
            setText('kpi-homeo', stability != null ? (stability * 100).toFixed(1) + '%' : '—');
            setText('kpi-homeo-state', homeoState + (trend !== '—' ? ' · ' + trend : ''));

            var route = (sacred && (sacred.router || sacred.routing || sacred)) || {};
            facts('facts-router', [
                ['Equilibrium', eq != null ? esc(String(eq)) : '—'],
                ['State', eqState !== '—' ? '<span class="badge ' + (eqState === 'STABLE' ? 'ok' : 'bad') + '">' + esc(eqState) + '</span>' : '—'],
                ['Balance / target', equation ? esc(String(equation.balance) + ' / ' + String(equation.target)) : '—'],
                ['Tolerance', equation ? esc(String(equation.tolerance)) : '—'],
                ['Ψ / Ψ²', wave ? esc(String(wave.Psi) + ' / ' + String(wave.Psi_squared)) : '—'],
                ['Homeostasis', stability != null ? esc((stability * 100).toFixed(1) + '% · ' + homeoState + ' · ' + trend) : '—'],
                ['Intent', route.intent ? esc(String(route.intent)) : '—'],
                ['Biome', route.biome ? esc(String(route.biome)) : '—'],
                ['Verdict', route.verdict ? esc(String(route.verdict)) : '—'],
                ['Hotwords', route.hotwords_loaded != null ? esc(String(route.hotwords_loaded)) : '—'],
                ['Thermal', esc(thermal.reason)],
                ['Correction', lastCorrection ? esc(lastCorrection.action + ' · ' + (lastCorrection.reasons || []).join(',') + ' · score ' + lastCorrection.score) : '—'],
            ]);
        } finally {
            fastBusy = false;
        }
    }

    async function refreshSlow() {
        if (!currentUser || currentRoute !== 'desktop' && currentRoute !== 'home' || slowBusy) return;
        slowBusy = true;
        try {
            function opt(call) {
                return thermal.backoff ? Promise.resolve(null) : call();
            }
            var results = await Promise.allSettled([
                gateGet('/api/webos/services'),
                gateGet('/api/webos/cortex/stats'),
                gateGet('/api/webos/dsk/status'),
                opt(function () { return gateGet('/api/webos/system/storage'); }),
                opt(function () { return gateGet('/api/webos/system/hardware'); }),
                opt(function () { return gateGet('/api/webos/telemetry/events?limit=6'); }),
                opt(function () { return gateGet('/api/webos/services/atc/config'); }),
                opt(function () { return gateGet('/api/webos/citadel/security/status'); }),
                opt(function () { return gateGet('/api/webos/v1/dsk/stats'); }),
                opt(function () { return gateGet('/api/webos/svc/dsk/immudb/verify'); }),
                opt(function () { return gateGet('/api/webos/svc/dsk/immudb/entries?limit=10'); }),
                opt(function () { return gateGet('/api/webos/v6/wave-function'); }),
                opt(function () { return gateGet('/api/webos/sacred/equation'); }),
                opt(function () { return gateGet('/api/webos/v6/certified_invariants'); }),
                opt(function () { return gateGet('/api/webos/knowledge/bosonic'); }),
                opt(function () { return gateGet('/api/webos/cache/stats'); }),
                opt(function () { return gateGet('/api/webos/cache/keys?pattern=*'); }),
                opt(function () { return gateGet('/api/webos/system/physics'); })
            ]);
            if (!currentUser || currentRoute !== 'desktop' && currentRoute !== 'home') return;

            var services = (results[0].status === 'fulfilled' && results[0].value.services) || [];
            var cortex = results[1].status === 'fulfilled' ? results[1].value : null;
            var dsk = results[2].status === 'fulfilled' ? results[2].value : null;
            var storage = results[3].status === 'fulfilled' ? results[3].value : null;
            var hw = results[4].status === 'fulfilled' ? results[4].value : null;
            var events = (results[5].status === 'fulfilled' && results[5].value.events) || [];
            var atc = results[6].status === 'fulfilled' ? results[6].value : null;
            var sec = results[7].status === 'fulfilled' ? results[7].value : null;
            var dskStats = results[8].status === 'fulfilled' ? results[8].value : null;
            var wave = results[9].status === 'fulfilled' ? results[9].value : null;
            var equation = results[10].status === 'fulfilled' ? results[10].value : null;
            var invariants = results[11].status === 'fulfilled' ? results[11].value : null;
            var bosonic = results[12].status === 'fulfilled' ? results[12].value : null;
            var immuVerify = results[13].status === 'fulfilled' ? results[13].value : null;
            var immuEntries = results[14].status === 'fulfilled' ? results[14].value : null;
            var cache = results[15].status === 'fulfilled' ? results[15].value : null;
            var keys = results[16].status === 'fulfilled' ? ((results[16].value && results[16].value.keys) || []) : [];
            var physics = results[17].status === 'fulfilled' ? results[17].value : null;
            if (physics && physics.correction) {
                lastCorrection = physics.correction;
                thermal.backoff = physics.correction.action === 'backoff';
                thermal.reason = 'physics: ' + ((physics.correction.reasons || []).join(',') || 'nominal') +
                    ' · cpu ' + Math.round(thermal.cpu) + '%';
            }
            if (!thermal.backoff) {
                var hit = cache && typeof cache.hit_rate === 'number' ? cache.hit_rate : null;
                setText('kpi-cache', hit != null ? hit.toFixed(1) + '% · ' + keys.length + ' keys' : '—');
            }

            var up = services.filter(function (s) { return s && s.status === 'running'; }).length;
            setText('kpi-services', services.length ? up + ' / ' + services.length : '—');
            setText('kpi-disk', storage && typeof storage.percent === 'number'
                ? Math.round(storage.percent) + '% · ' + storage.used_gb + '/' + storage.total_gb + ' GB'
                : '—');

            var list = el('service-list');
            if (list) {
                if (!services.length) {
                    list.innerHTML = '<p class="muted">No service report — the gate may be degraded.</p>';
                } else {
                    var order = ['trinity', 'ckm', 'operator'];
                    var labels = { trinity: 'TRINITY — Rust', ckm: 'CKM — Python', operator: 'Operator' };
                    list.innerHTML = order.map(function (layer) {
                        var rows = services.filter(function (s) { return (s.layer || 'ckm') === layer; });
                        if (!rows.length) return '';
                        return '<p class="muted layer-label">' + labels[layer] + '</p>' + rows.map(function (s) {
                            var running = s.status === 'running';
                            return '<div class="service-row">' +
                                '<span class="dot ' + (running ? 'on' : 'off') + '"></span>' +
                                '<span class="service-name">' + esc(s.display || s.name) + '</span>' +
                                '<span class="service-meta">' + esc((s.port ? ':' + s.port : (s.kind === 'pole' ? 'rust' : 'socket')) +
                                    (s.cores ? ' · ' + s.cores : '') + (s.pid ? ' · pid ' + s.pid : '')) + '</span>' +
                                '<span class="badge ' + (running ? 'ok' : 'bad') + '">' + esc(s.status) + '</span>' +
                                '</div>';
                        }).join('');
                    }).join('');
                }
            }

            var poleC = svcByName(services, 'trinity_pole_c');
            var poleK = svcByName(services, 'trinity_pole_k');
            var poleM = svcByName(services, 'trinity_pole_m');
            var citadel = svcByName(services, 'rust_citadel');
            var bifrost = svcByName(services, 'bifrost');
            var redka = svcByName(services, 'redka');
            facts('facts-trinity', [
                ['Pole C', statusText(poleC)],
                ['Pole K', statusText(poleK)],
                ['Pole M', statusText(poleM)],
                ['Citadel (Rust)', statusText(citadel)],
                ['Bifrost', statusText(bifrost)],
                ['REDKA', statusText(redka)],
                ['PQC', sec ? esc(String(sec.pqc_mode || sec.pqc || '—')) : '—'],
                ['Audit chain', sec ? (sec.audit_chain_valid ? '<span class="badge ok">VALID</span>' : '<span class="badge bad">INVALID</span>') : '—']
            ]);

            var cortexSvc = svcByName(services, 'cortex');
            var dskSvc = svcByName(services, 'dsk');
            var poleMDaemon = svcByName(services, 'pole_m');
            facts('facts-ckm', [
                ['Cortex', statusText(cortexSvc)],
                ['DSK', statusText(dskSvc)],
                ['Pole M Daemon', statusText(poleMDaemon)],
                ['DSK leg', dsk && dsk._leg ? esc(String(dsk._leg)) : '—'],
                ['OOC', dsk && dsk.ooc_state ? esc(String(dsk.ooc_state)) : '—'],
                ['Bifrost', cortex && cortex.bifrost != null ? esc(String(cortex.bifrost)) : '—'],
                ['Validations', dskStats && dskStats.stats ? esc(String(dskStats.stats.total_validations != null ? dskStats.stats.total_validations : '—')) : '—'],
                ['Approvals / vetoes', dskStats && dskStats.stats ? esc(String(dskStats.stats.approvals) + ' / ' + String(dskStats.stats.vetoes)) : '—'],
                ['ImmuDB', immuVerify ? (immuVerify.ok ? '<span class="badge ok">CHAIN OK</span>' : '<span class="badge bad">BROKEN</span>') + ' ' + esc(String(immuVerify.checked)) : '—'],
                ['ImmuDB entries', immuEntries && immuEntries.stats ? esc(String(immuEntries.stats.ledger_count)) : '—']
            ]);

            facts('facts-llm', [
                ['ATC', atc ? esc(atc.status || '—') : '—'],
                ['PID', atc && atc.pid ? esc(String(atc.pid)) : '—'],
                ['Port', atc && atc.config ? esc(String(atc.config.port || '—')) : '—'],
                ['Log', atc && atc.config ? esc(atc.config.log || '—') : '—']
            ]);

            var alerts = [];
            services.forEach(function (s) {
                if (s && s.status !== 'running') {
                    alerts.push({ level: s.kind === 'pole' ? 'bad' : 'warn',
                        text: (s.display || s.name) + ' is ' + s.status });
                }
            });
            if (atc && atc.status !== 'running') {
                alerts.push({ level: 'warn', text: 'ATC (LLM) is ' + (atc.status || 'unknown') });
            }
            if (sec && sec.pqc_mode === 'hmac-sha512-simulator') {
                alerts.push({ level: 'warn', text: 'Citadel PQC: HMAC-SHA512 simulator (liboqs absent)' });
            }
            if (sec && sec.audit_chain_valid === false) {
                alerts.push({ level: 'warn', text: 'Citadel audit chain invalid' });
            }
            var alertBox = el('dash-alerts');
            if (alertBox) {
                alertBox.innerHTML = alerts.length
                    ? alerts.map(function (a) {
                        return '<p class="alert-item"><span class="badge ' + a.level + '">' +
                            esc(a.level === 'bad' ? 'DOWN' : 'WARN') + '</span> ' + esc(a.text) + '</p>';
                    }).join('')
                    : '<p class="muted">No alert — all services running.</p>';
            }

            var activity = el('dash-activity');
            if (activity) {
                activity.innerHTML = events.length
                    ? '<div class="service-list">' + events.map(function (ev) {
                        return '<div class="service-row"><span class="dot"></span>' +
                            '<span class="service-name">' + esc(ev.service || '—') + '</span>' +
                            '<span class="service-meta">' + esc(ev.level || '') + '</span>' +
                            '<span class="service-meta">' + esc(short(ev.message, 70)) + '</span></div>';
                    }).join('') + '</div>'
                    : '<p class="muted">No recent event.</p>';
            }

            var inv = (invariants && invariants.certified_invariants) || {};
            var invList = Object.keys(inv);
            var invFailed = invList.filter(function (k) {
                var v = inv[k];
                return v && (v.pass === false || v.compliant === false);
            });
            var summary = (invariants && invariants.summary) || {};
            facts('facts-physics', [
                ['Ψ', wave ? esc(String(wave.Psi)) : '—'],
                ['Ψ²', wave ? esc(String(wave.Psi_squared)) : '—'],
                ['σ²', wave ? esc(String(wave.sigma_squared)) : '—'],
                ['G_iAc', wave ? esc(String(wave.G_iAc)) : '—'],
                ['φ', lastSacred ? esc(String(lastSacred.phi)) : (wave ? esc(String(wave.phi)) : '—')],
                ['π', lastSacred ? esc(String(lastSacred.pi)) : '—'],
                ['L = T − V', lastSacred && lastSacred.lagrangian != null ? esc(String(lastSacred.lagrangian)) : (wave && wave.lagrangian != null ? esc(String(wave.lagrangian)) : '—')],
                ['Superposition', lastSacred ? esc(String(lastSacred.superposition)) : '—'],
                ['Fractality', lastSacred ? esc(String(lastSacred.fractality)) : '—'],
                ['Laws', lastSacred && lastSacred.laws
                    ? esc(Object.keys(lastSacred.laws).filter(function (k) { return lastSacred.laws[k]; }).length + ' / ' + Object.keys(lastSacred.laws).length)
                    : '—'],
                ['Stability / trend', wave ? esc(String(wave.stability) + ' · ' + String(wave.trend)) : '—'],
                ['Equilibrium target', equation ? esc(String(equation.target)) : '—'],
                ['Tolerance', equation ? esc(String(equation.tolerance)) : '—'],
                ['Balance', equation ? esc(String(equation.balance)) : '—'],
                ['Invariants', summary.compliant != null
                    ? (summary.compliant ? '<span class="badge ok">COMPLIANT</span>' : '<span class="badge bad">FAIL</span>') + ' ' + invList.length
                    : String(invList.length)],
                ['Failing', invFailed.length ? esc(invFailed.join(', ')) : 'none'],
                ['Bosonic', bosonic && bosonic.describe
                    ? esc(String(bosonic.describe.total_forces) + ' forces · ' + String(bosonic.describe.total_axes) + ' axes')
                    : '—'],
                ['Expected', bosonic && bosonic.describe
                    ? esc(String(bosonic.describe.expected_forces) + ' / ' + String(bosonic.describe.expected_axes))
                    : '—']
            ]);

            var storeRows = [];
            if (storage && storage.stores) {
                Object.keys(storage.stores).forEach(function (key) {
                    var s = storage.stores[key];
                    storeRows.push([key, s.exists ? esc(s.size_mb + ' MB') : '<span class="badge bad">missing</span>']);
                });
            }
            facts('facts-storage', [
                ['Mount', storage ? esc(storage.mount || '/L-OMEGA') : '—'],
                ['Used', storage ? esc(storage.used_gb + ' / ' + storage.total_gb + ' GB (' + storage.percent + '%)') : '—'],
                ['Free', storage ? esc(storage.free_gb + ' GB') : '—']
            ].concat(storeRows));

            facts('facts-hw', [
                ['Platform', hw && hw.platform ? esc(String(hw.platform)) : '—'],
                ['CPU', hw && hw.cpu ? esc(String(hw.cpu) + (hw.cores ? ' · ' + hw.cores + ' cores' : '')) : '—'],
                ['RAM', hw && hw.ram_gb ? esc(String(hw.ram_gb) + ' GB') : '—'],
                ['Storage', hw && hw.storage ? esc(String(hw.storage)) : '—'],
                ['Kernel', hw && hw.kernel ? esc(String(hw.kernel)) : '—'],
                ['WebGL', hw && hw.webgl ? '<span class="badge ok">ON</span>' : '<span class="badge bad">OFF</span>']
            ]);
        } finally {
            slowBusy = false;
        }
    }

    function refreshAll() {
        refreshFast().catch(function () { /* the gate re-arms on 401 */ });
        refreshSlow().catch(function () { /* the gate re-arms on 401 */ });
    }

    function setText(id, text) {
        var node = el(id);
        if (node) node.textContent = text;
    }

    // ── Apps ──────────────────────────────────────────────────────────────
    async function renderApps() {
        var view = el('view');
        if (!view) return;
        view.innerHTML = [
            '<section class="page">',
            '  <header class="page-head"><h2>Apps</h2>',
            '    <p>Optional surfaces, each a standalone document. Nothing here is part of the OS core.</p></header>',
            '  <div id="apps-body"><p class="muted">Loading the catalog…</p></div>',
            '</section>'
        ].join('\n');

        var body = el('apps-body');
        try {
            var res = await fetch(CATALOG_URL, { cache: 'no-store' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            var data = await res.json();
            var apps = (data && Array.isArray(data.apps)) ? data.apps : [];
            appCatalog = apps;
            apps = apps.filter(function (app) { return !app.native && (!app.edition || app.edition === EDITION || app.edition === 'both'); });
            if (!apps.length) throw new Error('empty catalog');

            var groups = {};
            apps.forEach(function (app) {
                var key = app.category || 'Applications';
                (groups[key] = groups[key] || []).push(app);
            });

            body.innerHTML = Object.keys(groups).map(function (category) {
                return '<section class="app-group"><h3>' + esc(category) + '</h3>' +
                    '<div class="app-grid">' +
                    groups[category].map(function (app) {
                        var color = app.color || '#00D4AA';
                        var icon = app.icon || 'fa-plug';
                        return '<article class="app-card">' +
                            '<div class="app-icon" style="color:' + esc(color) + '"><i class="fas ' + esc(icon) + '"></i></div>' +
                            '<div class="app-info"><h4>' + esc(app.name || app.id) + '</h4>' +
                            '<p>' + esc(app.description || '') + '</p></div>' +
                            '<button class="btn" type="button" data-open="' + esc(appUrl(app.url)) + '" data-app="' + esc(app.id) + '">Open</button>' +
                            '</article>';
                    }).join('') +
                    '</div></section>';
            }).join('');

            Array.prototype.forEach.call(body.querySelectorAll('[data-open]'), function (btn) {
                btn.addEventListener('click', function () {
                    openApp(btn.getAttribute('data-open'), btn.getAttribute('data-app'));
                });
            });
        } catch (e) {
            body.innerHTML = '<div class="empty"><p>The app catalog could not be read.</p>' +
                '<button class="btn" type="button" id="apps-retry">Retry</button></div>';
            var retry = el('apps-retry');
            if (retry) retry.addEventListener('click', renderApps);
        }
    }

    // ── Built-in apps (catalog entries flagged builtin/default) ───────────
    // The shell hardcodes no application: these are the catalog entries the
    // OS ships with, pinned in the left bar and opened as standalone docs.
    async function renderBuiltins() {
        var host = el('builtin-apps');
        if (!host) return;
        try {
            var res = await fetch(CATALOG_URL, { cache: 'no-store' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            var data = await res.json();
            var apps = ((data && data.apps) || []).filter(function (app) {
                return (app.builtin || app.default) && !app.native && (!app.edition || app.edition === EDITION || app.edition === 'both');
            });
            if (!apps.length) { host.innerHTML = ''; return; }
            host.innerHTML = '<div class="nav-label">Built-in</div>' + apps.map(function (app) {
                var icon = app.icon || 'fa-plug';
                var color = app.color || '';
                return '<button class="nav-btn builtin-btn" type="button" data-open="' + esc(appUrl(app.url)) + '" data-app="' + esc(app.id) + '"' +
                    ' title="' + esc(app.description || app.name || app.id) + '"' +
                    (color ? ' style="color:' + esc(color) + '"' : '') + '>' +
                    '<i class="fas ' + esc(icon) + '" aria-hidden="true"></i>' +
                    '<span>' + esc(app.name || app.id) + '</span></button>';
            }).join('');
            Array.prototype.forEach.call(host.querySelectorAll('[data-open]'), function (btn) {
                btn.addEventListener('click', function () {
                    openApp(btn.getAttribute('data-open'), btn.getAttribute('data-app'));
                });
            });
        } catch (e) {
            host.innerHTML = '';
        }
    }

    // ── Settings menu (left bar dropdown) ─────────────────────────────────
    var SETTINGS_TARGETS = {
        account: 'settings-account', system: 'settings-system', trinity: 'settings-trinity',
        services: 'settings-services', actions: 'settings-actions', cache: 'settings-cache',
        security: 'settings-security', db: 'settings-db-details', knowledge: 'settings-knowledge-details',
        docs: 'settings-docs-details', dsk: 'settings-dsk-details', metrics: 'settings-metrics-details',
        runtime: 'settings-runtime-details', tech: 'settings-tech-details', logs: 'settings-logs-details',
        telemetry: 'settings-telemetry-details', backup: 'settings-backup-card', about: 'settings-about'
    };

    function scrollSettings() {
        if (!pendingSettings) return;
        var target = el(SETTINGS_TARGETS[pendingSettings] || '');
        pendingSettings = null;
        if (!target) return;
        if (target.tagName === 'DETAILS') target.open = true;
        setTimeout(function () {
            try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* ignore */ }
        }, 60);
    }

    function wireSettingsMenu() {
        if (settingsMenuWired) return;
        var group = document.querySelector('.nav-group');
        var toggle = el('settings-toggle');
        if (!group || !toggle) return;
        settingsMenuWired = true;
        toggle.addEventListener('click', function (event) {
            event.preventDefault();
            var open = group.classList.toggle('open');
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (window.location.hash !== '#/settings') window.location.hash = '#/settings';
        });
        Array.prototype.forEach.call(document.querySelectorAll('[data-settings]'), function (button) {
            button.addEventListener('click', function () {
                pendingSettings = button.getAttribute('data-settings');
                if (window.location.hash !== '#/settings') window.location.hash = '#/settings';
                else scrollSettings();
            });
        });
    }

    // ── Settings ──────────────────────────────────────────────────────────
    // Every control maps to a real gate route in ckm_api.py. Read-only
    // sections load when Settings opens; the expensive ones (database, logs,
    // telemetry, per-service logs) load only when their <details> expands, so
    // opening Settings never bursts the four gate threads.
    var settingsLoaded = {};
    var settingsTrinityOriginal = {};

    function settingsErr(error) {
        return '<p class="notice error">' + esc(error && error.message ? error.message : String(error)) + '</p>';
    }

    function settingsLoading(id) {
        var node = el(id);
        if (node) node.innerHTML = '<p class="muted">Loading…</p>';
    }

    function settingsSet(id, html) {
        var node = el(id);
        if (node) node.innerHTML = html;
    }

    function kv(pairs) {
        return '<dl class="facts">' + pairs.map(function (pair) {
            return '<dt>' + esc(pair[0]) + '</dt><dd>' + pair[1] + '</dd>';
        }).join('') + '</dl>';
    }

    function dataTable(columns, rows) {
        if (!rows || !rows.length) return '<p class="muted">No rows.</p>';
        var head = columns.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('');
        var body = rows.map(function (row) {
            return '<tr>' + row.map(function (cell) { return '<td>' + esc(cell) + '</td>'; }).join('') + '</tr>';
        }).join('');
        return '<div class="table-wrap"><table class="data-table"><thead><tr>' + head +
            '</tr></thead><tbody>' + body + '</tbody></table></div>';
    }

    function confirmHigh(what) {
        return window.confirm('HIGH RISK — ' + what +
            '\n\nThis action is restricted and written to the audit ledger. Continue?');
    }

    function wireDetails(detailsId, bodyId, loader) {
        var details = el(detailsId);
        if (!details) return;
        details.addEventListener('toggle', function () {
            if (details.open && !settingsLoaded[bodyId]) {
                settingsLoaded[bodyId] = true;
                loader();
            }
        });
    }

    function renderSettings() {
        var view = el('view');
        if (!view) return;
        var user = currentUser || {};
        var grant = grantOf(user);
        var rbac = grant.rbac || {};
        settingsLoaded = {};

        view.innerHTML = [
            '<section class="page">',
            '  <header class="page-head"><h2>Settings</h2>',
            '    <p>Session, Citadel grant, TRINITY configuration and complete system management. Every control is a real gate route.</p>',
            '    <div class="actions" style="margin-top:10px"><button class="btn" type="button" id="settings-refresh"><i class="fas fa-sync"></i> Refresh</button></div></header>',

            '  <div class="grid-2">',
            '    <article class="card" id="settings-account"><h3>Account</h3><dl class="facts">',
            '      <dt>Principal</dt><dd>' + esc(user.username) + '</dd>',
            '      <dt>Role</dt><dd>' + esc(user.role) + '</dd>',
            '      <dt>Session</dt><dd><code>' + esc(short(user.token, 8)) + '</code></dd>',
            '    </dl><div class="actions" style="margin-top:12px">',
            '      <button class="btn" type="button" id="settings-lock"><i class="fas fa-lock"></i> Lock</button>',
            '      <button class="btn danger" type="button" id="settings-logout"><i class="fas fa-sign-out-alt"></i> Log out</button>',
            '    </div></article>',
            '    <article class="card"><h3>Citadel grant</h3><dl class="facts">',
            '      <dt>Decision</dt><dd>' + (grant.granted ? '<span class="badge ok">GRANTED</span>' : '<span class="badge bad">DENIED</span>') + '</dd>',
            '      <dt>Authority</dt><dd>' + esc(rbac.authority || '—') + '</dd>',
            '      <dt>Quadrants</dt><dd>' + esc((rbac.quadrants || []).join(' · ') || '—') + '</dd>',
            '      <dt>ooc / physical</dt><dd>' + esc(String(grant.ooc_level || '—') + ' / ' + String(grant.physical_level || '—')) + '</dd>',
            '      <dt>HMAC</dt><dd><code>' + esc(short(grant.hmac_chain, 18)) + '</code></dd>',
            '      <dt>PQC</dt><dd><code>' + esc(short(grant.pqc_signature, 18)) + '</code></dd>',
            '      <dt>Leg</dt><dd>' + esc(grant._leg || '—') + '</dd>',
            '    </dl></article>',
            '  </div>',

            '  <article class="card" id="settings-system" style="margin-bottom:14px"><h3>System</h3>',
            '    <div id="settings-system-body"><p class="muted">Loading…</p></div></article>',

            '  <article class="card" id="settings-trinity" style="margin-bottom:14px"><h3>TRINITY configuration</h3>',
            '    <p class="muted">Writes merge into <code>L-OMEGA/core/trinity_config.json</code> — never replace. Applying is HIGH risk and audited.</p>',
            '    <form id="settings-trinity-form">',
            '      <div id="settings-trinity-body"><p class="muted">Loading…</p></div>',
            '      <div class="actions" style="margin-top:12px"><button class="btn" type="submit"><i class="fas fa-save"></i> Apply configuration</button>' +
            '        <button class="btn" type="button" id="settings-export"><i class="fas fa-download"></i> Export JSON</button></div>',
            '    </form></article>',

            '  <article class="card" id="settings-services" style="margin-bottom:14px"><h3>Services</h3>',
            '    <div id="settings-services-body"><p class="muted">Loading…</p></div></article>',

            '  <article class="card" id="settings-actions" style="margin-bottom:14px"><h3>Actions &amp; risk</h3>',
            '    <div id="settings-actions-body"><p class="muted">Loading…</p></div></article>',

            '  <div class="grid-2">',
            '    <article class="card" id="settings-cache"><h3>Cache — REDKA</h3><div id="settings-cache-body"><p class="muted">Loading…</p></div></article>',
            '    <article class="card" id="settings-security"><h3>Security &amp; compliance</h3><div id="settings-security-body"><p class="muted">Loading…</p></div></article>',
            '  </div>',

            '  <details class="card settings-details" id="settings-db-details" style="margin-bottom:14px">',
            '    <summary>Database</summary><div id="settings-db-body"><p class="muted">Expand to load.</p></div></details>',

            '  <details class="card settings-details" id="settings-knowledge-details" style="margin-bottom:14px">',
            '    <summary>Knowledge &amp; Alexandria</summary><div id="settings-knowledge-body"><p class="muted">Expand to load.</p></div></details>',

            '  <details class="card settings-details" id="settings-docs-details" style="margin-bottom:14px">',
            '    <summary>Documents &amp; ingestion</summary><div id="settings-docs-body"><p class="muted">Expand to load.</p></div></details>',

            '  <details class="card settings-details" id="settings-dsk-details" style="margin-bottom:14px">',
            '    <summary>DSK &amp; ReflexWall</summary><div id="settings-dsk-body"><p class="muted">Expand to load.</p></div></details>',

            '  <details class="card settings-details" id="settings-metrics-details" style="margin-bottom:14px">',
            '    <summary>Certified metrics</summary><div id="settings-metrics-body"><p class="muted">Expand to load.</p></div></details>',

            '  <details class="card settings-details" id="settings-runtime-details" style="margin-bottom:14px">',
            '    <summary>Transport &amp; runtime</summary><div id="settings-runtime-body"><p class="muted">Expand to load.</p></div></details>',

            '  <details class="card settings-details" id="settings-tech-details" style="margin-bottom:14px">',
            '    <summary>Tech surface</summary><div id="settings-tech-body"><p class="muted">Expand to load.</p></div></details>',

            '  <details class="card settings-details" id="settings-logs-details" style="margin-bottom:14px">',
            '    <summary>Logs &amp; audit</summary><div id="settings-logs-body"><p class="muted">Expand to load.</p></div></details>',

            '  <details class="card settings-details" id="settings-telemetry-details" style="margin-bottom:14px">',
            '    <summary>Telemetry</summary><div id="settings-telemetry-body"><p class="muted">Expand to load.</p></div></details>',

            '  <div class="grid-2">',
            '    <article class="card" id="settings-backup-card"><h3>Backup</h3>',
            '      <p class="muted">Snapshots the mutable stores under <code>L-OMEGA/archive/backups/</code> with a SHA-256 manifest. HIGH risk, audited.</p>',
            '      <div class="actions"><button class="btn danger" type="button" id="settings-backup"><i class="fas fa-database"></i> Create backup</button></div>',
            '      <div id="settings-backup-result" style="margin-top:10px"></div></article>',
            '    <article class="card" id="settings-about"><h3>About</h3><dl class="facts">',
            '      <dt>Surface</dt><dd>CitadelOS Web Edition · <code>:9000</code></dd>',
            '      <dt>Gate</dt><dd><code>' + esc(window.IAC_API_ORIGIN) + '</code></dd>',
            '      <dt>Service worker</dt><dd><code>citadelos-v44</code></dd>',
            '      <dt>Applications</dt><dd><button class="link" type="button" id="settings-apps">App catalog</button></dd>',
            '    </dl><div class="actions" style="margin-top:12px"><button class="btn hidden" type="button" id="settings-install"><i class="fas fa-download"></i> Install CitadelOS</button></div></article>',
            '  </div>',
            '</section>'
        ].join('\n');

        var lock = el('settings-lock');
        if (lock) lock.addEventListener('click', lockSession);
        var out = el('settings-logout');
        if (out) out.addEventListener('click', logout);
        var apps = el('settings-apps');
        if (apps) apps.addEventListener('click', function () { window.location.hash = '#/apps'; });
        var install = el('settings-install');
        if (install) {
            if (installPrompt) install.classList.remove('hidden');
            install.addEventListener('click', function () {
                if (!installPrompt) return;
                installPrompt.prompt();
                installPrompt = null;
                install.classList.add('hidden');
            });
        }

        var trinityForm = el('settings-trinity-form');
        if (trinityForm) trinityForm.addEventListener('submit', submitTrinity);
        var refresh = el('settings-refresh');
        if (refresh) refresh.addEventListener('click', renderSettings);
        var exportConfig = el('settings-export');
        if (exportConfig) exportConfig.addEventListener('click', exportTrinity);
        var backup = el('settings-backup');
        if (backup) backup.addEventListener('click', createBackup);

        wireDetails('settings-db-details', 'settings-db-body', loadSettingsDatabase);
        wireDetails('settings-knowledge-details', 'settings-knowledge-body', loadSettingsKnowledge);
        wireDetails('settings-docs-details', 'settings-docs-body', loadSettingsDocuments);
        wireDetails('settings-dsk-details', 'settings-dsk-body', loadSettingsDsk);
        wireDetails('settings-metrics-details', 'settings-metrics-body', loadSettingsMetrics);
        wireDetails('settings-runtime-details', 'settings-runtime-body', loadSettingsRuntime);
        wireDetails('settings-tech-details', 'settings-tech-body', loadSettingsTech);
        wireDetails('settings-logs-details', 'settings-logs-body', loadSettingsLogs);
        wireDetails('settings-telemetry-details', 'settings-telemetry-body', loadSettingsTelemetry);

        loadSettingsSystem();
        loadSettingsTrinity();
        loadSettingsServices();
        loadSettingsActions();
        loadSettingsSecurity();
        loadSettingsCache();
        scrollSettings();
    }

    // ── Settings: system ─────────────────────────────────────────────────
    async function loadSettingsSystem() {
        settingsLoading('settings-system-body');
        var calls = [
            gateGet('/api/webos/system/stats'),
            gateGet('/api/webos/system/hardware'),
            gateGet('/api/webos/config/status'),
            gateGet('/api/webos/health/optimizations'),
            gateGet('/api/webos/system/storage')
        ];
        var results = await Promise.allSettled(calls);
        var html = '';
        var labels = ['System stats', 'Hardware', 'Config status', 'Optimizations', 'Storage — /L-OMEGA'];
        results.forEach(function (result, index) {
            html += '<p class="muted">' + labels[index] + '</p>';
            if (result.status === 'fulfilled') {
                html += '<pre class="log-view">' + esc(JSON.stringify(result.value, null, 2)) + '</pre>';
            } else {
                html += settingsErr(result.reason);
            }
        });
        settingsSet('settings-system-body', html);
    }

    // ── Settings: TRINITY configuration ──────────────────────────────────
    function exportTrinity() {
        var payload = JSON.stringify(settingsTrinityOriginal || {}, null, 2);
        try {
            var blob = new Blob([payload], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var link = document.createElement('a');
            link.href = url;
            link.download = 'trinity_config.json';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
        } catch (error) {
            settingsSet('settings-trinity-body', settingsErr(error));
        }
    }

    function trinityField(key, value) {
        var id = 'trinity-' + key;
        var label = '<span>' + esc(key) + (value !== null && typeof value === 'object' ? ' <em>JSON</em>' : '') + '</span>';
        if (typeof value === 'boolean') {
            return '<label class="field">' + label + '<input type="checkbox" id="' + id + '" data-key="' + esc(key) + '"' + (value ? ' checked' : '') + '></label>';
        }
        if (value !== null && typeof value === 'object') {
            return '<label class="field">' + label + '<textarea id="' + id + '" data-key="' + esc(key) + '" rows="3">' + esc(JSON.stringify(value, null, 2)) + '</textarea></label>';
        }
        if (typeof value === 'number') {
            return '<label class="field">' + label + '<input type="number" step="any" id="' + id + '" data-key="' + esc(key) + '" value="' + esc(value) + '"></label>';
        }
        return '<label class="field">' + label + '<input type="text" id="' + id + '" data-key="' + esc(key) + '" value="' + esc(value == null ? '' : value) + '"></label>';
    }

    async function loadSettingsTrinity() {
        settingsLoading('settings-trinity-body');
        try {
            var response = await gateGet('/api/webos/config/trinity');
            var config = (response && response.config) || {};
            settingsTrinityOriginal = JSON.parse(JSON.stringify(config));
            var keys = Object.keys(config);
            if (!keys.length) {
                keys = ['phi_balance', 'consciousness_cap', 'auto_elevate', 'sync_interval', 'bridge_timeout'];
                keys.forEach(function (key) { if (!(key in config)) config[key] = null; });
            }
            settingsSet('settings-trinity-body', '<div class="form-grid">' + keys.map(function (key) {
                return trinityField(key, config[key]);
            }).join('') + '</div>');
        } catch (error) {
            settingsSet('settings-trinity-body', settingsErr(error));
        }
    }

    async function submitTrinity(event) {
        event.preventDefault();
        var payload = {};
        var nodes = document.querySelectorAll('#settings-trinity-body [data-key]');
        Array.prototype.forEach.call(nodes, function (node) {
            var key = node.getAttribute('data-key');
            var original = settingsTrinityOriginal[key];
            var value;
            if (node.type === 'checkbox') {
                value = node.checked;
            } else if (node.tagName === 'TEXTAREA') {
                try { value = JSON.parse(node.value); } catch (e) { value = node.value; }
            } else if (typeof original === 'number') {
                value = node.value === '' ? original : Number(node.value);
                if (isNaN(value)) value = node.value;
            } else {
                value = node.value;
            }
            if (JSON.stringify(value) !== JSON.stringify(original)) payload[key] = value;
        });
        var changed = Object.keys(payload);
        if (!changed.length) {
            settingsSet('settings-trinity-body', '<p class="notice">No field changed.</p>');
            return;
        }
        if (!confirmHigh('apply TRINITY configuration: ' + changed.join(', '))) return;
        var body = el('settings-trinity-body');
        if (body) body.innerHTML = '<p class="muted">Applying…</p>';
        try {
            var result = await gateSend('POST', '/api/webos/config/trinity', payload);
            var updated = (result && result.fields_updated) || changed;
            settingsSet('settings-trinity-body', '<p class="notice ok">Saved ' + esc(updated.join(', ')) + '.</p>');
            loadSettingsTrinity();
        } catch (error) {
            settingsSet('settings-trinity-body', settingsErr(error));
        }
    }

    // ── Settings: services ───────────────────────────────────────────────
    async function loadSettingsServices() {
        settingsLoading('settings-services-body');
        try {
            var data = await gateGet('/api/webos/services');
            var services = (data && data.services) || [];
            var rows = services.map(function (svc) {
                var running = svc.status === 'running';
                return '<div class="service-row" data-service="' + esc(svc.name) + '">' +
                    '<span class="dot ' + (running ? 'on' : 'off') + '"></span>' +
                    '<span class="service-name">' + esc(svc.display || svc.name) + '</span>' +
                    '<span class="service-meta">' + esc((svc.port ? ':' + svc.port : (svc.kind === 'atc' ? 'atc' : (svc.kind === 'pole' ? 'rust' : 'socket'))) + ' · ' + (svc.cores || 'any') + ' · ' + (svc.pid ? 'pid ' + svc.pid : 'stopped') + (svc.layer ? ' · ' + svc.layer : '') + (svc.log ? ' · ' + svc.log : '')) + '</span>' +
                    '<span class="actions">' +
                    '<button class="btn" type="button" data-act="config">Config</button>' +
                    '<button class="btn" type="button" data-act="start">Start</button>' +
                    '<button class="btn danger" type="button" data-act="stop">Stop</button>' +
                    '<button class="btn" type="button" data-act="restart">Restart</button>' +
                    '<button class="btn" type="button" data-act="logs">Logs</button>' +
                    '</span></div>';
            }).join('');
            settingsSet('settings-services-body', '<div class="service-list">' + rows + '</div><div id="settings-service-logs"></div>');
            wireServiceButtons();
        } catch (error) {
            settingsSet('settings-services-body', settingsErr(error));
        }
    }

    function wireServiceButtons() {
        var body = el('settings-services-body');
        if (!body) return;
        Array.prototype.forEach.call(body.querySelectorAll('[data-act]'), function (button) {
            button.addEventListener('click', function () {
                var row = button.closest ? button.closest('.service-row') : null;
                var name = row && row.getAttribute('data-service');
                var action = button.getAttribute('data-act');
                if (!name) return;
                if (action === 'logs') { showServiceLogs(name); return; }
                if (action === 'config') { showServiceConfig(name); return; }
                if (action !== 'start' && !confirmHigh(action + ' service ' + name)) return;
                serviceAction(name, action);
            });
        });
    }

    async function serviceAction(name, action) {
        var logs = el('settings-service-logs');
        try {
            var result = await gateSend('POST', '/api/webos/services/' + encodeURIComponent(name) + '/' + action, {});
            var line = '<p class="notice ok">' + esc(name + ': ' + action + ' → ' + JSON.stringify(result)) + '</p>';
            if (logs) logs.innerHTML = line;
            loadSettingsServices();
        } catch (error) {
            if (logs) logs.innerHTML = settingsErr(error);
        }
    }

    async function showServiceConfig(name) {
        var logs = el('settings-service-logs');
        if (!logs) return;
        logs.innerHTML = '<p class="muted">Loading ' + esc(name) + ' config…</p>';
        try {
            var data = await gateGet('/api/webos/services/' + encodeURIComponent(name) + '/config');
            logs.innerHTML = '<p class="muted">' + esc(name) + ' · ' + esc(data.status) + ' · log <code>' +
                esc((data.config && data.config.log) || '—') + '</code></p>' +
                '<pre class="log-view">' + esc(JSON.stringify(data, null, 2)) + '</pre>';
        } catch (error) {
            logs.innerHTML = settingsErr(error);
        }
    }

    async function showServiceLogs(name) {
        var logs = el('settings-service-logs');
        if (!logs) return;
        logs.innerHTML = '<p class="muted">Loading ' + esc(name) + ' logs…</p>';
        try {
            var data = await gateGet('/api/webos/services/' + encodeURIComponent(name) + '/logs');
            var lines = (data && data.logs) || [];
            logs.innerHTML = '<p class="muted">' + esc(name) + ' · last ' + lines.length + ' lines</p>' +
                '<pre class="log-view">' + esc(lines.join('\n')) + '</pre>';
        } catch (error) {
            logs.innerHTML = settingsErr(error);
        }
    }

    // ── Settings: actions & risk ─────────────────────────────────────────
    async function loadSettingsActions() {
        settingsLoading('settings-actions-body');
        var results = await Promise.allSettled([
            gateGet('/api/webos/actions/pending'),
            gateGet('/api/webos/actions/risk')
        ]);
        var pending = results[0].status === 'fulfilled' ? (results[0].value.pending || []) : [];
        var risk = results[1].status === 'fulfilled' ? results[1].value : null;
        var html = '';
        if (pending.length) {
            html += '<p class="muted">Pending confirmations</p><div class="service-list">' + pending.map(function (item) {
                return '<div class="service-row"><span class="dot"></span>' +
                    '<span class="service-name">' + esc(item.intent || item.action || 'action') + '</span>' +
                    '<span class="service-meta">' + esc(short(item.token, 18)) + '</span>' +
                    '<span class="actions"><button class="btn" type="button" data-confirm="' + esc(item.token) + '">Confirm</button></span></div>';
            }).join('') + '</div>';
        } else {
            html += '<p class="muted">No pending high-risk confirmations.</p>';
        }
        if (risk) {
            html += '<p class="muted" style="margin-top:12px">Risk tiers</p>' + kv([
                ['low', esc(JSON.stringify(risk.tiers && risk.tiers.low))],
                ['high', esc(JSON.stringify(risk.tiers && risk.tiers.high))],
                ['default', esc(JSON.stringify(risk.tiers && risk.tiers.default))]
            ]);
        } else if (results[1].status === 'rejected') {
            html += settingsErr(results[1].reason);
        }
        settingsSet('settings-actions-body', html);
        var body = el('settings-actions-body');
        if (!body) return;
        Array.prototype.forEach.call(body.querySelectorAll('[data-confirm]'), function (button) {
            button.addEventListener('click', function () { confirmAction(button.getAttribute('data-confirm')); });
        });
    }

    async function confirmAction(token) {
        if (!confirmHigh('confirm pending action ' + short(token, 12))) return;
        try {
            var result = await gateSend('POST', '/api/webos/actions/confirm', { token: token });
            settingsSet('settings-actions-body', '<p class="notice ok">Confirmed: ' + esc(JSON.stringify(result)) + '</p>');
            loadSettingsActions();
        } catch (error) {
            settingsSet('settings-actions-body', settingsErr(error));
        }
    }

    // ── Settings: security & compliance ──────────────────────────────────
    async function loadSettingsSecurity() {
        settingsLoading('settings-security-body');
        var labels = ['Security status', 'RBAC users', 'Compliance', 'ReflexWall'];
        var results = await Promise.allSettled([
            gateGet('/api/webos/citadel/security/status'),
            gateGet('/api/webos/citadel/rbac/users'),
            gateGet('/api/webos/citadel/compliance'),
            gateGet('/api/webos/mono/reflex/status')
        ]);
        var html = '';
        results.forEach(function (result, index) {
            html += '<p class="muted">' + labels[index] + '</p>';
            if (result.status === 'fulfilled') {
                html += '<pre class="log-view">' + esc(JSON.stringify(result.value, null, 2)) + '</pre>';
            } else {
                html += settingsErr(result.reason);
            }
        });
        html += '<p class="muted" style="margin-top:12px">Citadel validate — ML-DSA-652</p>' +
            '<div class="form-grid"><label class="field"><span>Data</span><input type="text" id="cit-validate-data"></label></div>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="cit-validate-run">Validate</button></div>' +
            '<div id="cit-validate-result" style="margin-top:10px"></div>' +
            '<p class="muted" style="margin-top:12px">Loi 25 — anonymize</p>' +
            '<label class="field"><span>Text</span><textarea id="anon-text" rows="3"></textarea></label>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="anon-run">Anonymize</button></div>' +
            '<div id="anon-result" style="margin-top:10px"></div>';
        settingsSet('settings-security-body', html);
        wireSecurityTools();
    }

    function wireSecurityTools() {
        var validate = el('cit-validate-run');
        if (validate) validate.addEventListener('click', async function () {
            var data = ((el('cit-validate-data') || {}).value || '').trim();
            var out = el('cit-validate-result');
            if (!data) { if (out) out.innerHTML = '<p class="notice error">Data is required.</p>'; return; }
            try {
                var result = await gateSend('POST', '/api/webos/citadel/validate', { data: data });
                if (out) out.innerHTML = '<pre class="log-view">' + esc(JSON.stringify(result, null, 2)) + '</pre>';
            } catch (error) { if (out) out.innerHTML = settingsErr(error); }
        });
        var anon = el('anon-run');
        if (anon) anon.addEventListener('click', async function () {
            var text = (el('anon-text') || {}).value || '';
            var out = el('anon-result');
            if (!text) { if (out) out.innerHTML = '<p class="notice error">Text is required.</p>'; return; }
            try {
                var result = await gateSend('POST', '/api/webos/security/anonymize', { text: text });
                if (out) out.innerHTML = '<pre class="log-view">' + esc(JSON.stringify(result, null, 2)) + '</pre>';
            } catch (error) { if (out) out.innerHTML = settingsErr(error); }
        });
    }

    // ── Settings: cache (REDKA) ──────────────────────────────────────────
    async function loadSettingsCache() {
        settingsLoading('settings-cache-body');
        try {
            var results = await Promise.allSettled([
                gateGet('/api/webos/cache/stats'),
                gateGet('/api/webos/cache/keys?pattern=*')
            ]);
            var stats = results[0].status === 'fulfilled' ? results[0].value : results[0].reason;
            var keys = results[1].status === 'fulfilled' ? ((results[1].value && results[1].value.keys) || []) : [];
            settingsSet('settings-cache-body',
                '<pre class="log-view">' + esc(JSON.stringify(stats, null, 2)) + '</pre>' +
                '<p class="muted" style="margin-top:8px">Keys (' + keys.length + ')</p>' +
                '<pre class="log-view">' + esc(keys.join('\n')) + '</pre>' +
                '<div class="form-grid" style="margin-top:10px">' +
                '<label class="field"><span>Key</span><input type="text" id="cache-key"></label>' +
                '<label class="field"><span>Value</span><input type="text" id="cache-value"></label>' +
                '<label class="field"><span>TTL (s)</span><input type="number" id="cache-ttl" min="0"></label>' +
                '</div>' +
                '<div class="actions" style="margin-top:10px">' +
                '<button class="btn" type="button" id="cache-get">Get</button>' +
                '<button class="btn" type="button" id="cache-set">Set</button>' +
                '<button class="btn danger" type="button" id="cache-flush">Flush</button>' +
                '</div><div id="cache-result" style="margin-top:10px"></div>');
            wireCache();
        } catch (error) {
            settingsSet('settings-cache-body', settingsErr(error));
        }
    }

    function cacheResult(html) {
        var node = el('cache-result');
        if (node) node.innerHTML = html;
    }

    function wireCache() {
        var get = el('cache-get');
        if (get) get.addEventListener('click', async function () {
            var key = (el('cache-key') || {}).value || '';
            try {
                var data = await gateGet('/api/webos/cache/get?key=' + encodeURIComponent(key));
                cacheResult('<pre class="log-view">' + esc(JSON.stringify(data, null, 2)) + '</pre>');
            } catch (error) { cacheResult(settingsErr(error)); }
        });
        var set = el('cache-set');
        if (set) set.addEventListener('click', async function () {
            var key = (el('cache-key') || {}).value || '';
            var value = (el('cache-value') || {}).value || '';
            var ttlRaw = (el('cache-ttl') || {}).value || '';
            if (!key) { cacheResult('<p class="notice error">Key is required.</p>'); return; }
            var body = { key: key, value: value };
            if (ttlRaw !== '') body.ttl = Number(ttlRaw);
            try {
                var data = await gateSend('POST', '/api/webos/cache/set', body);
                cacheResult('<p class="notice ok">' + esc(JSON.stringify(data)) + '</p>');
            } catch (error) { cacheResult(settingsErr(error)); }
        });
        var flush = el('cache-flush');
        if (flush) flush.addEventListener('click', async function () {
            if (!confirmHigh('flush the REDKA cache')) return;
            try {
                var data = await gateSend('DELETE', '/api/webos/cache/flush');
                cacheResult('<p class="notice ok">' + esc(JSON.stringify(data)) + '</p>');
                loadSettingsCache();
            } catch (error) { cacheResult(settingsErr(error)); }
        });
    }

    // ── Settings: database (lazy) ────────────────────────────────────────
    async function loadSettingsDatabase() {
        settingsLoading('settings-db-body');
        try {
            var tables = await gateGet('/api/webos/database/tables?db=alexandria');
            var list = (tables && tables.tables) || [];
            settingsSet('settings-db-body',
                '<p class="muted">Tables (' + list.length + ')</p><pre class="log-view">' + esc(list.join('\n')) + '</pre>' +
                '<div class="form-grid" style="margin-top:10px">' +
                '<label class="field"><span>Database</span><select id="db-select">' +
                '<option value="alexandria">alexandria</option><option value="core">core</option>' +
                '</select></label></div>' +
                '<label class="field" style="margin-top:10px"><span>Read-only query</span>' +
                '<textarea id="db-query" rows="3" placeholder="SELECT name FROM sqlite_master LIMIT 20"></textarea></label>' +
                '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="db-run">Run query</button></div>' +
                '<div id="db-result" style="margin-top:10px"></div>');
            wireDatabase();
        } catch (error) {
            settingsSet('settings-db-body', settingsErr(error));
        }
    }

    function wireDatabase() {
        var run = el('db-run');
        if (!run) return;
        run.addEventListener('click', async function () {
            var db = (el('db-select') || {}).value || 'alexandria';
            var query = ((el('db-query') || {}).value || '').trim();
            var out = el('db-result');
            if (!query) { if (out) out.innerHTML = '<p class="notice error">Query is required.</p>'; return; }
            if (out) out.innerHTML = '<p class="muted">Running…</p>';
            try {
                var data = await gateSend('POST', '/api/webos/database/query', { db: db, query: query });
                var rows = (data && data.rows) || [];
                var columns = (data && data.columns) || [];
                if (out) {
                    out.innerHTML = '<p class="muted">' + rows.length + ' row(s)</p>' +
                        dataTable(columns, rows);
                }
            } catch (error) {
                if (out) out.innerHTML = settingsErr(error);
            }
        });
    }

    // ── Settings: knowledge & Alexandria (lazy) ─────────────────────────
    async function loadSettingsKnowledge() {
        settingsLoading('settings-knowledge-body');
        var labels = ['Alexandria stats', 'Shard count', 'Tables', 'Documents', 'Shards', 'Batch telemetry', 'BU lexicon', 'Periodic table', 'Bosonic 360'];
        var results = await Promise.allSettled([
            gateGet('/api/webos/alexandria/stats'),
            gateGet('/api/webos/alexandria/shards/count'),
            gateGet('/api/webos/alexandria/tables'),
            gateGet('/api/webos/alexandria/list'),
            gateGet('/api/webos/alexandria/shards'),
            gateGet('/api/webos/alexandria/batch_telemetry?sizes=1,10,100'),
            gateGet('/api/webos/knowledge/bu'),
            gateGet('/api/webos/knowledge/periodic'),
            gateGet('/api/webos/knowledge/bosonic')
        ]);
        var html = '';
        results.forEach(function (result, index) {
            html += '<p class="muted">' + labels[index] + '</p>';
            html += result.status === 'fulfilled'
                ? '<pre class="log-view">' + esc(JSON.stringify(result.value, null, 2)) + '</pre>'
                : settingsErr(result.reason);
        });
        html += '<div class="form-grid" style="margin-top:10px">' +
            '<label class="field"><span>BU word</span><input type="text" id="bu-word"></label></div>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="bu-lookup">Look up</button></div>' +
            '<div id="bu-result" style="margin-top:10px"></div>';
        settingsSet('settings-knowledge-body', html);
        var button = el('bu-lookup');
        if (button) button.addEventListener('click', async function () {
            var word = ((el('bu-word') || {}).value || '').trim();
            var out = el('bu-result');
            if (!word) { if (out) out.innerHTML = '<p class="notice error">Word is required.</p>'; return; }
            if (out) out.innerHTML = '<p class="muted">Screening…</p>';
            try {
                var data = await gateGet('/api/webos/knowledge/bu?word=' + encodeURIComponent(word));
                if (out) out.innerHTML = '<pre class="log-view">' + esc(JSON.stringify(data, null, 2)) + '</pre>';
            } catch (error) { if (out) out.innerHTML = settingsErr(error); }
        });
    }

    // ── Settings: documents & ingestion (lazy) ──────────────────────────
    async function loadSettingsDocuments() {
        settingsLoading('settings-docs-body');
        var html = '';
        try {
            var list = await gateGet('/api/webos/documents/list');
            var docs = (list && (list.documents || list.docs || list.items)) || (Array.isArray(list) ? list : []);
            html += '<p class="muted">Documents (' + (docs.length || 0) + ')</p>';
            if (docs.length) {
                html += dataTable(['id', 'title', 'biome', 'created'],
                    docs.slice(0, 50).map(function (doc) {
                        return [doc.id, doc.title, doc.biome, doc.created || doc.created_at];
                    }));
            } else {
                html += '<pre class="log-view">' + esc(JSON.stringify(list, null, 2)) + '</pre>';
            }
        } catch (error) {
            html += settingsErr(error);
        }
        html += '<div class="form-grid" style="margin-top:12px">' +
            '<label class="field"><span>Search</span><input type="text" id="doc-search"></label></div>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="doc-search-run">Search</button></div>' +
            '<div id="doc-search-result" style="margin-top:10px"></div>' +
            '<p class="muted" style="margin-top:14px">Ingestion — HIGH risk, screened by ReflexWall and routed before it reaches Pole M.</p>' +
            '<div class="form-grid">' +
            '<label class="field"><span>Title</span><input type="text" id="ingest-title"></label>' +
            '<label class="field"><span>Source</span><input type="text" id="ingest-source" value="settings"></label>' +
            '<label class="field"><span>File path (optional, inside repo)</span><input type="text" id="ingest-path"></label>' +
            '</div>' +
            '<label class="field" style="margin-top:10px"><span>Content</span><textarea id="ingest-content" rows="4"></textarea></label>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="ingest-run">Ingest</button></div>' +
            '<div id="ingest-result" style="margin-top:10px"></div>' +
            '<p class="muted" style="margin-top:14px">Modify an existing document — HIGH risk.</p>' +
            '<div class="form-grid">' +
            '<label class="field"><span>Document id</span><input type="text" id="modify-id"></label>' +
            '<label class="field"><span>Summary</span><input type="text" id="modify-summary"></label>' +
            '</div>' +
            '<label class="field" style="margin-top:10px"><span>New content</span><textarea id="modify-content" rows="3"></textarea></label>' +
            '<div class="actions" style="margin-top:10px"><button class="btn danger" type="button" id="modify-run">Modify</button></div>' +
            '<div id="modify-result" style="margin-top:10px"></div>' +
            '<p class="muted" style="margin-top:14px">Search variants</p>' +
            '<div class="form-grid">' +
            '<label class="field"><span>FTS5 (q)</span><input type="text" id="fts5-q"></label>' +
            '<label class="field"><span>Vector (text)</span><input type="text" id="vector-text"></label>' +
            '</div>' +
            '<div class="actions" style="margin-top:10px">' +
            '<button class="btn" type="button" id="fts5-run">FTS5 search</button>' +
            '<button class="btn" type="button" id="vector-run">Vector search</button></div>' +
            '<div id="doc-variant-result" style="margin-top:10px"></div>';
        settingsSet('settings-docs-body', html);
        wireDocuments();
    }

    function wireDocuments() {
        var search = el('doc-search-run');
        if (search) search.addEventListener('click', async function () {
            var q = ((el('doc-search') || {}).value || '').trim();
            var out = el('doc-search-result');
            if (out) out.innerHTML = '<p class="muted">Searching…</p>';
            try {
                var data = await gateGet('/api/webos/documents/search?q=' + encodeURIComponent(q) + '&limit=20');
                if (out) out.innerHTML = '<pre class="log-view">' + esc(JSON.stringify(data, null, 2)) + '</pre>';
            } catch (error) { if (out) out.innerHTML = settingsErr(error); }
        });
        var ingest = el('ingest-run');
        if (ingest) ingest.addEventListener('click', async function () {
            var title = ((el('ingest-title') || {}).value || '').trim();
            var content = (el('ingest-content') || {}).value || '';
            var source = ((el('ingest-source') || {}).value || 'settings').trim() || 'settings';
            var path = ((el('ingest-path') || {}).value || '').trim();
            var out = el('ingest-result');
            if (!title && !path) { if (out) out.innerHTML = '<p class="notice error">Title or file path is required.</p>'; return; }
            if (!content && !path) { if (out) out.innerHTML = '<p class="notice error">Content or file path is required.</p>'; return; }
            if (!confirmHigh('ingest a document into Alexandria')) return;
            var body = { title: title, content: content, source: source };
            if (path) body.file_path = path;
            if (out) out.innerHTML = '<p class="muted">Ingesting…</p>';
            try {
                var data = await gateSend('POST', '/api/webos/ingest', body);
                if (out) out.innerHTML = '<p class="notice ok">' + esc(JSON.stringify(data)) + '</p>';
            } catch (error) { if (out) out.innerHTML = settingsErr(error); }
        });
        var modify = el('modify-run');
        if (modify) modify.addEventListener('click', async function () {
            var id = ((el('modify-id') || {}).value || '').trim();
            var content = (el('modify-content') || {}).value || '';
            var summary = ((el('modify-summary') || {}).value || '').trim();
            var out = el('modify-result');
            if (!id) { if (out) out.innerHTML = '<p class="notice error">Document id is required.</p>'; return; }
            if (!confirmHigh('modify document ' + id)) return;
            if (out) out.innerHTML = '<p class="muted">Modifying…</p>';
            try {
                var data = await gateSend('POST', '/api/webos/documents/modify', { document_id: id, content: content, summary: summary });
                if (out) out.innerHTML = '<p class="notice ok">' + esc(JSON.stringify(data)) + '</p>';
            } catch (error) { if (out) out.innerHTML = settingsErr(error); }
        });
        var fts5 = el('fts5-run');
        if (fts5) fts5.addEventListener('click', async function () {
            var q = ((el('fts5-q') || {}).value || '').trim();
            var out = el('doc-variant-result');
            if (!q) { if (out) out.innerHTML = '<p class="notice error">Query is required.</p>'; return; }
            if (out) out.innerHTML = '<p class="muted">Searching…</p>';
            try {
                var data = await gateSend('POST', '/api/webos/documents/fts5', { q: q, limit: 10 });
                if (out) out.innerHTML = '<pre class="log-view">' + esc(JSON.stringify(data, null, 2)) + '</pre>';
            } catch (error) { if (out) out.innerHTML = settingsErr(error); }
        });
        var vector = el('vector-run');
        if (vector) vector.addEventListener('click', async function () {
            var text = ((el('vector-text') || {}).value || '').trim();
            var out = el('doc-variant-result');
            if (!text) { if (out) out.innerHTML = '<p class="notice error">Text is required.</p>'; return; }
            if (out) out.innerHTML = '<p class="muted">Routing…</p>';
            try {
                var data = await gateSend('POST', '/api/webos/documents/vector', { text: text, limit: 10 });
                if (out) out.innerHTML = '<pre class="log-view">' + esc(JSON.stringify(data, null, 2)) + '</pre>';
            } catch (error) { if (out) out.innerHTML = settingsErr(error); }
        });
    }

    // ── Settings: DSK & ReflexWall (lazy) ────────────────────────────────
    async function loadSettingsDsk() {
        settingsLoading('settings-dsk-body');
        var labels = ['DSK status', 'DSK stats', 'DSK events', 'DSK audit', 'ReflexWall', 'Cortex stats', 'ImmuDB verify', 'ImmuDB entries'];
        var results = await Promise.allSettled([
            gateGet('/api/webos/dsk/status'),
            gateGet('/api/webos/v1/dsk/stats'),
            gateGet('/api/webos/v1/dsk/events?limit=20'),
            gateGet('/api/webos/v1/dsk/audit?limit=20'),
            gateGet('/api/webos/reflex/status'),
            gateGet('/api/webos/cortex/stats'),
            gateGet('/api/webos/svc/dsk/immudb/verify'),
            gateGet('/api/webos/svc/dsk/immudb/entries?limit=10')
        ]);
        var html = '';
        results.forEach(function (result, index) {
            html += '<p class="muted">' + labels[index] + '</p>';
            html += result.status === 'fulfilled'
                ? '<pre class="log-view">' + esc(JSON.stringify(result.value, null, 2)) + '</pre>'
                : settingsErr(result.reason);
        });
        settingsSet('settings-dsk-body', html);
    }

    // ── Settings: certified metrics (lazy) ──────────────────────────────
    async function loadSettingsMetrics() {
        settingsLoading('settings-metrics-body');
        var labels = ['Certified invariants', 'Rust Citadel metrics', 'Lagrangian process', 'Wave function'];
        var results = await Promise.allSettled([
            gateGet('/api/webos/v6/certified_invariants'),
            gateGet('/api/webos/v6/rust_citadel/metrics'),
            gateGet('/api/webos/v6/lagrangian/process?text=settings'),
            gateGet('/api/webos/v6/wave-function')
        ]);
        var html = '';
        results.forEach(function (result, index) {
            html += '<p class="muted">' + labels[index] + '</p>';
            html += result.status === 'fulfilled'
                ? '<pre class="log-view">' + esc(JSON.stringify(result.value, null, 2)) + '</pre>'
                : settingsErr(result.reason);
        });
        html += '<p class="muted" style="margin-top:12px">Route probe — physics of a text</p>' +
            '<div class="form-grid"><label class="field"><span>Text</span><input type="text" id="physics-text" placeholder="hello"></label></div>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="physics-run">Route</button></div>' +
            '<div id="physics-result" style="margin-top:10px"></div>';
        settingsSet('settings-metrics-body', html);
        wirePhysics();
    }

    function wirePhysics() {
        var run = el('physics-run');
        if (!run) return;
        run.addEventListener('click', async function () {
            var text = ((el('physics-text') || {}).value || '').trim() || 'hello';
            var out = el('physics-result');
            if (out) out.innerHTML = '<p class="muted">Routing…</p>';
            try {
            var results = await Promise.allSettled([
                gateGet('/api/webos/sacred/route?text=' + encodeURIComponent(text)),
                gateGet('/api/webos/knowledge/bosonic')
            ]);
            var data = results[0].status === 'fulfilled' ? results[0].value : null;
            var bosonic = results[1].status === 'fulfilled' ? results[1].value : null;
            if (out && !data) { out.innerHTML = settingsErr(results[0].reason); return; }
            var physics = (data && (data.physics || data.physique || data.equilibre)) || {};
            var route = (data && data.route) || {};
            var screening = (data && data.security_screening) || {};
            var champ = physics.champ_forces || {};
            var describe = (bosonic && bosonic.describe) || {};
            var contribution = (bosonic && bosonic.contribution) || null;
            var contributionLabel = contribution && typeof contribution === 'object'
                ? Object.keys(contribution).slice(0, 8).join(', ') + (Object.keys(contribution).length > 8 ? '…' : '')
                : (contribution != null ? String(contribution) : '—');
            var totalF = describe.total_forces != null ? describe.total_forces : champ.total_forces;
            var totalA = describe.total_axes != null ? describe.total_axes : champ.total_axes;
            if (out) {
                out.innerHTML = kv([
                    ['intent', esc(String(route.intent != null ? route.intent : '—'))],
                    ['biome', esc(String(route.biome || '—'))],
                    ['verdict', esc(String(screening.verdict || '—'))],
                    ['Ψ', esc(String(physics.Psi != null ? physics.Psi : (physics.psi != null ? physics.psi : '—')))],
                    ['L', esc(String(physics.lagrangian != null ? physics.lagrangian : '—'))],
                    ['equilibrium', esc(String(physics.equilibrium != null ? physics.equilibrium : '—'))],
                    ['psi_iac', esc(String(physics.psi_iac != null ? physics.psi_iac : '—'))],
                    ['adresse', esc(String(physics.adresse_physique || '—'))],
                    ['niveau', esc(String(physics.niveau || '—'))],
                    ['forces / axes', esc(String(totalF != null ? totalF + ' / ' + totalA : '—'))],
                    ['expected', esc(String(describe.expected_forces != null ? describe.expected_forces + ' / ' + describe.expected_axes : '—'))],
                    ['status', describe.status_distribution ? esc(JSON.stringify(describe.status_distribution)) : '—'],
                    ['contribution', esc(contributionLabel)]
                ]) + '<pre class="log-view">' + esc(JSON.stringify({ route: data, bosonic: bosonic }, null, 2)) + '</pre>';
            }
            } catch (error) {
                if (out) out.innerHTML = settingsErr(error);
            }
        });
    }

    // ── Settings: transport & runtime (lazy) ────────────────────────────
    async function loadSettingsRuntime() {
        settingsLoading('settings-runtime-body');
        var labels = ['Bifrost', 'Pole M', 'Mono stats', 'V7 Cortex state', 'Leon status'];
        var results = await Promise.allSettled([
            gateGet('/api/webos/bifrost/status'),
            gateGet('/api/webos/pole_m/status'),
            gateGet('/api/webos/stats'),
            gateGet('/api/webos/v7/cortex/state'),
            gateGet('/api/webos/leon/status')
        ]);
        var html = '';
        results.forEach(function (result, index) {
            html += '<p class="muted">' + labels[index] + '</p>';
            html += result.status === 'fulfilled'
                ? '<pre class="log-view">' + esc(JSON.stringify(result.value, null, 2)) + '</pre>'
                : settingsErr(result.reason);
        });
        settingsSet('settings-runtime-body', html);
    }

    // ── Settings: tech surface (lazy) ───────────────────────────────────
    async function loadSettingsTech() {
        settingsLoading('settings-tech-body');
        var html = '<p class="muted">Tech surface</p>';
        try {
            html += '<pre class="log-view">' + esc(JSON.stringify(await gateGet('/api/webos/tech'), null, 2)) + '</pre>';
        } catch (error) {
            html += settingsErr(error);
        }
        html += '<p class="muted" style="margin-top:12px">RLM OOC validate</p>' +
            '<label class="field"><span>Output</span><textarea id="rlm-output" rows="2"></textarea></label>' +
            '<label class="field" style="margin-top:8px"><span>Context (JSON)</span><textarea id="rlm-context" rows="2">{}</textarea></label>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="rlm-validate-run">Validate</button></div>' +
            '<div id="rlm-validate-result" style="margin-top:10px"></div>' +
            '<p class="muted" style="margin-top:12px">WASM tokenize</p>' +
            '<label class="field"><span>Text</span><textarea id="wasm-text" rows="2"></textarea></label>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="wasm-tokenize-run">Tokenize</button></div>' +
            '<div id="wasm-tokenize-result" style="margin-top:10px"></div>' +
            '<p class="muted" style="margin-top:12px">Unified SQL engine (read)</p>' +
            '<label class="field"><span>SQL</span><textarea id="sql-query" rows="2" placeholder="SELECT 1"></textarea></label>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="sql-run">Run</button></div>' +
            '<div id="sql-result" style="margin-top:10px"></div>' +
            '<p class="muted" style="margin-top:12px">Bifrost JSON bridge validate</p>' +
            '<div class="form-grid"><label class="field"><span>Schema</span><input type="text" id="schema-name" value="ingestion"></label></div>' +
            '<label class="field" style="margin-top:8px"><span>Data (JSON)</span><textarea id="schema-data" rows="2">{}</textarea></label>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="schema-validate-run">Validate</button></div>' +
            '<div id="schema-validate-result" style="margin-top:10px"></div>';
        settingsSet('settings-tech-body', html);
        wireTech();
    }

    function wireTech() {
        function bind(buttonId, resultId, build) {
            var button = el(buttonId);
            if (!button) return;
            button.addEventListener('click', async function () {
                var out = el(resultId);
                var payload = build();
                if (payload === null) return;
                if (out) out.innerHTML = '<p class="muted">Running…</p>';
                try {
                    var data = await gateSend('POST', payload.path, payload.body);
                    if (out) out.innerHTML = '<pre class="log-view">' + esc(JSON.stringify(data, null, 2)) + '</pre>';
                } catch (error) { if (out) out.innerHTML = settingsErr(error); }
            });
        }
        bind('rlm-validate-run', 'rlm-validate-result', function () {
            var output = (el('rlm-output') || {}).value || '';
            var raw = ((el('rlm-context') || {}).value || '{}').trim() || '{}';
            var context;
            try { context = JSON.parse(raw); } catch (e) { context = {}; }
            return { path: '/api/webos/tech/v6.1/foundation/rlm-core/validate', body: { output: output, context: context } };
        });
        bind('wasm-tokenize-run', 'wasm-tokenize-result', function () {
            return { path: '/api/webos/tech/v6.1/wasm/tokenize', body: { text: (el('wasm-text') || {}).value || '' } };
        });
        bind('sql-run', 'sql-result', function () {
            var sql = ((el('sql-query') || {}).value || '').trim();
            if (!sql) { settingsSet('sql-result', '<p class="notice error">SQL is required.</p>'); return null; }
            return { path: '/api/webos/tech/v6.1/foundation/unified-sql-engine/query', body: { sql: sql } };
        });
        bind('schema-validate-run', 'schema-validate-result', function () {
            var raw = ((el('schema-data') || {}).value || '{}').trim() || '{}';
            var data;
            try { data = JSON.parse(raw); } catch (e) { settingsSet('schema-validate-result', '<p class="notice error">Invalid JSON.</p>'); return null; }
            var schema = ((el('schema-name') || {}).value || 'ingestion').trim() || 'ingestion';
            return { path: '/api/webos/tech/v6.1/deep/bifrost-json-bridge/validate', body: { schema_name: schema, data: data } };
        });
    }

    // ── Settings: logs & audit (lazy) ────────────────────────────────────
    async function loadSettingsLogs() {
        settingsLoading('settings-logs-body');
        var results = await Promise.allSettled([
            gateGet('/api/webos/logs?source=all'),
            gateGet('/api/webos/audit?limit=20'),
            gateGet('/api/webos/citadel/audit/log?limit=20')
        ]);
        var lines = results[0].status === 'fulfilled' ? ((results[0].value && results[0].value.logs) || []) : [];
        var html = '<p class="muted">Logs (' + lines.length + ' lines)</p>' +
            '<pre class="log-view">' + esc(lines.join('\n')) + '</pre>' +
            '<p class="muted" style="margin-top:10px">Audit — mono</p>' +
            (results[1].status === 'fulfilled'
                ? '<pre class="log-view">' + esc(JSON.stringify(results[1].value, null, 2)) + '</pre>'
                : settingsErr(results[1].reason)) +
            '<p class="muted" style="margin-top:10px">Audit — Citadel</p>' +
            (results[2].status === 'fulfilled'
                ? '<pre class="log-view">' + esc(JSON.stringify(results[2].value, null, 2)) + '</pre>'
                : settingsErr(results[2].reason));
        html += '<div class="form-grid" style="margin-top:12px">' +
            '<label class="field"><span>Source</span><select id="logs-source">' +
            ['all', 'cortex', 'dsk', 'rust_citadel', 'bifrost', 'telegram', 'llama', 'redka'].map(function (source) {
                return '<option value="' + source + '">' + source + '</option>';
            }).join('') +
            '</select></label></div>' +
            '<div class="actions" style="margin-top:10px"><button class="btn" type="button" id="logs-reload">Reload</button></div>' +
            '<div id="logs-result" style="margin-top:10px"></div>';
        settingsSet('settings-logs-body', html);
        wireLogs();
    }

    function wireLogs() {
        var reload = el('logs-reload');
        if (!reload) return;
        reload.addEventListener('click', async function () {
            var source = (el('logs-source') || {}).value || 'all';
            var out = el('logs-result');
            if (out) out.innerHTML = '<p class="muted">Loading…</p>';
            try {
                var data = await gateGet('/api/webos/logs?source=' + encodeURIComponent(source));
                var lines = (data && data.logs) || [];
                if (out) out.innerHTML = '<pre class="log-view">' + esc(lines.join('\n')) + '</pre>';
            } catch (error) {
                if (out) out.innerHTML = settingsErr(error);
            }
        });
    }

    // ── Settings: telemetry (lazy) ───────────────────────────────────────
    async function loadSettingsTelemetry() {
        settingsLoading('settings-telemetry-body');
        var results = await Promise.allSettled([
            gateGet('/api/webos/telemetry/summary'),
            gateGet('/api/webos/telemetry/events?limit=50')
        ]);
        var html = '<p class="muted">Summary</p>';
        html += results[0].status === 'fulfilled'
            ? '<pre class="log-view">' + esc(JSON.stringify(results[0].value, null, 2)) + '</pre>'
            : settingsErr(results[0].reason);
        html += '<p class="muted">Events</p>';
        html += results[1].status === 'fulfilled'
            ? '<pre class="log-view">' + esc(JSON.stringify(results[1].value, null, 2)) + '</pre>'
            : settingsErr(results[1].reason);
        settingsSet('settings-telemetry-body', html);
    }

    // ── Settings: backup ─────────────────────────────────────────────────
    async function createBackup() {
        if (!confirmHigh('create a backup of the mutable stores')) return;
        var out = el('settings-backup-result');
        if (out) out.innerHTML = '<p class="muted">Creating…</p>';
        try {
            var result = await gateSend('POST', '/api/webos/backup/create', {});
            if (out) out.innerHTML = '<p class="notice ok">' + esc(JSON.stringify(result)) + '</p>';
        } catch (error) {
            if (out) out.innerHTML = settingsErr(error);
        }
    }

    // ── Operator actions ──────────────────────────────────────────────────
    async function logout() {
        if (window.__CITADELOS_EDITION__ === 'webos') return;
        await window.CitadelSession.logout();
        try { citadelOSAPI.clearAuth(); } catch (e) { /* ignore */ }
        stopPolling();
        currentUser = null;
        hideShell();
        if (window.CitadelLogin) window.CitadelLogin.show('');
        if (window.location.hash !== '#/login') window.location.hash = '#/login';
    }

    function lockSession() {
        window.location.reload();
    }

    // ── Polling ───────────────────────────────────────────────────────────
    // The invariants drive the load, not the clock: when CPU is high or the
    // equilibrium is ADJUSTING, the shell backs off (30 s / 4 min) and the
    // expensive inventory is skipped. This is what keeps the passive J3455
    // inside its 5–15 W envelope.
    var thermal = { cpu: 0, backoff: false, reason: 'nominal' };

    function fastInterval() { return thermal.backoff ? 30000 : FAST_POLL_MS; }
    function slowInterval() { return thermal.backoff ? 240000 : SLOW_POLL_MS; }

    function scheduleFast() {
        if (fastTimer) clearTimeout(fastTimer);
        fastTimer = setTimeout(function () {
            fastTimer = null;
            if (!document.hidden && currentUser && (currentRoute === 'desktop' || currentRoute === 'home')) {
                refreshFast().catch(function () { /* the gate re-arms on 401 */ }).then(scheduleFast);
            } else {
                scheduleFast();
            }
        }, fastInterval());
    }

    function scheduleSlow() {
        if (slowTimer) clearTimeout(slowTimer);
        slowTimer = setTimeout(function () {
            slowTimer = null;
            if (!document.hidden && currentUser && (currentRoute === 'desktop' || currentRoute === 'home')) {
                refreshSlow().catch(function () { /* the gate re-arms on 401 */ }).then(scheduleSlow);
            } else {
                scheduleSlow();
            }
        }, slowInterval());
    }

    function startPolling() {
        stopPolling();
        scheduleFast();
        scheduleSlow();
    }

    function stopPolling() {
        if (fastTimer) {
            clearTimeout(fastTimer);
            fastTimer = null;
        }
        if (slowTimer) {
            clearTimeout(slowTimer);
            slowTimer = null;
        }
    }

    // ── Wire-up ───────────────────────────────────────────────────────────
    function init() {
        renderBuiltins();
        Array.prototype.forEach.call(document.querySelectorAll('.nav-btn'), function (btn) {
            btn.addEventListener('click', function () {
                var target = btn.dataset.route;
                if (target) window.location.hash = '#/' + target;
            });
        });
        var logoutBtn = el('logout-btn');
        if (logoutBtn && window.__CITADELOS_EDITION__ !== 'webos') logoutBtn.addEventListener('click', logout);
        var installBtn = el('install-btn');
        if (installBtn && window.__CITADELOS_EDITION__ !== 'webos') {
            installBtn.addEventListener('click', function () {
                if (!installPrompt) return;
                installPrompt.prompt();
                installPrompt = null;
                installBtn.classList.add('hidden');
            });
        }
        window.addEventListener('hashchange', route);
        try { citadelOSAPI.onAuthLost = authLost; } catch (e) { /* ignore */ }
        tickClock();
        setInterval(tickClock, 1000);
        setInterval(function () {
            citadelOSAPI.request('GET', '/system/stats', null, false)
                .then(function (sys) { updateTaskbarMetrics(sys); })
                .catch(function () { /* taskbar stays at — */ });
        }, 10000);
        if (window.CitadelOSData) {
            CitadelOSData.subscribe(function (d) {
                var sys = (d.metrics && d.metrics.system) || {};
                setText('kpi-cpu', typeof sys.cpu_percent === 'number' ? Math.round(sys.cpu_percent) + '%' : '—');
                setText('kpi-ram', typeof sys.ram_percent === 'number' ? Math.round(sys.ram_percent) + '%' : '—');
            });
        }
        checkBoot().then(boot);
    }

    async function checkBoot() {
        try {
            var res = await fetch('/api/webos/webos/boot', { cache: 'no-store' });
            var data = await res.json();
            var last = null;
            try { last = sessionStorage.getItem('citadelos_boot'); } catch (e) { /* ignore */ }
            if (last && data.boot && last !== data.boot) {
                try { citadelOSAPI.clearAuth(); } catch (e) { /* ignore */ }
                try { sessionStorage.removeItem('citadelos_boot'); } catch (e) { /* ignore */ }
            }
            if (data.boot) {
                try { sessionStorage.setItem('citadelos_boot', data.boot); } catch (e) { /* ignore */ }
            }
        } catch (e) { /* boot check is best-effort */ }
    }

    window.CitadelShell = {
        enter: enter,
        logout: logout,
        lock: lockSession,
        refresh: refreshAll,
        route: route,
        authLost: authLost
    };

    // Compatibility globals for optional apps that still probe the parent.
    window.showAuthGate = function () { if (window.CitadelLogin) window.CitadelLogin.show(''); };
    window.showSessionChip = renderChrome;
    window.routeOperation = function () { return null; };
    window.showAuthGate = function () {
        var gate = document.getElementById('auth-gate');
        var shell = document.getElementById('shell');
        if (shell) shell.classList.add('hidden');
        if (gate) { gate.style.display = 'flex'; gate.setAttribute('aria-hidden', 'false'); }
        if (window.CitadelLogin) CitadelLogin.show('');
    };
    window.addEventListener('message', function (event) {
        if (event.data && event.data.action === 'closeWindow') closeApp();
    });

    document.addEventListener('DOMContentLoaded', init);
})();
