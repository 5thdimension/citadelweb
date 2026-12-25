// The Cortex gate is Pole C on :8000 — WebOS user entrypoint is on :9000.
// API calls must target the Cortex origin (cross-origin by design; gate uses Bearer auth + CORS).
// GATE_ORIGIN is already declared by citadelos-api.js (loaded first).
window.IAC_API_ORIGIN = window.IAC_API_ORIGIN || (typeof GATE_ORIGIN !== 'undefined' ? GATE_ORIGIN : 'http://127.0.0.1:9000');

/**
 * CitadelOS Chatbox
 * Conversational AI interface with intent analysis
 */

function sage(v) {
    return typeof v === 'number' ? v.toFixed(3) : v;
}

class Chatbox {
    constructor() {
        this.sessionId = this.generateSessionId();
        this.messages = [];
        this.conversations = new Map();
        this.isProcessing = false;
        
        this.init();
    }
    
    init() {
        this.loadConfig();
        this.setupEventListeners();
        this.loadConversations();
    }

    async loadConfig() {
        // Same knobs the Telegram bot reads from .env: model, LLM on/off,
        // deep profile, temperature, max tokens. The web app cannot read
        // .env, so it reads the app's own config.json (same keys).
        try {
            const res = await fetch('config.json', { cache: 'no-store' });
            if (res.ok) this.config = await res.json();
        } catch (e) {
            this.config = {};
        }
    }
    
