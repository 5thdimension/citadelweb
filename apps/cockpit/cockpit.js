/* Cockpit — operator console. Live data only (Settings bus + CKM API). */
(function () {
    'use strict';
    var API = window.citadelOSAPI;
    var D = window.CitadelOSData;
    var state = { services: [], logs: [], data: null, infra: {} };
    var busy = false;

    function el(id) { return document.getElementById(id); }
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
    function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
    function pct(v) { var n = num(v); return n == null ? '—' : Math.round(n) + '%'; }

    function show(view) {
        Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) { t.classList.toggle('active', t.dataset.view === view); });
        Array.prototype.forEach.call(document.querySelectorAll('.panel'), function (p) { p.classList.toggle('active', p.id === 'view-' + view); });
        if (view === 'logs') loadLogs();
    }

    function renderKpis() {
        var d = state.data || {};
        var sys = (d.metrics && d.metrics.system) || {};
        var cx = (d.metrics && d.metrics.cortex) || {};
        var hot = cx.reflexwall ? num(cx.reflexwall.hotwords_loaded) : null;
        var svc = state.services.length;
        var up = state.services.filter(function (s) { return s.status === 'running'; }).length;
        var html = '';
        html += '<div class="kpi"><b>' + pct(sys.cpu_percent) + '</b><div class="muted">CPU</div></div>';
        html += '<div class="kpi"><b>' + pct(sys.ram_percent) + '</b><div class="muted">RAM</div></div>';
        html += '<div class="kpi"><b>' + up + '/' + svc + '</b><div class="muted">Services up</div></div>';
        html += '<div class="kpi"><b>' + (hot == null ? '—' : hot) + '</b><div class="muted">Hotwords</div></div>';
        el('kpis').innerHTML = html;
        var stateEl = el('state');
        if (stateEl) {
            var up = state.services.filter(function (s) { return s.status === 'running'; }).length;
            var total = state.services.length;
            var ok = total > 0 && up === total;
            stateEl.textContent = ok ? 'Operational' : (total ? 'Degraded' : 'No data');
            stateEl.style.color = ok ? '#4ade80' : '#f5c542';
        }
    }

    function renderServices() {
        el('services').innerHTML = state.services.map(function (s) {
            return '<div class="row"><span>' + esc(s.display || s.name) + '</span><span>' + esc(s.status) + (s.port ? ' · :' + esc(s.port) : '') + '</span></div>';
        }).join('') || '<div class="muted">No services reported.</div>';
        var alerts = state.services.filter(function (s) { return s.status !== 'running'; });
        el('alerts').innerHTML = alerts.length ? alerts.map(function (s) { return '<div class="row"><span>' + esc(s.name) + '</span><span style="color:#ff6b6b">' + esc(s.status) + '</span></div>'; }).join('') : '<div class="muted">No alerts.</div>';
    }

    async function loadServices() {
        try { var r = await API.request('GET', '/services', null, true); state.services = (r && r.services) || []; } catch (e) { state.services = []; }
        renderServices();
    }

    async function loadInfra() {
        var paths = ['/v1/dsk/stats', '/svc/dsk/health', '/svc/redka/health'];
        var out = await Promise.all(paths.map(function (p) { return gate('GET', p).catch(function () { return { status: 0, data: null }; }); }));
        state.infra = { dsk: out[0].data, dskHealth: out[1].data, redka: out[2].data };
        var html = '';
        html += '<div class="row"><span>DSK validations</span><span>' + esc((state.infra.dsk && state.infra.dsk.stats && state.infra.dsk.stats.total_validations) || '—') + '</span></div>';
        html += '<div class="row"><span>DSK health</span><span>' + esc(state.infra.dskHealth && state.infra.dskHealth.status || '—') + '</span></div>';
        html += '<div class="row"><span>REDKA</span><span>' + esc(state.infra.redka && state.infra.redka.status || '—') + '</span></div>';
        var bridge = state.services.find(function (s) { return s.name === 'bridge'; });
        html += '<div class="row"><span>CKM bridge</span><span>' + esc(bridge ? bridge.status : '—') + '</span></div>';
        var el = document.getElementById('infra'); if (el) el.innerHTML = html;
    }

    async function loadApps() {
        var db = await gate('GET', '/database/tables').catch(function () { return { data: null }; });
        var st = await gate('GET', '/system/storage').catch(function () { return { data: null }; });
        var terminal = 0;
        try { var r = await API.request('GET', '/logs?limit=200', null, false); (r.logs || []).forEach(function (l) { if (String(l.message).indexOf('terminal') !== -1) terminal++; }); } catch (e) { terminal = 0; }
        var notes = 0; try { notes = Object.keys(JSON.parse(localStorage.getItem('obsidian_vault') || '{}')).length; } catch (e) { notes = 0; }
        var rows = [
            ['DB Explorer tables', db.data && db.data.tables ? db.data.tables.length : '—'],
            ['DB size', st.data && st.data.total_size_mb != null ? st.data.total_size_mb + ' MB' : '—'],
            ['Terminal calls', terminal],
            ['Obsidian notes', notes]
        ];
        var el = document.getElementById('apps');
        if (el) el.innerHTML = rows.map(function (r) { return '<div class="row"><span>' + esc(r[0]) + '</span><span>' + esc(r[1]) + '</span></div>'; }).join('');
    }

    async function loadLogs() {
        try { var r = await API.request('GET', '/logs?limit=40', null, false); el('logs').textContent = (r && r.logs ? r.logs.map(function (l) { return l.ts + ' [' + l.level + '] ' + l.message; }).join('\n') : JSON.stringify(r, null, 2)); } catch (e) { el('logs').textContent = String(e); }
    }

    async function refresh() {
        if (busy) return; busy = true;
        try {
            if (D) { try { await D.refresh(); } catch (e) { /* ignore */ } state.data = D.get(); }
            state.services = (state.data && state.data.metrics && state.data.metrics.services && state.data.metrics.services.services) || [];
            renderServices();
            await loadInfra();
            await loadApps();
            renderKpis();
        } finally { busy = false; }
    }

    async function gate(method, path, body) {
        var headers = { 'Content-Type': 'application/json' };
        if (API && API.authHeader && API.authHeader.Authorization) headers.Authorization = API.authHeader.Authorization;
        var bridgePath = path.startsWith('/api/webos/') ? path : '/api/webos' + (path.startsWith('/') ? path : '/' + path);
        var r = await fetch(location.origin + bridgePath, { method: method, headers: headers, body: (body && method !== 'GET') ? JSON.stringify(body) : undefined });
        var data = null; try { data = await r.json(); } catch (e) { data = { raw: 'non-json' }; }
        return { status: r.status, data: data };
    }

    async function runCommand() {
        var input = el('cmd-in'); var out = el('cmd-out'); var cmd = (input.value || '').trim(); if (!cmd) return;
        out.textContent = '$ ' + cmd + '\n…';
        try {
            var r = await gate('POST', '/system/exec', { cmd: cmd, confirm: true });
            out.textContent = r.status === 409 ? 'CONFIRM REQUIRED' : (r.data.stdout || '') + (r.data.stderr || '') + '\n[exit ' + r.data.code + ' · ' + r.data.seconds + 's]';
        } catch (e) { out.textContent = String(e); }
        input.value = '';
    }

    async function trigger(name) {
        var out = el('trigger-out'); out.textContent = name + '…';
        try {
            var r = name === 'backup' ? await gate('POST', '/backup/create', { confirm: true })
                : name === 'cache' ? await gate('DELETE', '/cache/flush')
                : name === 'restart' ? await gate('POST', '/services/dsk/restart')
                : await gate('GET', '/config/status');
            out.textContent = JSON.stringify(r.data, null, 2);
            refresh();
        } catch (e) { out.textContent = String(e); }
    }

    async function sendCall() {
        var method = el('call-method').value, path = el('call-path').value.trim(), body = el('call-body').value, out = el('call-out');
        if (!path) return; out.textContent = method + ' ' + path + '…';
        try { var r = await gate(method, path, body ? JSON.parse(body) : null); out.textContent = JSON.stringify(r.data, null, 2); } catch (e) { out.textContent = String(e); }
    }

    function init() {
        if (!API) { document.body.innerHTML = '<pre style="padding:20px">CitadelOS API client not loaded</pre>'; return; }
        Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) { t.addEventListener('click', function () { show(t.dataset.view); }); });
        el('refresh').addEventListener('click', refresh);
        el('cmd-run').addEventListener('click', runCommand);
        el('cmd-in').addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runCommand(); } });
        el('call-path').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sendCall(); } });
        el('call-send').addEventListener('click', sendCall);
        Array.prototype.forEach.call(document.querySelectorAll('[data-trigger]'), function (b) { b.addEventListener('click', function () { trigger(b.dataset.trigger); }); });
        if (D) D.subscribe(function () { state.data = D.get(); renderKpis(); });
        show('overview');
        refresh();
        setInterval(refresh, 10000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();