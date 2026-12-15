/*
 * TRINITY — UI of TRINITY Rust.
 *
 * Every figure is read live from the gate (same origin, Bearer session). No
 * estimate, no hardcoded metric: if an endpoint is unreachable the card says
 * so and the banner lists it.
 */
(function () {
    'use strict';

    var API = window.citadelOSAPI;
    var REFRESH_MS = 10000;
    var ENDPOINTS = {
        system: '/system/stats',
        cortex: '/cortex/stats',
        dsk: '/dsk/status',
        dskStats: '/v1/dsk/stats',
        services: '/services',
        hardware: '/hardware/profile',
        physics: '/system/physics',
        reflex: '/reflex/status',
        invariants: '/v6/certified_invariants'
    };

    var state = {};
    var errors = [];
    var timer = null;
    var auto = true;
    var loading = false;
    var sessionExpired = false;

    function esc(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function num(value) {
        return (typeof value === 'number' && isFinite(value)) ? value : null;
    }

    function pct(value) {
        var n = num(value);
        return n == null ? '—' : Math.round(n) + '%';
    }

    function fixed(value, digits) {
        var n = num(value);
        return n == null ? '—' : n.toFixed(digits == null ? 2 : digits);
    }

    function text(value) {
        return (value == null || value === '') ? '—' : String(value);
    }

    function flat(value) {
        if (value == null || value === '') return '—';
        if (typeof value === 'object') {
            if (value.name) return String(value.name);
            if (value.device) return String(value.device);
            try { return JSON.stringify(value); } catch (e) { return '—'; }
        }
        return String(value);
    }

    function el(id) { return document.getElementById(id); }

    function setHTML(id, html) {
        var node = el(id);
        if (node) node.innerHTML = html;
    }

    async function safe(path) {
        try {
            var data = await API.request('GET', path, null, true);
            return { ok: true, data: data };
        } catch (error) {
            var message = (error && error.message) || String(error);
            if (error && (error.status === 401 || error.name === 'SessionExpired' || /session expired/i.test(message))) {
                sessionExpired = true;
            }
            return { ok: false, error: message };
        }
    }

    function metric(key, value, unit) {
        return '<div class="metric"><div class="k">' + esc(key) + '</div>' +
            '<div class="v">' + esc(value) +
            (unit ? ' <small>' + esc(unit) + '</small>' : '') + '</div></div>';
    }

    function pole(name, role, stateName, stateClass, rows) {
        var body = rows.map(function (row) {
            return '<div class="pole-row"><span>' + esc(row[0]) + '</span>' +
                '<span>' + esc(row[1]) + '</span></div>';
        }).join('');
        return '<div class="pole">' +
            '<div class="pole-head"><div><div class="pole-name">' + esc(name) + '</div>' +
            '<div class="pole-role">' + esc(role) + '</div></div>' +
            '<span class="state ' + stateClass + '">' + esc(stateName) + '</span></div>' +
            '<div class="pole-metrics">' + body + '</div></div>';
    }

    function renderPoles(s) {
        var sys = s.system || {};
        var cx = s.cortex || {};
        var dsk = s.dsk || {};
        var remote = s.dskStats || {};
        var stats = remote.stats || {};

        var cpu = num(sys.cpu_percent);
        var ram = num(sys.ram_percent);
        var hot = cx.reflexwall ? num(cx.reflexwall.hotwords_loaded) : null;
        var dbMb = num(sys.db_size_mb);
        var bifrost = !!sys.bifrost_socket;
        var cOk = !!sys.db_ok && !!cx.bifrost;
        var dskUp = !!dsk.status && String(dsk.status).toUpperCase() !== 'OFFLINE';
        var validations = num(stats.total_validations);

        var html = '';
        html += pole('C · Cortex', 'CKM Python · :8000', cOk ? 'healthy' : 'error',
            cOk ? 'healthy' : 'error', [
                ['CPU', pct(cpu)],
                ['Hotwords', hot == null ? '—' : hot],
                ['Bifrost', bifrost ? 'connected' : 'down'],
                ['Equilibrium', text((s.physics || {}).equilibrium)]
            ]);
        html += pole('K · Kernel', 'DSK · :8003', dskUp ? 'healthy' : 'error',
            dskUp ? 'healthy' : 'error', [
                ['Status', text(dsk.status)],
                ['OOC', text(dsk.ooc_state || remote.ooc_state)],
                ['Validations', validations == null ? '—' : validations],
                ['Version', text(remote.version)]
            ]);
        html += pole('M · Memoire', 'L-OMEGA · REDKA', dbMb == null ? 'error' : 'healthy',
            dbMb == null ? 'error' : 'healthy', [
                ['RAM', pct(ram)],
                ['Stores', dbMb == null ? '—' : fixed(dbMb, 1) + ' MB'],
                ['DB ok', sys.db_ok ? 'yes' : 'no'],
                ['Affinity', text(remote.cpu_affinity)]
            ]);
        setHTML('poles', html);
        setHTML('poles-updated', 'updated ' + new Date().toLocaleTimeString());
    }

    function renderPhysics(p) {
        var correction = p.correction || {};
        var forces = p.forces;
        var forceCount = typeof forces === 'number' ? forces : (forces ? Object.keys(forces).length : null);
        var html = '';
        html += metric('G_iAc', fixed(p.G_iAc, 3));
        html += metric('Lagrangian L', fixed(p.lagrangian, 3));
        html += metric('Stability', fixed(p.stability, 3));
        html += metric('Equilibrium', text(p.equilibrium));
        html += metric('Correction', text(correction.action));
        html += metric('Forces', forceCount == null ? '—' : forceCount);
        setHTML('physics', html);
    }

    function renderDsk(s) {
        var dsk = s.dsk || {};
        var remote = s.dskStats || {};
        var stats = remote.stats || {};
        var reflex = (s.reflex && s.reflex.reflexwall) || {};
        var html = '';
        html += metric('DSK status', text(dsk.status));
        html += metric('OOC state', text(dsk.ooc_state || remote.ooc_state));
        html += metric('Validations', text(num(stats.total_validations)));
        html += metric('Approvals', text(num(stats.approvals)));
        html += metric('Hotwords', text(num(reflex.hotwords_loaded)));
        html += metric('Security grams', text(num(reflex.store && reflex.store.security_ngrams)));
        setHTML('dsk', html);
    }

    function renderServices(s) {
        var list = (s.services && s.services.services) || [];
        setHTML('services-count', list.length + ' services');
        var head = '<thead><tr><th>Service</th><th>Status</th><th>Port</th><th>Cores</th><th>Layer</th></tr></thead>';
        var rows = list.map(function (svc) {
            var running = svc.status === 'running';
            return '<tr>' +
                '<td>' + esc(svc.display || svc.name) + '</td>' +
                '<td><span class="status-dot ' + (running ? 'running' : 'stopped') + '"></span>' + esc(svc.status) + '</td>' +
                '<td class="mono">' + (svc.port ? ':' + esc(svc.port) : '—') + '</td>' +
                '<td class="mono">' + esc(svc.cores || '—') + '</td>' +
                '<td>' + esc(svc.layer || '—') + '</td></tr>';
        }).join('');
        setHTML('services', head + '<tbody>' + rows + '</tbody>');
    }

    function renderHardware(hw) {
        hw = hw || {};
        var html = '';
        html += metric('CPU', text(hw.cpu));
        html += metric('Cores', text(hw.cores));
        html += metric('RAM', hw.ram_gb == null ? '—' : hw.ram_gb + ' GB');
        html += metric('Board', flat(hw.board || hw.platform));
        html += metric('Scheduler', text(hw.scheduler));
        html += metric('Storage', flat(hw.storage));
        setHTML('hardware', html);
    }

    function renderInvariants(inv) {
        inv = inv || {};
        var list = inv.certified_invariants || {};
        var names = Object.keys(list);
        var screen = inv.screen_first || {};
        var html = '';
        if (screen.verdict) {
            var cls = screen.verdict === 'NOMINAL' ? 'pass' : 'fail';
            html += '<div class="invariant"><span class="name">Screen first</span>' +
                '<span class="verdict ' + cls + '">' + esc(screen.verdict) +
                (screen.score != null ? ' · ' + esc(screen.score) : '') + '</span></div>';
        }
        names.forEach(function (name) {
            var item = list[name] || {};
            html += '<div class="invariant"><span class="name">' + esc(name) + '</span>' +
                '<span class="verdict na">target ' + esc(item.target) + ' · min ' +
                esc(item.threshold) + ' ' + esc(item.unit || '') + '</span></div>';
        });
        if (!html) html = '<p class="muted">No certified invariants reported.</p>';
        setHTML('invariants', html);
    }

    function render() {
        var s = state;
        var overall = el('overall-state');
        if (overall) {
            overall.textContent = errors.length ? 'Degraded' : 'Operational';
            overall.className = 'pill ' + (errors.length ? 'bad' : 'ok');
        }
        var banner = el('error-banner');
        if (banner) {
            if (errors.length) {
                banner.textContent = 'Unreachable endpoints:\n' + errors.join('\n');
                banner.classList.remove('hidden');
            } else {
                banner.classList.add('hidden');
            }
        }
        renderPoles(s);
        renderPhysics(s.physics || {});
        renderDsk(s);
        renderServices(s);
        renderHardware(s.hardware);
        renderInvariants(s.invariants);
        setHTML('last-update', 'last update ' + new Date().toLocaleTimeString());
    }

    async function load() {
        if (loading) return;
        loading = true;
        var keys = Object.keys(ENDPOINTS);
        var results = [];
        // Batches of three: the J3455 is a 4-core passive box and nine parallel
        // gate calls can starve the Cortex. Sequential batches keep the UI live.
        for (var i = 0; i < keys.length; i += 3) {
            var slice = keys.slice(i, i + 3);
            var batch = await Promise.all(slice.map(function (key) {
                return safe(ENDPOINTS[key]);
            }));
            results = results.concat(batch);
        }
        state = {};
        errors = [];
        keys.forEach(function (key, index) {
            if (results[index].ok) {
                state[key] = results[index].data;
            } else {
                state[key] = null;
                errors.push(key + ' (' + ENDPOINTS[key] + '): ' + results[index].error);
            }
        });
        if (sessionExpired) {
            loading = false;
            window.location.replace('/#/login');
            return;
        }
        render();
        loading = false;
    }

    function setAuto(on) {
        auto = !!on;
        var btn = el('auto-btn');
        if (btn) btn.setAttribute('aria-pressed', auto ? 'true' : 'false');
        if (timer) { clearInterval(timer); timer = null; }
        if (auto) timer = setInterval(load, REFRESH_MS);
    }

    function init() {
        if (API && API.config) {
            API.config.timeout = 45000;
            API.config.maxRetries = 1;
        }
        var refresh = el('refresh-btn');
        if (refresh) refresh.addEventListener('click', load);
        var autoBtn = el('auto-btn');
        if (autoBtn) autoBtn.addEventListener('click', function () { setAuto(!auto); });
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) {
                if (timer) { clearInterval(timer); timer = null; }
            } else if (auto && !timer) {
                timer = setInterval(load, REFRESH_MS);
                load();
            }
        });
        setAuto(true);
        load();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();