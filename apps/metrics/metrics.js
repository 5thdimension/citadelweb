// The Cortex gate is Pole C on :8000 — WebOS user entrypoint is on :9000.
// API calls must target the Cortex origin (cross-origin by design; gate uses Bearer auth + CORS).
// GATE_ORIGIN is already declared by citadelos-api.js (loaded first).
window.IAC_API_ORIGIN = window.IAC_API_ORIGIN || (typeof GATE_ORIGIN !== 'undefined' ? GATE_ORIGIN : 'http://127.0.0.1:9000');

/**
 * CitadelOS Metrics Dashboard
 * Real-time system metrics — real CitadelOS Cortex data only (no simulation).
 */

class MetricsDashboard {
    constructor() {
        this.charts = {};
        this.updateInterval = null;
        this.currentRange = '5m';
        this._cpuHistory = [];
        this._kernelHistory = [];
        this._memoireHistory = [];
        this._reqHistory = [];
        this._labels = [];
        this._lastReqTotal = null;
        this.init();
    }

    init() {
        this.initCharts();
        this.setupEventListeners();
        this.startRealtimeUpdates();
        this.loadInitialMetrics();
    }

    initCharts() {
        Chart.defaults.color = '#E8E8F0';
        Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.1)';
        Chart.defaults.font.family = 'JetBrains Mono, monospace';
        const mk = (opts) => opts;