    generateSessionId() {
        return 'chat-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    }
    
    setupEventListeners() {
        const input = document.getElementById('message-input');
        
        input?.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.key === 'Enter') {
                this.sendMessage();
            }
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.sendMessage();
            }
        });
        
        // Auto-resize textarea
        input?.addEventListener('input', function() {
            this.style.height = 'auto';
            this.style.height = Math.min(this.scrollHeight, 120) + 'px';
        });
    }
    
    async sendMessage() {
        const input = document.getElementById('message-input');
        let message = input?.value.trim();
        
        if (!message || this.isProcessing) return;
        
        // Clear input
        input.value = '';
        input.style.height = 'auto';
        
        // Add user message
        this.addMessage('user', message);
        
        // Show thinking indicator
        this.showThinking();
        
        this.isProcessing = true;

        try {
            // Reflect the Telegram bot: /commands route through the SAME
            // real iAc endpoints the iac_telegram_bot.py dispatcher uses.
            if (message.startsWith('/')) {
                await this.runBotCommand(message);
                return;
            }
            // Send to API — the same LLM knobs as the Telegram bot (.env:
            // IAC_LLM_MODEL / IAC_LLM_API_KEY / IAC_TRINITY_BRIDGE_LLM).
            const cfg = this.config || {};
            const raw = await citadelOSAPI.post('/nlp/chat', {
                message,
                sessionId: this.sessionId,
                use_llm: cfg.use_llm !== false,
                deep: !!cfg.deep,
                llm_profile: cfg.llm_profile || 'auto',
                temperature: cfg.temperature,
                max_tokens: cfg.max_tokens
            }, true);
            const response = raw && raw.data ? raw.data : (raw || {});
            
            // Hide thinking
            this.hideThinking();
            
            // Build the assistant reply from real cognition envelope data
            const intent = response.intent || 'UNDETERMINED';
            const biome = response.biome || 'general';
            const confidence = typeof response.confidence === 'number' ? Math.round(response.confidence * 100) : '—';
            const verdict = response.verdict || '—';
            const pipeline = response.pipeline || 'TRINITY_CKM';
            const sacred = response.sacred_metrics || {};
            const phi = sacred.phi != null ? sage(sacred.phi) : '—';
            const psi = sacred.Psi != null ? sage(sacred.Psi) : '—';
            const gIac = sacred.G_iAc != null ? sage(sacred.G_iAc) : '—';
            const reactorText = ['Cortex', 'Sacred-Router', 'DSK', 'Citadel'].slice(0, 2).join(' → ');
            // Every message crossed ReflexWall — the spine reports its verdict.
            const screen = response.security_screening || {};
            const screenLine = screen.verdict
                ? `\nReflexWall: **${screen.verdict}**${screen.score != null ? ' ' + Number(screen.score).toFixed(2) : ''}${screen.reflex_triggered ? ' · reflex triggered' : ''} · routed via Pole C`
                : '';
            const reply =
`**[${pipeline}] — intent: ${intent}** (biome: ${biome}, confidence ${confidence}%)
Cognition envelope: ${reactorText}
DSK verdict: **${verdict}** · Psi ${psi} · φ ${phi} · G_iAc ${gIac}${screenLine}
Physical layer: ${response.physical_address || 'monitor'}
_Ask Leon anything: \`/leon <topic>\` — the vessel runs DualMind + RLM._`;
            this.addMessage('assistant', reply);
            
            // Show intent analysis from real data
            this.showIntent({
                intent,
                confidence: response.confidence || 0,
                biome,
                sentiment: 'neutral'
            });
            
        } catch (e) {
            this.hideThinking();
            this.addMessage('assistant', `Sorry, I encountered an error: ${e.message}`);
        } finally {
            this.isProcessing = false;
        }
    }
    
    sendPrompt(prompt) {
        const input = document.getElementById('message-input');
        if (input) {
            input.value = prompt;
            this.sendMessage();
        }
    }

    // ─── Telegram bot reflection ─────────────────────────────────────
    // Command → iAc endpoint map mirroring iac_telegram_bot.py (v6.0).
    // The chatbox presents the SAME control surface as the live bot,
    // routed through the same real :8000 REST endpoints.
    commands = {
        // Knowledge — the BU is the live vocabulary engine
        knowledge:   { cat: 'Knowledge', usage: '/knowledge <word>',        get_text: '/api/webos/knowledge/bu', textParam: 'word' },
        periodic:    { cat: 'Knowledge', usage: '/periodic',                 get: '/api/webos/knowledge/periodic' },
        bosonic:     { cat: 'Knowledge', usage: '/bosonic',                  get: '/api/webos/knowledge/bosonic' },
        ingest:      { cat: 'Knowledge', usage: '/ingest <biome> <text>',    post: '/api/webos/ingest', textNeeded: true, bodyKind: 'ingest' },
        // System
        start:      { cat: 'System', usage: '/start',                     get: '/health' },
        help:       { cat: 'System', usage: '/help',                      local: 'help' },
        health:     { cat: 'System', usage: '/health',                    get: '/health' },
        status:     { cat: 'System', usage: '/status',                    get: '/api/webos/cortex/stats' },
        hardware:   { cat: 'System', usage: '/hardware',                  get: '/api/webos/hardware/profile' },
        cortex:     { cat: 'System', usage: '/cortex',                    get: '/api/webos/cortex/stats' },
        // Cognition — all through the screened Pole C surfaces
        chat:       { cat: 'Cognition', usage: '/chat <text>',            post: '/api/webos/nlp/chat', textNeeded: true },
        sacred:     { cat: 'Cognition', usage: '/sacred <text>',          post: '/api/webos/sacred/scan', textNeeded: true },
        route:      { cat: 'Cognition', usage: '/route <text>',           get_text: '/api/webos/sacred/route', textParam: 'text' },
        sacred_cot: { cat: 'Cognition', usage: '/sacred_cot <text>',      post: '/api/webos/sacred/scan/cot', textNeeded: true },
        cot_metrics:{ cat: 'Cognition', usage: '/cot_metrics',            get: '/api/webos/cot/metrics' },
        metrics:    { cat: 'Cognition', usage: '/metrics',                get: '/api/webos/sacred/metrics' },
        invariants: { cat: 'Cognition', usage: '/invariants',             get: '/api/webos/v6/certified_invariants' },
        equation:   { cat: 'Cognition', usage: '/equation',               get: '/api/webos/v6/lagrangian/process' },
        tensor:     { cat: 'Cognition', usage: '/tensor <text>',          get_text: '/api/webos/nlp/tensor', textParam: 'text' },
        nlp:        { cat: 'Cognition', usage: '/nlp <text>',             get_text: '/api/webos/nlp/analyze', textParam: 'text' },
        intent:     { cat: 'Cognition', usage: '/intent <text>',          get_text: '/api/webos/nlp/intent', textParam: 'text' },
        sentiment:  { cat: 'Cognition', usage: '/sentiment <text>',       get_text: '/api/webos/nlp/sentiment', textParam: 'text' },
        reflex:     { cat: 'Cognition', usage: '/reflex',                 get: '/api/webos/reflex/status' },
        genesis:    { cat: 'Cognition', usage: '/genesis',                local: 'genesis' },
        lagrangian: { cat: 'Cognition', usage: '/lagrangian <text>',      get_text: '/api/webos/v6/lagrangian/process', textParam: 'text' },
        // Leon Kameleon — the vessel: ask Leon anything
        leon:       { cat: 'Cognition', usage: '/leon <topic>',           post: '/api/webos/leon/think', textNeeded: true, leon: true },
        leon_status:{ cat: 'Cognition', usage: '/leon_status',            get: '/api/webos/leon/status' },
        // Kernel — DSK
        dsk:        { cat: 'Kernel', usage: '/dsk',                       get: '/api/webos/dsk/status' },
        trinity:    { cat: 'Kernel', usage: '/trinity <text>',            get_text: '/api/webos/sacred/route', textParam: 'text' },
        dsk_stats:  { cat: 'Kernel', usage: '/dsk_stats',                 get: '/api/webos/v1/dsk/stats' },
        dsk_events: { cat: 'Kernel', usage: '/dsk_events',                get: '/api/webos/v1/dsk/events' },
        dsk_audit:  { cat: 'Kernel', usage: '/dsk_audit',                 get: '/api/webos/v1/dsk/audit' },
        bifrost:    { cat: 'Kernel', usage: '/bifrost',                   get: '/api/webos/bifrost/status' },
        // Memory — L-OMEGA / Alexandria
        alexandria: { cat: 'Memory', usage: '/alexandria',                get: '/api/webos/alexandria/stats' },
        search:     { cat: 'Memory', usage: '/search <q>',                get_text: '/api/webos/documents/search', textParam: 'q' },
        list:       { cat: 'Memory', usage: '/list <biome>',              get_text: '/api/webos/documents/list' },
        count:      { cat: 'Memory', usage: '/count',                     get: '/api/webos/alexandria/shards/count' },
        stats:      { cat: 'Memory', usage: '/stats',                     get: '/api/webos/alexandria/stats' },
        telemetry:  { cat: 'Memory', usage: '/telemetry',                 get: '/api/webos/alexandria/batch_telemetry' },
        fts5:       { cat: 'Memory', usage: '/fts5 <q>',                  get_text: '/api/webos/documents/search', textParam: 'q' },
        vector:     { cat: 'Memory', usage: '/vector <text>',             get_text: '/api/webos/documents/search', textParam: 'q' },
        shards:     { cat: 'Memory', usage: '/shards',                    get: '/api/webos/documents/list?limit=100' },
        tables:     { cat: 'Memory', usage: '/tables',                    get: '/api/webos/alexandria/tables' },
        database:   { cat: 'Memory', usage: '/database',                  get: '/api/webos/alexandria/database' },
        // Security — Citadel (the forteresse)
        compliance: { cat: 'Security', usage: '/compliance',              get: '/api/webos/citadel/compliance' },
        ckm_status: { cat: 'Security', usage: '/ckm_status',              get: '/api/webos/citadel/security/status' },
        ckm_validate:{ cat: 'Security', usage: '/ckm_validate <text>',  post: '/api/webos/citadel/validate', textNeeded: true, bodyKey: 'data' },
        security_audit:{ cat: 'Security', usage: '/security_audit',      get: '/api/webos/citadel/audit/log' },
        anonymize:  { cat: 'Security', usage: '/anonymize <text>',        post: '/api/webos/security/anonymize', textNeeded: true },
        audit:      { cat: 'Security', usage: '/audit',                   get: '/api/webos/citadel/audit/log' },
        rbac:       { cat: 'Security', usage: '/rbac',                    get: '/api/webos/citadel/rbac/users' },
        // Management — the gate is an OS operation
        auth_login: { cat: 'Management', usage: '/auth_login <u:p>',      post: '/api/webos/auth/login', textNeeded: true },
        auth_logout:{ cat: 'Management', usage: '/auth_logout',           post: '/api/webos/auth/logout' },
        whoami:     { cat: 'Management', usage: '/whoami',                get: '/api/webos/auth/session' },
        config:     { cat: 'Management', usage: '/config',                get: '/api/webos/config/status' },
        connections:{ cat: 'Management', usage: '/connections',           get: '/api/webos/cache/stats' },
        env:        { cat: 'Management', usage: '/env',                   get: '/api/webos/config/status' },
        monolith:   { cat: 'Management', usage: '/monolith',              get: '/api/webos/mono/reflex/status' },
        mono_list:  { cat: 'Management', usage: '/mono_list',             get: '/api/webos/documents/list' },
        mono_stats: { cat: 'Management', usage: '/mono_stats',            get: '/api/webos/stats' },
        mono_audit: { cat: 'Management', usage: '/mono_audit',            get: '/api/webos/audit' },
        mono_search:{ cat: 'Management', usage: '/mono_search <q>',       get_text: '/api/webos/documents/search', textParam: 'q' },
        // Advanced
        wave:       { cat: 'Advanced', usage: '/wave',                    get: '/api/webos/v6/wave-function' },
        rust:       { cat: 'Advanced', usage: '/rust',                    get: '/api/webos/v6/rust_citadel/metrics' },
        tts:        { cat: 'Advanced', usage: '/tts <text>',              post: '/api/webos/tts/synthesize', textNeeded: true },
    };

    async runBotCommand(raw) {
        const [token, ...rest] = raw.replace(/^\//, '').split(/\s+/);
        const name = (token || '').replace(/@\w+$/, '').toLowerCase();
        const payload = rest.join(' ');
        const cmd = this.commands[name];
        this.hideThinking();

        if (!cmd) {
            this.addMessage('assistant',
                `⚠️ Unknown command \`/${name}\`.\n` +
                `Type \`/help\` to see the CitadelOS control interface (same commands as the Telegram bot).`);
            return;
        }
        if (cmd.local === 'help') { this.showBotHelp(); return; }
        if (cmd.local === 'genesis') {
            this.addMessage('assistant',
                '**`/genesis` — Genesis_OS**\n\n' +
                'Status: V6.0 Ready\n' +
                'Core: Mineral Memory (L-OMEGA)\n' +
                'Mode: Sacred Geometry Router');
            return;
        }

        try {
            let data;
            if (cmd.get) {
                data = await this.botFetch(cmd.get);
            } else if (cmd.post) {
                // The Leon vessel takes {prompt}; the gate login takes
                // {username, password}; a bodyKey door takes {<bodyKey>: …};
                // every other POST door takes {text}.
                let body;
                if (cmd.leon) {
                    body = { prompt: payload, depth: 3, use_dspy: false };
                } else if (cmd.bodyKind === 'ingest') {
                    const parts = payload.split(/\s+/);
                    const biome = parts.shift() || 'general';
                    body = { biome: biome, title: 'chatbox:' + biome, content: parts.join(' ') };
                } else if (cmd.post === '/api/webos/auth/login') {
                    const [u, ...p] = String(payload).split(':');
                    body = { username: (u || '').trim(), password: p.join(':').trim() };
                } else if (cmd.bodyKey) {
                    body = { [cmd.bodyKey]: payload, source: 'web_ui' };
                } else {
                    body = { message: payload, text: payload, source: 'web_ui' };
                }
                data = await this.botFetch(cmd.post, 'POST', body);
            } else if (cmd.get_text) {
                const tp = cmd.textParam || 'q';
                data = await this.botFetch(`${cmd.get_text}?${tp}=${encodeURIComponent(payload)}`);
            }
            this.addMessage('assistant', this.renderCommandResult(name, data, cmd));
        } catch (e) {
            this.addMessage('assistant', `❌ \`/${name}\` error: ${e.message || e}`);
        }
    }

    // Raw fetch against the SAME gate endpoints the iac_telegram_bot.py
    // dispatcher uses (full paths, no /api auto-prepend). The origin is the
    // WebOS shell (:9000), which proxies /api/webos/* to the gate (:8000) — so the
    // browser never needs the loopback gate port.
    // The gate authenticates every session: the Bearer token travels with
    // every request, and a 401 re-arms the gate on the parent shell.
    async botFetch(path, method = 'GET', body = null) {
        const base = GATE_ORIGIN || 'http://127.0.0.1:9000';
        const url = `${base}${path}`;
        const opt = { method, headers: { 'Content-Type': 'application/json' } };
        if (citadelOSAPI && citadelOSAPI.authHeader && citadelOSAPI.authHeader.Authorization) {
            opt.headers.Authorization = citadelOSAPI.authHeader.Authorization;
        }
        if (body) opt.body = JSON.stringify(body);
        const r = await fetch(url, opt);
        if (r.status === 401) {
            if (window.parent && window.parent !== window && typeof window.parent.showAuthGate === 'function') {
                window.parent.showAuthGate();
            } else {
                window.location.replace('/#/login');
            }
            throw new Error('401 — the gate closed this session; sign in again');
        }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const ct = r.headers.get('content-type') || '';
        return ct.includes('json') ? r.json() : r.text();
    }

    renderCommandResult(name, data, cmd) {
        const j = data && data.data ? data.data : data;
        const pretty = typeof j === 'string' ? j : JSON.stringify(j || data, null, 2);
        return `**\`/${name}\` — ${cmd.cat}** ➜ \`${cmd.get || cmd.post || cmd.get_text}\`\n\n\`\`\`json\n${(pretty || '{}').slice(0, 3000)}\n\`\`\``;
    }

    showBotHelp() {
        const groups = {};
        Object.values(this.commands).forEach(c => { (groups[c.cat] = groups[c.cat] || []).push(c.usage); });
        let help = '**CitadelOS — iAc Technologie Dedicated OS** (control interface, mirrors the Telegram bot)\n';
        Object.entries(groups).forEach(([cat, cmds]) => {
            help += `\n**${cat}**\n\`\`\`\n${cmds.join('\n')}\n\`\`\``;
        });
        help += '\n_Type any command above, e.g. `/health`, `/status`, `/dsk`, `/chat hello`._';
        this.addMessage('assistant', help);
    }

    togglePalette() {
        document.getElementById('palette-body')?.classList.toggle('hidden');
    }

    insertCommand(cmd) {
        const input = document.getElementById('message-input');
        if (input) {
            input.value = cmd;
            input.focus();
            input.style.height = 'auto';
            input.style.height = Math.min(input.scrollHeight, 120) + 'px';
        }
    }
    
    addMessage(role, content) {
        const container = document.getElementById('messages-container');
        if (!container) return;
        
        // Hide welcome message if present
        const welcome = container.querySelector('.welcome-message');
        if (welcome) {
            welcome.style.display = 'none';
        }
        
        const messageEl = document.createElement('div');
        messageEl.className = `message ${role}`;
        
        const avatar = role === 'user' ? '<i class="fas fa-user"></i>' : '<i class="fas fa-robot"></i>';
        const avatarBg = role === 'user' ? 'user' : 'assistant';
        
        // Process markdown for assistant messages
        let displayContent = content;
        if (role === 'assistant' && typeof marked !== 'undefined') {
            displayContent = marked.parse(content);
        }
        
        messageEl.innerHTML = `
            <div class="message-avatar ${avatarBg}">${avatar}</div>
            <div class="message-content">
                <div class="message-text">${displayContent}</div>
                <div class="message-meta">
                    <span>${new Date().toLocaleTimeString()}</span>
                    ${role === 'assistant' ? '<span>HSL Verified</span>' : ''}
                </div>
            </div>
        `;
        
        container.appendChild(messageEl);
        container.scrollTop = container.scrollHeight;
        
        // Save to history
        this.messages.push({ role, content, timestamp: Date.now() });
    }
    
    showThinking() {
        const container = document.getElementById('messages-container');
        if (!container) return;
        
        const thinkingEl = document.createElement('div');
        thinkingEl.className = 'message assistant thinking-indicator';
        thinkingEl.id = 'thinking-indicator';
        thinkingEl.innerHTML = `
            <div class="message-avatar assistant"><i class="fas fa-robot"></i></div>
            <div class="message-content">
                <div class="thinking">
                    <span>Thinking</span>
                    <div class="thinking-dots">
                        <span></span>
                        <span></span>
                        <span></span>
                    </div>
                </div>
            </div>
        `;
        
        container.appendChild(thinkingEl);
        container.scrollTop = container.scrollHeight;
    }
    
    hideThinking() {
        const indicator = document.getElementById('thinking-indicator');
        if (indicator) {
            indicator.remove();
        }
    }
    
    showIntent(intent) {
        const container = document.getElementById('current-intent');
        if (!container) return;
        
        const sentimentClass = intent.sentiment === 'positive' ? 'sentiment-positive' : 
                              intent.sentiment === 'negative' ? 'sentiment-negative' : 'sentiment-neutral';
        const sentimentIcon = intent.sentiment === 'positive' ? 'fa-smile' : 
                             intent.sentiment === 'negative' ? 'fa-frown' : 'fa-meh';
        
        container.innerHTML = `
            <div class="intent-result">
                <div class="intent-type">
                    <span class="intent-type-label">Intent:</span>
                    <span class="intent-type-value">${intent.intent}</span>
                </div>
                <div class="intent-confidence">
                    <span class="intent-type-label">Confidence:</span>
                    <div class="confidence-bar">
                        <div class="confidence-fill" style="width: ${(intent.confidence * 100).toFixed(0)}%"></div>
                    </div>
                    <span class="confidence-value">${(intent.confidence * 100).toFixed(0)}%</span>
                </div>
                ${intent.entities && intent.entities.length > 0 ? `
                    <div class="intent-entities">
                        ${intent.entities.map(e => `<span class="entity-tag">${e}</span>`).join('')}
                    </div>
                ` : ''}
                <div class="intent-sentiment">
                    <i class="fas ${sentimentIcon} ${sentimentClass} sentiment-icon"></i>
                    <span>${intent.sentiment || 'neutral'}</span>
                </div>
            </div>
        `;
        
        // Show panel
        this.showIntentPanel();
    }
    
    newConversation() {
        this.sessionId = this.generateSessionId();
        this.messages = [];
        
        const container = document.getElementById('messages-container');
        if (container) {
            container.innerHTML = `
                <div class="welcome-message">
                    <div class="welcome-icon">
                        <i class="fas fa-atom"></i>
                    </div>
                    <h2>New Conversation Started</h2>
                    <p>How can I help you today?</p>
                </div>
            `;
        }
        
        this.addConversation(this.sessionId, 'New Conversation');
    }
    
    addConversation(id, title) {
        this.conversations.set(id, {
            id,
            title,
            timestamp: Date.now()
        });
        
        this.renderConversations();
    }
    
    renderConversations() {
        const container = document.getElementById('conversations-list');
        if (!container) return;
        
        const sorted = Array.from(this.conversations.values())
            .sort((a, b) => b.timestamp - a.timestamp);
        
        container.innerHTML = sorted.map(conv => `
            <div class="conversation-item ${conv.id === this.sessionId ? 'active' : ''}" 
                 data-session="${conv.id}"
                 onclick="chatbox.loadConversation('${conv.id}')">
                <div class="conversation-avatar">
                    <i class="fas fa-comments"></i>
                </div>
                <div class="conversation-info">
                    <span class="conversation-title">${conv.title}</span>
                    <span class="conversation-preview">Click to load</span>
                </div>
                <span class="conversation-time">${new Date(conv.timestamp).toLocaleTimeString()}</span>
            </div>
        `).join('');
    }
    
    loadConversations() {
        // Load from localStorage
        const saved = localStorage.getItem('citadelos_conversations');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                this.conversations = new Map(Object.entries(parsed));
                this.renderConversations();
            } catch (e) {
                console.warn('Failed to load conversations:', e);
            }
        }
    }
    
    loadConversation(id) {
        this.sessionId = id;
        // In a real implementation, this would load the conversation history
        this.renderConversations();
    }
    
    clearHistory() {
        if (confirm('Clear all conversation history?')) {
            this.conversations.clear();
            this.messages = [];
            localStorage.removeItem('citadelos_conversations');
            this.renderConversations();
            
            const container = document.getElementById('messages-container');
            if (container) {
                container.innerHTML = `
                    <div class="welcome-message">
                        <div class="welcome-icon">
                            <i class="fas fa-atom"></i>
                        </div>
                        <h2>History Cleared</h2>
                        <p>Start a new conversation</p>
                    </div>
                `;
            }
        }
    }
    
    showIntentPanel() {
        document.querySelector('.chatbox-container')?.classList.add('with-panel');
        document.getElementById('intent-panel')?.classList.add('visible');
    }
    
    hideIntentPanel() {
        document.querySelector('.chatbox-container')?.classList.remove('with-panel');
        document.getElementById('intent-panel')?.classList.remove('visible');
    }
    
    toggleHSLInfo() {
        const modal = document.getElementById('hsl-modal');
        if (modal) {
            modal.classList.toggle('visible');
        }
    }
    
    hideHSLInfo() {
        document.getElementById('hsl-modal')?.classList.remove('visible');
    }
    
    attachFile() {
        const input = document.createElement('input');
        input.type = 'file';
        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file) {
                this.addMessage('user', `[Attached: ${file.name}]`);
            }
        };
        input.click();
    }
    
    exportChat() {
        if (this.messages.length === 0) {
            alert('No messages to export');
            return;
        }
        
        const data = {
            sessionId: this.sessionId,
            timestamp: new Date().toISOString(),
            messages: this.messages
        };
        
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `chat-${this.sessionId}-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
}

// Create global instance
const chatbox = new Chatbox();
