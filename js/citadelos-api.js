// The WebOS shell on :9000 is the only origin the browser talks to. It serves
// the desktop AND proxies /api/webos/* to the Cortex gate (:8000) — the one screened
// boundary — so the session token, the CORS surface and the auth door are all
// the same origin. This is what makes 127.0.0.1 (local) and 0.0.0.0 / any
// external interface (cloud path) behave identically: the browser never needs
// :8000, which stays loopback-only.
const GATE_ORIGIN = (typeof window !== 'undefined' && window.IAC_API_ORIGIN)
    ? window.IAC_API_ORIGIN
    : ((typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null')
        ? window.location.origin.replace('://0.0.0.0', '://127.0.0.1')
        : 'http://127.0.0.1:9000');
window.IAC_API_ORIGIN = window.IAC_API_ORIGIN || GATE_ORIGIN;

// Reserved namespace for the internal services the gate does not expose over
// HTTP (DSK :8003, Rust Citadel :8500, Atomic Chat :1339). The shell proxies
// /api/webos/svc/* straight to them. Gate routes (/api/webos/dsk/status, /api/webos/v1/dsk/*,
// /api/webos/v6/rust_citadel/*) are NOT in this namespace and stay on the gate.
const SVC_ORIGIN = (typeof window !== 'undefined')
    ? (window.IAC_SVC_ORIGIN || (window.location && window.location.origin && window.location.origin !== 'null' ? window.location.origin.replace('://0.0.0.0', '://127.0.0.1') : 'http://127.0.0.1:9000'))
    : 'http://127.0.0.1:9000';
window.IAC_SVC_ORIGIN = window.IAC_SVC_ORIGIN || SVC_ORIGIN;

/**
 * CitadelOS Unified API Client
 * Centralized interface for all CitadelOS services
 *
 * Provides:
 * - Session authentication against the :8000 gate (Authorization: Bearer <token>)
 * - Service discovery and health monitoring
 * - Unified request handling
 * - Leon Kameleon vessel (/api/webos/leon/think, /api/webos/leon/status)
 * - Sacred Router screened surfaces (/api/webos/sacred/*) + math metrics
 */

class CitadelOSAPI {
    constructor() {
        this.baseUrl = GATE_ORIGIN;
        this.apiUrl = `${this.baseUrl}/api`;
        this.graphqlUrl = `${this.baseUrl}/graphql`;
        // Direct service namespace (proxied by the shell to :8003/:8500/:1339).
        this.svcUrl = `${SVC_ORIGIN}/api/webos/svc`;

        // Service endpoints (all real Cortex routes; paths are relative to /api)
        this.services = {
            cortex: `${this.baseUrl}/api/webos/cortex/stats`,
            kernel: `${this.baseUrl}/api/webos/dsk/status`,
            memoire: `${this.baseUrl}/api/webos/alexandria/stats`,
            orchestrator: `${this.baseUrl}/api/webos/sacred/metrics`,
            trailbase: `${this.baseUrl}/api/webos/services`,
            graphql: `${this.baseUrl}/api/webos/services`
        };

        // Direct service endpoints (reserved namespace — never the gate).
        this.direct = {
            dsk: `${this.svcUrl}/dsk`,
            dsk7: `${this.svcUrl}/dsk7`,
            citadel: `${this.svcUrl}/citadel`,
            llm: `${this.svcUrl}/llm`
        };

        // Authentication state — the gate mints an in-memory session token
        // ({token, username, role}); there is no refresh token and no expiry
        // field. The server is the only authority: a 401 means re-login.
        this.auth = {
            token: null,
            username: null,
            role: null
        };

        // Fired when the gate rejects the session (restart, revoke, expiry).
        // The shell binds this to show the login gate again.
        this.onAuthLost = null;

        // Request configuration
        this.config = {
            maxRetries: 2,
            retryDelay: 1000,
            timeout: 30000
        };

        // Load stored auth
        this.loadAuth();
    }

    // ==================== AUTHENTICATION ====================

    loadAuth() {
        const stores = [ (typeof localStorage !== 'undefined' ? localStorage : null),
                         (typeof sessionStorage !== 'undefined' ? sessionStorage : null) ];
        for (const st of stores) {
            if (!st) continue;
            try {
                const stored = st.getItem('citadelos_auth');
                if (stored) {
                    const parsed = JSON.parse(stored);
                    if (parsed && parsed.token) {
                        this.auth = { token: parsed.token, username: parsed.username || null, role: parsed.role || null, citadel_grant: parsed.citadel_grant || null };
                        this.setAuthHeader();
                        return;
                    }
                }
            } catch (e) {
                console.warn('[CitadelOS-API] Failed to load auth:', e);
            }
        }
    }

    saveAuth() {
        // The session is shared by every same-origin surface: the shell and
        // the optional standalone apps opened in another tab. It therefore
        // always lives in localStorage; sessionStorage is only a fallback for
        // browsers that block localStorage (Brave shields, hardened profiles).
        try {
            const payload = JSON.stringify(this.auth);
            let written = false;
            try { localStorage.setItem('citadelos_auth', payload); written = true; } catch (e) { /* fall through */ }
            if (!written) {
                try { sessionStorage.setItem('citadelos_auth', payload); } catch (e) { console.warn('[CitadelOS-API] Failed to save auth:', e); }
            }
        } catch (e) {
            console.warn('[CitadelOS-API] Failed to save auth:', e);
        }
    }

    clearAuth() {
        this.auth = { token: null, username: null, role: null };
        try { localStorage.removeItem('citadelos_auth'); } catch (e) { /* ignore */ }
        try { sessionStorage.removeItem('citadelos_auth'); } catch (e) { /* ignore */ }
        delete this.authHeader;
    }

    setAuthHeader() {
        if (this.auth.token) {
            this.authHeader = { 'Authorization': `Bearer ${this.auth.token}` };
        }
    }

    async login(credentials) {
        // POST /api/webos/auth/login {username, password} → {token, username, role,
        // citadel_grant}. The gate validates the credentials, then the Rust
        // Citadel on :8500 attributes the role (RBAC + security quadrant) and
        // its decision record rides with the session.
        //
        // The grant goes through the gate to the Rust Citadel and is the
        // slowest door in the model, but it must stay a bounded door: the
        // login is never retried, and the bound is a guard, not an expected
        // latency. On an idle gate the grant lands in single-digit seconds.
        const previousTimeout = this.config.timeout;
        const previousRetries = this.config.maxRetries;
        this.config.timeout = 60000;
        this.config.maxRetries = 0;
        try {
            const response = await this.post('/auth/login', { ...(credentials || {}), webos_boot: this._bootId() }, false);
            if (response && response.token) {
                this.auth = {
                    token: response.token,
                    username: response.username || (credentials && credentials.username) || null,
                    role: response.role || null,
                    citadel_grant: response.citadel_grant || null
                };
                this.saveAuth();
                this.setAuthHeader();
            }
            return response;
        } finally {
            this.config.timeout = previousTimeout;
            this.config.maxRetries = previousRetries;
        }
    }

    // Validate the stored token against the gate. Sessions are in-memory
    // server-side, so this is the only honest check — and it is what makes
    // "re-login after every restart" work.
    async validateSession() {
        if (!this.auth.token) return false;
        try {
            // The session door needs the token it is asked to validate —
            // requiresAuth must be true or the Bearer header is dropped and
            // the valid session is read as dead (and wiped).
            const session = await this.get('/auth/session', true);
            if (session && session.username) {
                this.auth.username = session.username;
                this.auth.role = session.role || this.auth.role;
                // The Citadel grant rides with the session.
                this.auth.citadel_grant = session.citadel_grant || this.auth.citadel_grant;
                this.saveAuth();
                return true;
            }
        } catch (e) {
            // Only a 401 from the gate is a dead session. A network hiccup or
            // a proxy fault must NOT destroy a valid token — the gate stays
            // the authority and every API call re-checks it.
            if (e && e.name === 'SessionExpired') {
                this.handleAuthLost('Session validation failed');
                return false;
            }
            console.warn('[CitadelOS-API] Session validation inconclusive:', e && e.message);
            return true;
        }
        this.handleAuthLost('Session validation failed');
        return false;
    }

    handleAuthLost(reason) {
        const had = !!this.auth.token;
        this.clearAuth();
        if (had && typeof this.onAuthLost === 'function') {
            try { this.onAuthLost(reason || 'Session lost'); } catch (e) { /* listener error */ }
        }
    }

    async logout() {
        if (this.auth.token) {
            try {
                await this.post('/auth/logout', {});
            } catch (e) {
                console.warn('[CitadelOS-API] Logout error:', e);
            }
        }
        this.clearAuth();
    }

    isAuthenticated() {
        return !!this.auth.token;
    }

    getUser() {
        return this.auth.token ? { username: this.auth.username, role: this.auth.role, citadel_grant: this.auth.citadel_grant } : null;
    }
    
    // ==================== HTTP REQUESTS ====================
    
    _bootId() {
        try { return sessionStorage.getItem('citadelos_boot') || ''; } catch (e) { return ''; }
    }

    async request(method, endpoint, data = null, requiresAuth = true, retryCount = 0, raw = false) {
        const url = endpoint.startsWith('http') ? endpoint
            : endpoint.startsWith('/api/') ? `${this.baseUrl}${endpoint}`
            : `${this.baseUrl}/api/webos${endpoint}`;

        const options = {
            method,
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'X-CitadelOS-Version': '7.0',
                'X-Webos-Boot': this._bootId(),
                ...(this.authHeader && requiresAuth ? this.authHeader : {})
            }
        };

        if (data && method !== 'GET') {
            options.body = JSON.stringify(data);
        }

        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);
            options.signal = controller.signal;

            const response = await fetch(url, options);
            clearTimeout(timeoutId);

            // The gate authenticates every session: a 401 on a request that
            // CARRIED a token is definitive — the session is dead (restart,
            // revoke) and the shell must re-arm the gate. A 401 on a request
            // that carried no token (the login door itself) is a credential
            // error, never a session loss: it must not wipe a live session.
            if (response.status === 401) {
                const carriedToken = requiresAuth && !!(this.authHeader && this.authHeader.Authorization);
                if (carriedToken) {
                    this.handleAuthLost(`401 on ${method} ${endpoint}`);
                    const expired = new Error('Session expired — please sign in again');
                    expired.name = 'SessionExpired';
                    throw expired;
                }
                const denied = new Error('Invalid credentials');
                denied.name = 'AuthDenied';
                throw denied;
            }

            // Raw mode (the API bridge): report the real status, body and
            // content type instead of throwing, so a 404/409/500 is visible as
            // itself rather than as a generic error.
            if (raw) {
                const ct = response.headers.get('content-type') || '';
                const text = await response.text();
                let body = text;
                if (ct.includes('application/json')) {
                    try { body = JSON.parse(text); } catch (e) { /* keep text */ }
                }
                return { status: response.status, ok: response.ok, body, contentType: ct };
            }

            if (!response.ok) {
                const error = await response.json().catch(() => ({}));
                throw new Error(error.message || error.error || `HTTP ${response.status}: ${response.statusText}`);
            }

            // Check if response is JSON
            const contentType = response.headers.get('content-type');
            if (contentType && contentType.includes('application/json')) {
                return await response.json();
            }
            return await response.text();

        } catch (error) {
            if (retryCount < this.config.maxRetries && this.shouldRetry(error)) {
                await this.delay(this.config.retryDelay * Math.pow(2, retryCount));
                return this.request(method, endpoint, data, requiresAuth, retryCount + 1, raw);
            }
            throw error;
        }
    }
    
    shouldRetry(error) {
        return error.name === 'TypeError' || 
               error.name === 'AbortError' || 
               error.message.includes('fetch');
    }
    
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    // HTTP convenience methods
    get(endpoint, requiresAuth = true) {
        return this.request('GET', endpoint, null, requiresAuth);
    }
    
    post(endpoint, data, requiresAuth = true) {
        return this.request('POST', endpoint, data, requiresAuth);
    }
    
    put(endpoint, data, requiresAuth = true) {
        return this.request('PUT', endpoint, data, requiresAuth);
    }
    
    delete(endpoint, requiresAuth = true) {
        return this.request('DELETE', endpoint, null, requiresAuth);
    }
    
    // ==================== SERVICE HEALTH ====================
    
    async checkHealth() {
        try {
            // Real root-level liveness route is /health (not /api/webos/health)
            const response = await this.request('GET', `${this.baseUrl}/health`, null, false);
            return {
                healthy: response && response.status === 'healthy',
                version: response && response.version,
                bifrost: response && response.bifrost,
                services: response && response.services ? response.services : {},
                timestamp: response && response.timestamp
            };
        } catch (e) {
            return { healthy: false, error: e.message };
        }
    }
    
    async getServiceStatus() {
        // Live stat endpoints per service; online is derived from a real fetch
        // through the gate (the Bearer token is what makes guarded doors answer).
        const status = {};
        const probes = {
            cortex: `${this.baseUrl}/api/webos/cortex/stats`,
            kernel: `${this.baseUrl}/api/webos/dsk/status`,
            memoire: `${this.baseUrl}/api/webos/database/tables`,
            orchestrator: `${this.baseUrl}/api/webos/sacred/metrics`
        };
        await Promise.all(Object.keys(probes).map(async (svc) => {
            try {
                // request() attaches the Bearer token and re-arms the gate on 401
                const body = await this.request('GET', probes[svc], null, true);
                status[svc] = {
                    online: body !== null && body !== undefined,
                    status: 'healthy'
                };
            } catch (e) {
                status[svc] = { online: false, status: 'offline', error: e.message };
            }
        }));
        return status;
    }
    
    // ==================== WEBSOCKET ====================
    // The model exposes no WebSocket surface: Bifrost (44B/64B/68B UNIX-DGRAM)
    // is the sole internal transport and JSON terminates at the :8000 gate.
    // This client is therefore HTTP/JSON only — a ws:// URL would 502 behind
    // nginx and has no listener on the Cortex.

    // ==================== TRINITY DUALMIND API ====================
    
    async trinityQuery(query, context = {}) {
        return this.post('/nlp/chat', { message: query, context });
    }
    
    async trinityStatus() {
        return this.get('/cortex/stats');
    }
    
    async cortexProcess(input, options = {}) {
        // v6.1 exposes NLU as GET with ?text=
        const qs = new URLSearchParams({ text: input, ...options }).toString();
        return this.get('/nlp/analyze?' + qs);
    }
    
    async kernelExecute(task, params = {}) {
        return this.get('/v1/dsk/stats');
    }
    
    async memoireStore(key, value, metadata = {}) {
        return this.post('/ingest', { key, value, ...metadata });
    }
    
    async memoireRetrieve(key) {
        return this.get('/documents/list');
    }
    
    // ==================== DATABASE / ALEXANDRIA ====================

    async queryDatabase(dbName, query, params = []) {
        // v6.1 returns {columns, rows}; the app expects an array of row objects
        const r = await this.post('/database/query', { db: dbName, query });
        if (!r || !Array.isArray(r.rows)) return [];
        return r.rows.map(row => {
            const obj = {};
            r.columns.forEach((c, i) => obj[c] = row[i]);
            return obj;
        });
    }

    async listDatabases() {
        // Real databases exposed by v6.1; return {name, description} objects for the app contract
        const core = await this.get('/database/tables').catch(() => ({ tables: [] }));
        const mem = await this.get('/alexandria/tables').catch(() => ({ tables: [] }));
        const databases = [];
        if ((core.tables || []).length) databases.push({ name: 'core', description: 'core.db / iac_core.db' });
        if ((mem.tables || []).length) databases.push({ name: 'alexandria', description: 'alexandria_master.db' });
        return { databases };
    }

    async getTableSchema(dbName, tableName) {
        let columns = [];
        try {
            const r = await this.post('/database/query', { db: dbName, query: `SELECT * FROM "${tableName}" LIMIT 1` });
            if (r && Array.isArray(r.columns)) {
                columns = r.columns.map(c => ({ name: c, type: 'TEXT' }));
            }
        } catch (e) { /* schema unavailable */ }
        return { name: tableName, columns };
    }

    async listTables(dbName) {
        const ep = dbName === 'alexandria' ? '/alexandria/tables' : '/database/tables';
        const r = await this.get(ep);
        return (r && r.tables ? r.tables : []).map(name => ({ name }));
    }
    
    // ==================== GRAPHQL (adapter over real v6.1 REST endpoints) ====================

    async graphql(query, variables = {}) {
        // Introspection → synthesize a schema from the real v6.1 API surface
        if (query.includes('__schema')) {
            return {
                __schema: {
                    queryType: { name: 'Query' },
                    mutationType: null,
                    subscriptionType: null,
                    types: [
                        { name: 'Query', kind: 'OBJECT', description: 'Root query type', fields: [
                            { name: 'databaseTables', type: { name: '[String]' }, description: 'Tables in the core database' },
                            { name: 'sacredMetrics', type: { name: 'JSON' }, description: 'Sacred router equilibrium metrics' },
                            { name: 'services', type: { name: '[Service]' }, description: 'Runtime service status' },
                            { name: 'cortexStats', type: { name: 'JSON' }, description: 'Cortex reflexwall & bifrost status' },
                            { name: 'alexandriaTables', type: { name: '[String]' }, description: 'Alexandria (memory) tables' },
                            { name: 'documents', type: { name: '[Document]' }, description: 'Stored Alexandria documents' }
                        ] },
                        { name: 'Service', kind: 'OBJECT', description: 'A running iAc service', fields: [{ name: 'name', type: { name: 'String' } }, { name: 'status', type: { name: 'String' } }, { name: 'port', type: { name: 'Int' } }] },
                        { name: 'Document', kind: 'OBJECT', description: 'A stored document', fields: [{ name: 'id', type: { name: 'ID' } }, { name: 'title', type: { name: 'String' } }, { name: 'biome', type: { name: 'String' } }] }
                    ]
                }
            };
        }

        // Runtime queries → map known root fields to the real v6.1 endpoints
        const field = (query.match(/\{\s*([a-zA-Z]+)/) || [])[1] || '';
        const endpointMap = {
            databaseTables: '/api/webos/database/tables',
            sacredMetrics: '/api/webos/sacred/metrics',
            services: '/api/webos/services',
            cortexStats: '/api/webos/cortex/stats',
            alexandriaTables: '/api/webos/alexandria/tables',
            documents: '/api/webos/documents/list'
        };

        if (endpointMap[field]) {
            const data = await this.get(endpointMap[field]);
            return { [field]: data };
        }

        // Unknown field → return a useful live snapshot of the whole system
        const [db, sacred, svc] = await Promise.all([
            this.get('/database/tables').catch(() => null),
            this.get('/sacred/metrics').catch(() => null),
            this.get('/services').catch(() => null)
        ]);
        return { databaseTables: db, sacredMetrics: sacred, services: svc };
    }
    
    // ==================== METRICS ====================
    
    async getMetrics() {
        return this.get('/sacred/metrics');
    }
    
    async getTrinityMetrics() {
        return this.get('/sacred/metrics');
    }
    
    // ==================== HARDWARE & PLATFORM ====================

    async getHardware() {
        return this.get('/system/hardware');
    }

    async getWaveFunction() {
        return this.get('/v6/wave-function');
    }

    async getSacredRoute(text) {
        return this.get('/sacred/route?text=' + encodeURIComponent(text || ''));
    }

    async getSacredEquation() {
        return this.get('/sacred/equation');
    }

    async getCitadelCompliance() {
        return this.get('/citadel/compliance');
    }

    async getCitadelSecurity() {
        return this.get('/citadel/security/status');
    }

    async getCitadelAudit() {
        return this.get('/citadel/audit/log');
    }

    async getReflexStatus() {
        return this.get('/reflex/status');
    }

    async getMonoReflexStatus() {
        return this.get('/mono/reflex/status');
    }

    async getAuditLog(limit = 50) {
        return this.get('/audit?limit=' + limit);
    }

    async getLibraryStats() {
        return this.get('/stats');
    }

    async getShardCount() {
        return this.get('/alexandria/shards/count');
    }

    async getBatchTelemetry(sizes = '1,10,100,1000,10000,100000') {
        return this.get('/alexandria/batch_telemetry?sizes=' + sizes);
    }

    async searchLibrary(q, biome) {
        const qs = new URLSearchParams();
        if (q) qs.set('q', q);
        if (biome) qs.set('biome', biome);
        return this.get('/documents/search?' + qs.toString());
    }

    async getRustCitadelMetrics() {
        // The Rust Citadel binds 127.0.0.1:8500 (Core 2). The Cortex proxies it
        // at /api/webos/v6/rust_citadel/metrics — use the proxy: a direct cross-origin
        // call from the browser is refused by the Citadel's binding.
        return this.get('/v6/rust_citadel/metrics', false).catch(() => ({ available: false }));
    }

    // ==================== LEON KAMELEON — THE VESSEL ====================

    async leonStatus() {
        // Leon's live poles (C/K/M), dualmind mode and consciousness state.
        return this.get('/leon/status', false);
    }

    async leonThink(prompt, depth = 3, useDspy = false) {
        // Ask Leon anything: DualMind synthesis + RLM depth/confidence.
        return this.post('/leon/think', { prompt, depth, use_dspy: useDspy }, false);
    }

    // ==================== SACRED ROUTER — SCREENED SURFACES ====================
    // These three are the ONLY ways in (ReflexWall is the spinal cord): each
    // crosses the screen and reports security_screening (verdict/score/
    // reflex_triggered/intent_overridden). Guarded doors — a session is required.

    async sacredRoute(text) {
        return this.get('/sacred/route?text=' + encodeURIComponent(text || ''));
    }

    async sacredScan(text) {
        return this.post('/sacred/scan', { text: text || '' });
    }

    async sacredScanCot(text) {
        return this.post('/sacred/scan/cot', { text: text || '' });
    }

    async getCertifiedInvariants() {
        // Every certified invariant evaluated from live measurement — never a
        // constant answer; unmeasurable invariants report measured: None.
        return this.get('/v6/certified_invariants', false);
    }

    async getPerformanceDashboard() {
        // Real cache performance (entropy/spiral hit-rate + size) + sacred metrics.
        return this.get('/performance/dashboard').catch(() => ({ system: {}, sacred_router: {} }));
    }

    async getOptimizations() {
        // Optimization / law-3 health from the sacred-router health endpoint.
        return this.get('/health/optimizations').catch(() => ({ overall: 'unknown' }));
    }

    async getKameleonFormats() {
        // List of Kameleon interpretation formats (formats list only).
        return this.get('/kameleon/formats').catch(() => ({ formats: [] }));
    }

    async useKameleonFormat(name) {
        // Apply a Kameleon format name (list of format names; returns template output).
        return this.post('/kameleon/format', { format: name }).catch(() => ({ ok: false }));
    }

    // ==================== FILE SYSTEM (IDE) ====================

    async listFiles(path = '/') {
        const resp = await this.get('/test/files').catch(() => ({ files: [] }));
        return resp.files || [];
    }

    async readFile(path) {
        const name = (path || '').split('/').pop();
        if (path && path.indexOf('/database/') === 0) {
            const tables = await this.get('/database/tables').catch(() => ({ tables: [] }));
            const table = name || (tables.tables && tables.tables[0]) || name;
            return [
                `# Database table: ${table}`,
                `Tables in core database:`,
                (tables.tables || []).map(t => `  - ${t}`).join('\n') || '  (none)'
            ].join('\n');
        }
        // Test files — real paths exposed by the v6.1 API
        const files = await this.get('/test/files').catch(() => ({ files: [] }));
        const match = (files.files || []).filter(f => f.split('/').pop() === name);
        const header = match.length
            ? `# ${name}\nReal path: ${match[0]}\n\nSelect a file in the tree to edit. Content is served by the v6.1 API (tests area).\n`
            : `# ${name}\nFile not found in live tree. Run /api/webos/test/files to list real test files.\n`;
        return header;
    }

    async writeFile(path, content) {
        // Real write surface is /api/webos/ingest — store the file content as an Alexandria document
        return this.post('/ingest', { title: (path || 'file').split('/').pop(), content: content || '', path, source: 'ide' });
    }

    async deleteFile(path) {
        return { ok: false, error: 'Filesystem writes are read-only under iAc v6.1' };
    }
    
    // ==================== CHATBOX ====================

    async sendMessage(message, sessionId = null) {
        return this.post('/nlp/chat', { message, sessionId });
    }
    
    async getConversations() {
        // v6.1 has no conversation-history endpoint; return the stored documents list
        return this.get('/documents/list');
    }
    
    async getChatHistory(sessionId) {
        // v6.1 has no per-session chat history endpoint; return stored documents
        return this.get('/documents/list');
    }
    
    // ==================== OBSIDIAN VAULT ====================
    
    async listVaultNotes() {
        return this.get('/documents/list');
    }
    
    async getVaultNote(path) {
        const docId = (path || '').replace(/^\//, '');
        const doc = await this.get('/documents/' + docId);
        return (doc && (doc.content_clean || doc.title || '')) || '';
    }
    
    async saveVaultNote(path, content) {
        return this.post('/ingest', { path, content });
    }
    
    async searchVault(query) {
        return this.get('/documents/search?q=' + encodeURIComponent(query));
    }
}

// Create global instance
const citadelOSAPI = new CitadelOSAPI();
window.citadelOSAPI = citadelOSAPI;
// The self-diagnosis in index.html probes `CitadelLogin`; the API object is the
// login door (its `login()` mints the session), so it is exposed under that name
// too rather than leaving the probe on `undefined`.
window.CitadelLogin = window.CitadelLogin || citadelOSAPI;
