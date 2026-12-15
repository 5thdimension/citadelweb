/**
 * CKM API — the canonical UI of the CKM API: every door of the model,
 * callable from the desktop through the gate.
 *
 * The Cortex (:8000) is the single boundary: all semantics route through it,
 * and this bridge exposes its FULL surface — 118 routes from the live
 * ckm_api.py (AST-extracted) — with the guard each door carries (open /
 * session / admin / citadel) taken from the live decorators.
 *
 * The registry below is regenerated from ckm_api.py (the parent program), so
 * the bridge can never claim a door that does not exist. Calls go through
 * citadelOSAPI.request() — same origin, the shell proxies /api/webos/* to the gate. Every call goes through the gate:
 * citadelOSAPI.request() attaches the Bearer session and re-arms the gate.
 */
(function () {
'use strict';

const ENDPOINTS = [{"m":"POST","p":"/api/webos/auth/login","g":"auth","guard":"open"},{"m":"POST","p":"/api/webos/auth/logout","g":"auth","guard":"citadel"},{"m":"GET","p":"/api/webos/auth/session","g":"auth","guard":"open"},{"m":"GET","p":"/api/webos/auth/telegram","g":"auth","guard":"open"},{"m":"POST","p":"/api/webos/auth/telegram","g":"auth","guard":"open"},{"m":"GET","p":"/api/webos/auth/telegram/poll","g":"auth","guard":"open"},{"m":"GET","p":"/api/webos/citadel/audit/log","g":"citadel","guard":"admin"},{"m":"GET","p":"/api/webos/citadel/compliance","g":"citadel","guard":"open"},{"m":"GET","p":"/api/webos/citadel/rbac/users","g":"citadel","guard":"admin"},{"m":"GET","p":"/api/webos/citadel/security/status","g":"citadel","guard":"open"},{"m":"POST","p":"/api/webos/citadel/validate","g":"citadel","guard":"open"},{"m":"POST","p":"/api/webos/security/anonymize","g":"citadel","guard":"open"},{"m":"POST","p":"/api/webos/svc/dsk/immudb/append","g":"citadel","guard":"session"},{"m":"GET","p":"/api/webos/svc/dsk/immudb/entries","g":"citadel","guard":"open"},{"m":"GET","p":"/api/webos/svc/dsk/immudb/search","g":"citadel","guard":"open"},{"m":"GET","p":"/api/webos/svc/dsk/immudb/units","g":"citadel","guard":"open"},{"m":"GET","p":"/api/webos/svc/dsk/immudb/verify","g":"citadel","guard":"open"},{"m":"GET","p":"/api/webos/v6/rust_citadel/metrics","g":"citadel","guard":"open"},{"m":"POST","p":"/api/webos/v6/rust_citadel/scan","g":"citadel","guard":"open"},{"m":"GET","p":"/api/webos/audit","g":"monolith","guard":"open"},{"m":"GET","p":"/api/webos/documents/<doc_id>","g":"monolith","guard":"open"},{"m":"POST","p":"/api/webos/documents/fts5","g":"monolith","guard":"open"},{"m":"GET","p":"/api/webos/documents/list","g":"monolith","guard":"open"},{"m":"POST","p":"/api/webos/documents/modify","g":"monolith","guard":"session"},{"m":"GET","p":"/api/webos/documents/search","g":"monolith","guard":"open"},{"m":"POST","p":"/api/webos/documents/vector","g":"monolith","guard":"open"},{"m":"POST","p":"/api/webos/ingest","g":"monolith","guard":"session"},{"m":"GET","p":"/api/webos/mono/reflex/status","g":"monolith","guard":"open"},{"m":"GET","p":"/api/webos/stats","g":"monolith","guard":"open"},{"m":"GET","p":"/api/webos/cot/metrics","g":"sacred","guard":"open"},{"m":"GET","p":"/api/webos/nlp/analyze","g":"sacred","guard":"open"},{"m":"GET","p":"/api/webos/nlp/biomes","g":"sacred","guard":"open"},{"m":"POST","p":"/api/webos/nlp/chat","g":"sacred","guard":"session"},{"m":"GET","p":"/api/webos/nlp/intent","g":"sacred","guard":"open"},{"m":"POST","p":"/api/webos/nlp/process","g":"sacred","guard":"open"},{"m":"GET","p":"/api/webos/nlp/sentiment","g":"sacred","guard":"open"},{"m":"GET","p":"/api/webos/nlp/tensor","g":"sacred","guard":"open"},{"m":"GET","p":"/api/webos/sacred/cache_metrics","g":"sacred","guard":"open"},{"m":"GET","p":"/api/webos/sacred/equation","g":"sacred","guard":"open"},{"m":"GET","p":"/api/webos/sacred/metrics","g":"sacred","guard":"open"},{"m":"GET","p":"/api/webos/sacred/route","g":"sacred","guard":"session"},{"m":"POST","p":"/api/webos/sacred/scan","g":"sacred","guard":"session"},{"m":"POST","p":"/api/webos/sacred/scan/cot","g":"sacred","guard":"session"},{"m":"GET","p":"/api/webos/sacred/semantic_search","g":"sacred","guard":"session"},{"m":"GET","p":"/api/webos/services","g":"service","guard":"admin"},{"m":"POST","p":"/api/webos/services/<name>/<action>","g":"service","guard":"admin"},{"m":"GET","p":"/api/webos/services/<name>/config","g":"service","guard":"admin"},{"m":"GET","p":"/api/webos/services/<name>/logs","g":"service","guard":"admin"},{"m":"GET","p":"/api/webos/cortex/stats","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/hardware/profile","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/health/optimizations","g":"system","guard":"open"},{"m":"POST","p":"/api/webos/kameleon/format","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/kameleon/formats","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/leon/status","g":"system","guard":"open"},{"m":"POST","p":"/api/webos/leon/think","g":"system","guard":"open"},{"m":"POST","p":"/api/webos/leon/transcribe","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/performance/dashboard","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/reflex/status","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/system/hardware","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/system/physics","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/system/stats","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/system/storage","g":"system","guard":"open"},{"m":"GET","p":"/api/webos/tech","g":"tech","guard":"open"},{"m":"GET","p":"/api/webos/tech/","g":"tech","guard":"open"},{"m":"POST","p":"/api/webos/tech/v6.1/deep/bifrost-json-bridge/validate","g":"tech","guard":"open"},{"m":"GET","p":"/api/webos/tech/v6.1/foundation","g":"tech","guard":"open"},{"m":"POST","p":"/api/webos/tech/v6.1/foundation/ckm-memory","g":"tech","guard":"open"},{"m":"POST","p":"/api/webos/tech/v6.1/foundation/consciousness-bridge","g":"tech","guard":"open"},{"m":"POST","p":"/api/webos/tech/v6.1/foundation/rlm-core/validate","g":"tech","guard":"open"},{"m":"POST","p":"/api/webos/tech/v6.1/foundation/unified-sql-engine/query","g":"tech","guard":"open"},{"m":"POST","p":"/api/webos/tech/v6.1/self-healing/repair","g":"tech","guard":"open"},{"m":"POST","p":"/api/webos/tech/v6.1/wasm/tokenize","g":"tech","guard":"open"},{"m":"OPTIONS","p":"/<path:path>","g":"utility","guard":"open"},{"m":"POST","p":"/api/webos/actions/confirm","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/actions/pending","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/actions/risk","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/alexandria/batch_telemetry","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/alexandria/database","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/alexandria/list","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/alexandria/shards","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/alexandria/shards/count","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/alexandria/stats","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/alexandria/tables","g":"utility","guard":"open"},{"m":"POST","p":"/api/webos/backup/create","g":"utility","guard":"admin"},{"m":"GET","p":"/api/webos/bifrost/status","g":"utility","guard":"open"},{"m":"DELETE","p":"/api/webos/cache/flush","g":"utility","guard":"admin"},{"m":"GET","p":"/api/webos/cache/get","g":"utility","guard":"admin"},{"m":"GET","p":"/api/webos/cache/keys","g":"utility","guard":"admin"},{"m":"POST","p":"/api/webos/cache/set","g":"utility","guard":"admin"},{"m":"GET","p":"/api/webos/cache/stats","g":"utility","guard":"admin"},{"m":"GET","p":"/api/webos/config/status","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/config/trinity","g":"utility","guard":"open"},{"m":"POST","p":"/api/webos/config/trinity","g":"utility","guard":"admin"},{"m":"GET","p":"/api/webos/database","g":"utility","guard":"open"},{"m":"POST","p":"/api/webos/database/query","g":"utility","guard":"admin"},{"m":"GET","p":"/api/webos/database/tables","g":"utility","guard":"admin"},{"m":"GET","p":"/api/webos/dsk/status","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/knowledge/bosonic","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/knowledge/bu","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/knowledge/periodic","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/logs","g":"utility","guard":"admin"},{"m":"GET","p":"/api/webos/pole_m/status","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/telemetry/events","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/telemetry/summary","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/test/files","g":"utility","guard":"admin"},{"m":"POST","p":"/api/webos/test/ingest","g":"utility","guard":"open"},{"m":"POST","p":"/api/webos/test/run","g":"utility","guard":"admin"},{"m":"POST","p":"/api/webos/tts/synthesize","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/v1/dsk/audit","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/v1/dsk/events","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/v1/dsk/stats","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/v6/certified_invariants","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/v6/lagrangian/process","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/v6/wave-function","g":"utility","guard":"open"},{"m":"POST","p":"/api/webos/v6/wave-function","g":"utility","guard":"open"},{"m":"POST","p":"/api/webos/v7/cortex/chat","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/v7/cortex/quantum/route","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/v7/cortex/state","g":"utility","guard":"open"},{"m":"GET","p":"/api/webos/v7/cortex/wave/evolve","g":"utility","guard":"open"},{"m":"GET","p":"/health","g":"utility","guard":"open"},{"m":"GET","p":"/healthz","g":"utility","guard":"open"},{"m":"GET","p":"/metrics","g":"utility","guard":"open"},{"m":"GET","p":"/citadel","g":"web","guard":"open"}];

const GROUPS = {
    system:   'System & hardware',
    kameleon: 'Kameleon formats',
    leon:     'Leon Kameleon vessel',
    sacred:   'Sacred Router (screened)',
    citadel:  'Citadel security',
    monolith: 'Monolith documents',
    auth:     'The gate (auth)',
    service:  'Service fleet',
    web:      'Web UI routes',
    tech:     'V6.1 tech surface',
    utility:  'Utilities & data'
};

const Bridge = { group: 'sacred', endpoints: ENDPOINTS, query: '', selected: -1, last: null };
window.Bridge = Bridge;

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ==================== TABS ====================
function switchTab(tab) {
    document.querySelectorAll('.bridge-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.getElementById('panel-bridge').classList.toggle('active', tab === 'bridge');
    document.getElementById('panel-resources').classList.toggle('active', tab === 'resources');
    if (tab === 'resources') loadResources();
    if (tab === 'bridge') renderBridge();
}
window.switchTab = switchTab;

// ==================== API BRIDGE ====================
function renderBridge() {
    const list = document.getElementById('bridge-groups');
    const counts = {};
    ENDPOINTS.forEach(e => { counts[e.g] = (counts[e.g] || 0) + 1; });
    list.innerHTML = Object.keys(GROUPS).filter(g => counts[g]).map(g =>
        `<button class="bridge-group-btn ${g === Bridge.group ? 'active' : ''}" onclick="Bridge.selectGroup('${g}')">
            <span>${esc(GROUPS[g])}</span><span class="count">${counts[g]}</span>
        </button>`).join('');

    const q = Bridge.query;
    const rows = ENDPOINTS.filter(e => e.g === Bridge.group &&
        (!q || e.p.toLowerCase().includes(q) || e.m.toLowerCase().includes(q) ||
         e.guard.includes(q) || (GROUPS[e.g] || '').toLowerCase().includes(q)));
    const total = ENDPOINTS.length;
    const shown = q ? rows.length : ENDPOINTS.filter(e => e.g === Bridge.group).length;
    const countEl = document.getElementById('bridge-count');
    if (countEl) countEl.textContent = q ? `${shown} / ${total} doors match “${Bridge.query}”` : `${total} doors · ${Object.keys(GROUPS).length} groups`;
    const table = document.getElementById('bridge-endpoints');
    table.innerHTML = `<tr><th>Method</th><th>Path</th><th>Guard</th><th>Call</th></tr>` + rows.map((e) => {
        const idx = ENDPOINTS.indexOf(e);
        const guardCls = e.guard === 'open' ? 'open' : e.guard;
        return `<tr class="ep-row ${idx === Bridge.selected ? 'selected' : ''}" onclick="Bridge.select(${idx})">
            <td><span class="method m-${e.m.toLowerCase()}">${e.m}</span></td>
            <td class="path">${esc(e.p)}</td>
            <td><span class="guard ${guardCls}">${e.guard}</span></td>
            <td><button class="call-btn" onclick="event.stopPropagation(); Bridge.call(${idx})">CALL</button></td>
        </tr>`;
    }).join('');
}
window.renderBridge = renderBridge;

Bridge.selectGroup = function (g) { Bridge.group = g; Bridge.selected = -1; renderBridge(); };

// The registry is 123 doors: a filter is the difference between a map and a
// wall. It matches path, method, group and guard.
Bridge.query = '';
Bridge.filter = function (q) { Bridge.query = String(q || '').toLowerCase(); renderBridge(); };

// Selecting an endpoint prepares its call: path parameters become inputs and
// a body template appears for writing doors.
Bridge.select = function (idx) {
    Bridge.selected = idx;
    const e = ENDPOINTS[idx];
    const names = [...e.p.matchAll(/<([^>:]+)(?::[^>]+)?>/g)].map(m => m[1]);
    const box = document.getElementById('bridge-params');
    box.innerHTML = names.map(n => `<label>${esc(n)} <input data-param="${esc(n)}" placeholder="${esc(n)}"></label>`).join('') ||
        '<span class="dim">no path parameters</span>';
    const bodyEl = document.getElementById('bridge-body');
    if (bodyEl && !bodyEl.value.trim() && ['POST', 'PUT', 'PATCH'].includes(e.m)) {
        bodyEl.value = '{"text": "…"}';
    }
    document.getElementById('bridge-call-status').textContent =
        `Selected ${e.m} ${e.p} — guard: ${e.guard}. Press CALL to execute through the gate.`;
    renderBridge();
};

Bridge.call = async function (idx) {
    const e = ENDPOINTS[idx];
    const out = document.getElementById('bridge-response');
    const status = document.getElementById('bridge-call-status');
    const paramValues = {};
    document.querySelectorAll('#bridge-params input').forEach(inp => { paramValues[inp.dataset.param] = inp.value; });
    let pi = 0;
    const used = [...e.p.matchAll(/<([^>:]+)(?::[^>]+)?>/g)].map(m => m[1]);
    let path = e.p.replace(/<[^>]+>/g, () => {
        const name = used[pi++];
        return encodeURIComponent(paramValues[name] || 'x');
    });
    const bodyEl = document.getElementById('bridge-body');
    let body = null;
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(e.m) && bodyEl && bodyEl.value.trim()) {
        try { body = JSON.parse(bodyEl.value); } catch (err) { body = { text: bodyEl.value }; }
    }
    status.textContent = `CALLING ${e.m} ${path} …`;
    out.textContent = '';
    try {
        const t0 = performance.now();
        // raw=true: the real status, body and content type come back instead of
        // a thrown error, so a 404/409/500 reads as itself.
        const res = await citadelOSAPI.request(e.m, path.replace(/^\/api\/webos/, ''), body, true, 0, true);
        const ms = Math.round(performance.now() - t0);
        const text = typeof res.body === 'string' ? res.body : JSON.stringify(res.body, null, 2);
        const bytes = new Blob([text || '']).size;
        status.textContent = `${e.m} ${path} → ${res.status}${res.ok ? '' : ' (not ok)'} · ${ms}ms · ${bytes} B`;
        out.textContent = (text || '(empty body)').slice(0, 20000);
        Bridge.last = { method: e.m, path, status: res.status, ms, bytes, at: Date.now(), body: (e.m === 'GET' ? null : body) };
    } catch (err) {
        status.textContent = `${e.m} ${path} → ${err.name === 'SessionExpired' ? '401 — the gate closed the session' : err.message}`;
        out.textContent = String(err.message || err);
        Bridge.last = { method: e.m, path, error: String(err.message || err), at: Date.now() };
    }
};

// Curl export of the last call — the fastest way to reproduce a door outside
// the browser. The token is the shell's own session (never logged).
Bridge.curl = function () {
    const last = Bridge.last;
    if (!last) { document.getElementById('bridge-call-status').textContent = 'No call yet.'; return; }
    const token = (citadelOSAPI.auth && citadelOSAPI.auth.token) || '';
    const q = last.path.startsWith('/') ? last.path : '/' + last.path;
    const parts = [`curl -sS -X ${last.method} 'http://127.0.0.1:8000${q}'`];
    if (token) parts.push(` -H 'Authorization: Bearer ${token}'`);
    if (last.body) parts.push(` -H 'Content-Type: application/json' -d '${JSON.stringify(last.body)}'`);
    const cmd = parts.join(' \\');
    navigator.clipboard.writeText(cmd).then(
        () => { document.getElementById('bridge-call-status').textContent = 'curl copied to clipboard'; },
        () => { document.getElementById('bridge-response').textContent = cmd; });
};

// ==================== RESOURCES ====================
// What the WebOS stands on: the host (/sda) it runs inside, the MicroOS (/sdb)
// it serves, the hardware profile, the canonicals and the lifecycle scripts.
async function loadResources() {
    // Hardware profile — live from the Cortex
    try {
        const hw = await citadelOSAPI.request('GET', '/system/hardware', null, false);
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v == null ? '—' : v; };
        set('hw-board', `${hw.board && hw.board.vendor} ${hw.board && hw.board.name}`.trim() || hw.platform);
        set('hw-cpu', hw.cpu);
        set('hw-cores', hw.cores != null ? `${hw.cores} cores @ ${Math.round(hw.cpu_freq_mhz || 0)} MHz` : '—');
        set('hw-gpu', `${hw.gpu || '—'}${hw.webgl ? ' · WebGL' : ''}${hw.vram_mb ? ' · ' + hw.vram_mb + ' MB' : ''}`);
        set('hw-ram', hw.ram_gb != null ? `${hw.ram_gb} GB` : '—');
        set('hw-profile', `${hw.platform} (${hw.anchor})`);
    } catch (e) { /* offline */ }

    // Live service fleet — what is actually running right now
    try {
        const s = await citadelOSAPI.request('GET', '/services', null, true);
        const svc = (s && s.services) || [];
        const el = document.getElementById('res-services');
        if (el) {
            el.innerHTML = svc.length ? svc.map(x =>
                `<div class="res-row"><span>${esc(x.name)}</span><span class="${x.status === 'running' ? 'good' : 'bad'}">${esc(x.status)}${x.pid ? ' · pid ' + esc(x.pid) : ''}${x.port ? ' · :' + esc(x.port) : ''}${x.cores ? ' · cores ' + esc(x.cores) : ''}</span></div>`).join('')
                : '<div class="res-row dim">gate session required for the fleet list</div>';
        }
    } catch (e) { /* gate */ }
}
window.loadResources = loadResources;

document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && Bridge.selected >= 0) {
        ev.preventDefault();
        Bridge.call(Bridge.selected);
    }
});
document.addEventListener('DOMContentLoaded', () => { renderBridge(); loadResources(); });
})();

// The runtime contract, reported from the shell's own declaration.
document.addEventListener('DOMContentLoaded', () => {
    const el = document.getElementById('res-runtime');
    if (el && window.CITADELOS_RUNTIME) {
        el.textContent = `${window.CITADELOS_RUNTIME.host} · ${window.CITADELOS_RUNTIME.interpreter}`;
    }
});