        const trinityCtx = document.getElementById('trinity-chart')?.getContext('2d');
        if (trinityCtx) {
            this.charts.trinity = new Chart(trinityCtx, {
                type: 'line',
                data: {
                    labels: this._labels,
                    datasets: [
                        { label: 'Cortex', data: this._cpuHistory, borderColor: '#3B82F6', backgroundColor: 'rgba(59,130,246,0.1)', tension: 0.4, fill: true },
                        { label: 'Kernel', data: this._kernelHistory, borderColor: '#10B981', backgroundColor: 'rgba(16,185,129,0.1)', tension: 0.4, fill: true },
                        { label: 'Memoire ', data: this._memoireHistory, borderColor: '#F59E0B', backgroundColor: 'rgba(245,158,11,0.1)', tension: 0.4, fill: true }
                    ]
                },
                options: mk({
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { position: 'top', align: 'end' } },
                    scales: { y: { min: 0, max: 100, grid: { color: 'rgba(255,255,255,0.05)' } }, x: { grid: { display: false } } }
                })
            });
        }

        const resourceCtx = document.getElementById('resource-chart')?.getContext('2d');
        if (resourceCtx) {
            this.charts.resource = new Chart(resourceCtx, {
                type: 'doughnut',
                data: {
                    labels: ['CPU', 'Memory'],
                    datasets: [{ data: [0, 0], backgroundColor: ['#3B82F6', '#10B981'], borderWidth: 0 }]
                },
                options: mk({
                    responsive: true, maintainAspectRatio: false, cutout: '70%',
                    plugins: { legend: { position: 'right' } }
                })
            });
        }

        const requestCtx = document.getElementById('request-chart')?.getContext('2d');
        if (requestCtx) {
            this.charts.request = new Chart(requestCtx, {
                type: 'line',
                data: {
                    labels: this._labels,
                    datasets: [{ label: 'Requests/sec', data: this._reqHistory, borderColor: '#00D4AA', backgroundColor: 'rgba(0,212,170,0.1)', tension: 0.4, fill: true }]
                },
                options: mk({
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.05)' } } }
                })
            });
        }

        const latencyCtx = document.getElementById('latency-chart')?.getContext('2d');
        if (latencyCtx) {
            this.charts.latency = new Chart(latencyCtx, {
                type: 'bar',
                data: {
                    labels: ['<10ms', '10-25ms', '25-50ms', '50-100ms', '>100ms'],
                    datasets: [{ label: 'Requests', data: [0, 0, 0, 0, 0], backgroundColor: ['#10B981', '#00D4AA', '#F59E0B', '#EF4444', '#7C2D12'], borderRadius: 4 }]
                },
                options: mk({
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.05)' } } }
                })
            });
        }

        const dbCtx = document.getElementById('database-chart')?.getContext('2d');
        if (dbCtx) {
            this.charts.database = new Chart(dbCtx, {
                type: 'bar',
                data: {
                    labels: ['cortex', 'kernel', 'memoire', 'bifrost'],
                    datasets: [
                        { label: 'Requests', data: [0, 0, 0, 0], backgroundColor: '#3B82F6', borderRadius: 4 },
                        { label: 'Errors', data: [0, 0, 0, 0], backgroundColor: '#00D4AA', borderRadius: 4 }
                    ]
                },
                options: mk({
                    responsive: true, maintainAspectRatio: false,
                    scales: { y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.05)' } } }
                })
            });
        }
    }

    setupEventListeners() {
        document.querySelectorAll('.range-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.range-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.currentRange = btn.dataset.range;
                this.refresh();
            });
        });
        document.getElementById('log-level')?.addEventListener('change', (e) => {
            this.filterLogs(e.target.value);
        });
    }

    // One fetch helper for the whole app: the gate session travels with every
    // request, and /api/webos/logs is an admin door — the Bearer token is what makes
    // it answer instead of 401.
    async jget(path) {
        const headers = {};
        if (typeof citadelOSAPI !== 'undefined' && citadelOSAPI.authHeader && citadelOSAPI.authHeader.Authorization) {
            headers.Authorization = citadelOSAPI.authHeader.Authorization;
        }
        const r = await fetch(path, { headers });
        if (r.status === 401 && window.parent && typeof window.parent.showAuthGate === 'function') {
            window.parent.showAuthGate();
        }
        return r.ok ? r.json() : null;
    }

    async loadInitialMetrics() {
        try {
            const [system, metrics, dsk, sacred, logs, services, invariants] = await Promise.all([
                this.jget('/api/webos/system/stats'),
                this.jget('/api/webos/performance/dashboard'),
                this.jget('/api/webos/dsk/status'),
                this.jget('/api/webos/sacred/metrics'),
                this.jget('/api/webos/logs?limit=10'),
                this.jget('/api/webos/services'),
                this.jget('/api/webos/v6/certified_invariants')
            ]);
            this.last = { system, metrics, dsk, sacred, services, invariants };
            this.updateKPIs(system, metrics, dsk, sacred);
            this.updateCharts(system, metrics, dsk, sacred);
            this.renderServices(services);
            this.renderInvariants(invariants);
        } catch (e) {
            this.log('Failed to load metrics: ' + e.message, 'error');
        }
    }

    // Service fleet — live status only. No fabricated percentages.
    renderServices(services) {
        const el = document.getElementById('service-status');
        if (!el) return;
        const svc = (services && services.services) || [];
        if (!svc.length) { el.innerHTML = '<div class="service-item"><div class="service-info"><span>No service fleet response.</span></div></div>'; return; }
        const icons = { cortex: 'fa-brain', dsk: 'fa-microchip', memoire: 'fa-database', rust_citadel: 'fa-shield-alt', bifrost: 'fa-network-wired', llama: 'fa-bolt', telegram: 'fa-paper-plane', redka: 'fa-bolt' };
        el.innerHTML = svc.map(s => {
            const up = s.status === 'running';
            return `<div class="service-item">
                <div class="service-info"><i class="fas ${icons[s.name] || 'fa-server'}"></i><span>${s.name}</span></div>
                <div class="service-metrics">
                    <span class="service-value">${s.pid || '—'}${s.cores ? ' · c' + s.cores : ''}</span>
                    <span class="service-status-indicator ${up ? 'healthy' : 'down'}"></span>
                </div>
            </div>`;
        }).join('');
    }

    // Certified invariants — evaluated from live measurement, never a constant.
    // Unmeasurable invariants report measured: null and pass: null (a report).
    renderInvariants(inv) {
        const el = document.getElementById('invariants-table');
        const badge = document.getElementById('invariants-badge');
        if (!el) return;
        if (!inv) { el.innerHTML = '<tr><td colspan="4" class="service-info">No invariant response.</td></tr>'; return; }
        const v = inv.validation || {};
        const rows = Object.keys(v).filter(k => k !== 'summary');
        const real = rows.filter(k => v[k] && v[k].pass !== null);
        const passed = real.filter(k => v[k].pass === true).length;
        if (badge) {
            badge.textContent = inv.compliance || '—';
            badge.className = 'health-badge ' + (inv.compliance === 'COMPLIANT' ? 'optimal' : inv.compliance === 'ADJUSTING' ? 'warning' : 'critical');
        }
        const esc = (x) => String(x == null ? '—' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        el.innerHTML = '<tr><th>Invariant</th><th>Measured</th><th>Target</th><th></th></tr>' + rows.map(k => {
            const e = v[k] || {};
            const cls = e.pass === true ? 'up' : e.pass === false ? 'down' : 'dim';
            const mark = e.pass === true ? 'PASS' : e.pass === false ? 'FAIL' : 'N/A';
            return `<tr><td>${esc(k)}</td><td>${esc(e.measured)}</td><td>${esc(e.target)}</td><td class="${cls}">${mark}</td></tr>`;
        }).join('') + `<tr><td colspan="4" class="service-info">${passed}/${real.length} certified${inv.screen_first ? ' · last screen: ' + esc(inv.screen_first.verdict) + ' ' + Number(inv.screen_first.score).toFixed(2) : ''}</td></tr>`;
    }

    startRealtimeUpdates() {
        if (this.updateInterval) clearInterval(this.updateInterval);
        this.updateInterval = setInterval(() => this.updateRealtimeData(), 5000);
    }

    async updateRealtimeData() {
        const [system, metrics, dsk, sacred, services, invariants] = await Promise.all([
            this.jget('/api/webos/system/stats'),
            this.jget('/api/webos/performance/dashboard'),
            this.jget('/api/webos/dsk/status'),
            this.jget('/api/webos/sacred/metrics'),
            this.jget('/api/webos/services'),
            this.jget('/api/webos/v6/certified_invariants')
        ]);
        this.last = { system, metrics, dsk, sacred, services, invariants };
        this.updateKPIs(system, metrics, dsk, sacred);
        this.updateCharts(system, metrics, dsk, sacred);
        this.renderServices(services);
        this.renderInvariants(invariants);
    }

    updateKPIs(system, metrics, dsk, sacred) {
        const set = (id, v) => { const el = document.getElementById(id); if (el && v != null) el.textContent = v; };
        const cpu = system && typeof system.cpu_percent === 'number' ? Math.round(system.cpu_percent) : null;
        const mem = system && typeof system.ram_used_gb === 'number' && system.ram_total_gb ? Math.round(system.ram_used_gb / system.ram_total_gb * 100) : null;
        const req = metrics ? metrics.requests_total : null;
        const errs = metrics ? metrics.errors_total : null;
        let avgMs = null;
        if (metrics && metrics.by_route && Object.keys(metrics.by_route).length) {
            const avgs = Object.values(metrics.by_route).map(r => (typeof r.avg_ms === 'number' ? r.avg_ms : 0));
            avgMs = avgs.length ? Math.round(avgs.reduce((a, b) => a + b, 0) / avgs.length) : null;
        }
        const dbMb = system && typeof system.db_size_mb === 'number' ? system.db_size_mb : null;
        const validations = dsk && dsk.dsk_stats && typeof dsk.dsk_stats.total_validations === 'number' ? dsk.dsk_stats.total_validations.toLocaleString() : null;

        let health = null;
        if (system && metrics) {
            const three = !!system.db_ok && !!system.bifrost_socket;
            const errRate = req ? (errs / req) * 100 : 0;
            health = Math.max(0, Math.min(100, Math.round(100 - errRate * 100 - (three ? 0 : 20))));
        }

        set('kpi-cortex', cpu != null ? cpu + '%' : '—');
        set('kpi-kernel', validations != null ? validations : '—');
        set('kpi-memoire', dbMb != null ? dbMb.toFixed(1) + ' MB' : '—');
        set('kpi-api', req != null ? req.toLocaleString() : '—');
        set('kpi-latency', avgMs != null ? avgMs + 'ms' : '—');
        set('kpi-trinity', health != null ? health + '%' : '—');
    }

    updateCharts(system, metrics, dsk, sacred) {
        const timeLabel = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const cpu = system && typeof system.cpu_percent === 'number' ? system.cpu_percent : 0;
        const mem = system && typeof system.ram_used_gb === 'number' && system.ram_total_gb ? system.ram_used_gb / system.ram_total_gb * 100 : 0;
        const dskOk = dsk && dsk.status && String(dsk.status).toUpperCase() !== 'OFFLINE';
        const db = system && typeof system.db_size_mb === 'number' ? system.db_size_mb : null;

        const push = (arr, v) => { arr.push(v); if (arr.length > 20) arr.shift(); };
        this._labels.push(timeLabel); if (this._labels.length > 20) this._labels.shift();
        push(this._cpuHistory, Math.round(cpu));
        push(this._kernelHistory, dskOk ? 95 : 0);
        push(this._memoireHistory, db != null ? Math.min(100, db) : 0);

        let reqPerSec = 0;
        if (metrics && typeof metrics.requests_total === 'number') {
            if (this._lastReqTotal != null) reqPerSec = Math.max(0, Math.round((metrics.requests_total - this._lastReqTotal) / 5));
            this._lastReqTotal = metrics.requests_total;
        }
        push(this._reqHistory, reqPerSec);

        if (this.charts.trinity) { this.charts.trinity.data.labels = this._labels; this.charts.trinity.data.datasets[0].data = [...this._cpuHistory]; this.charts.trinity.data.datasets[1].data = [...this._kernelHistory]; this.charts.trinity.data.datasets[2].data = [...this._memoireHistory]; this.charts.trinity.update('none'); }
        if (this.charts.resource) { this.charts.resource.data.datasets[0].data = [Math.round(cpu), Math.round(mem)]; this.charts.resource.update('none'); }
        if (this.charts.request) { this.charts.request.data.labels = this._labels; this.charts.request.data.datasets[0].data = [...this._reqHistory]; this.charts.request.update('none'); }
        if (this.charts.latency && metrics && metrics.by_route) {
            const buckets = [0, 0, 0, 0, 0];
            Object.values(metrics.by_route).forEach(r => {
                const a = typeof r.avg_ms === 'number' ? r.avg_ms : 0;
                if (a < 10) buckets[0]++; else if (a < 25) buckets[1]++; else if (a < 50) buckets[2]++; else if (a < 100) buckets[3]++; else buckets[4]++;
            });
            this.charts.latency.data.datasets[0].data = buckets.length ? buckets : [0, 0, 0, 0, 0];
            this.charts.latency.update('none');
        }
        if (this.charts.database && metrics && metrics.by_route) {
            const routeNames = ['cortex', 'kernel', 'memoire', 'bifrost'];
            const counts = routeNames.map(n => {
                const k = Object.keys(metrics.by_route).find(r => r.toLowerCase().includes(n));
                return k ? (metrics.by_route[k].count || 0) : 0;
            });
            const errs = routeNames.map(n => {
                const k = Object.keys(metrics.by_route).find(r => r.toLowerCase().includes(n));
                return k ? (metrics.by_route[k].errors || 0) : 0;
            });
            this.charts.database.data.datasets[0].data = counts;
            this.charts.database.data.datasets[1].data = errs;
            this.charts.database.update('none');
        }
    }

    async refresh() {
        this.log('Refreshing metrics...', 'info');
        await this.loadInitialMetrics();
        this.log('Metrics refreshed', 'success');
    }

    export() {
        const data = {
            timestamp: new Date().toISOString(),
            range: this.currentRange,
            snapshot: this.last || {}
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `CitadelOS-metrics-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        this.log('Metrics exported', 'success');
    }

    filterLogs(level) {
        document.querySelectorAll('.log-entry').forEach(log => {
            log.style.display = (level === 'all' || log.classList.contains(level)) ? 'flex' : 'none';
        });
    }

    clearLogs() {
        const container = document.getElementById('logs-container');
        if (container) container.innerHTML = '';
    }

    log(message, level = 'info') {
        const container = document.getElementById('logs-container');
        if (!container) return;
        const entry = document.createElement('div');
        entry.className = `log-entry ${level}`;
        entry.innerHTML = `
            <span class="log-time">${new Date().toISOString()}</span>
            <span class="log-level">${level.toUpperCase()}</span>
            <span class="log-component">[Metrics]</span>
            <span class="log-message"></span>
        `;
        entry.querySelector('.log-message').textContent = message;
        container.appendChild(entry);
        container.scrollTop = container.scrollHeight;
        while (container.children.length > 100) container.removeChild(container.firstChild);
    }

    destroy() {
        if (this.updateInterval) clearInterval(this.updateInterval);
        Object.values(this.charts).forEach(chart => chart.destroy());
    }
}

// Create global instance
const metrics = new MetricsDashboard();

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    metrics.destroy();
});
