// The WebOS shell on :9000 is the only origin the browser talks to: it serves
// the desktop AND proxies /api/webos/* to the Cortex gate (:8000). Same origin for
// 127.0.0.1 (local) and 0.0.0.0 / external interfaces (cloud path).
// GATE_ORIGIN / SVC_ORIGIN are already declared by citadelos-api.js (loaded
// first in index.html). Re-declaring `const` here would throw
// "Identifier 'GATE_ORIGIN' has already been declared" and kill os.js, so
// this module reuses the globals instead of redefining them.
window.IAC_API_ORIGIN = window.IAC_API_ORIGIN || (typeof GATE_ORIGIN !== 'undefined' ? GATE_ORIGIN : 'http://127.0.0.1:9000');
window.IAC_SVC_ORIGIN = window.IAC_SVC_ORIGIN || (typeof SVC_ORIGIN !== 'undefined' ? SVC_ORIGIN : 'http://127.0.0.1:9000');

/**
 * CitadelOS - Desktop Environment JavaScript
 * Window Manager, Taskbar, Start Menu, Desktop Icons
 *
 * RUNTIME CONTRACT — WASM is the runtime, Node is not authorized.
 * This shell runs in the system browser, which is the WASM host. Node.js /
 * Node is not authorized anywhere in this tree (Doctrine Article 10B): the
 * JavaScript capabilities of the model — nlp.js, tf.js-GRU, SQLite — run
 * through the WASM wrappers on the Python side (`core/wasm/*`, reachable at
 * the :8000 gate), never through a Node runtime. This shell carries no Node
 * module semantics (no require/module.exports) and refuses to load under Node.
 */

// Hard runtime guard: the browser WASM host or nothing.
if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('CitadelOS requires the browser WASM host — Node.js is not authorized in this system');
}

// The runtime the shell reports as its own.
const CITADELOS_RUNTIME = {
    host: 'browser',
    wasm: true,            // JS capabilities arrive through the WASM wrappers at the gate
    node: false,           // never a Node runtime
    interpreter: 'WASM (browser) — no Node.js'
};
window.CITADELOS_RUNTIME = CITADELOS_RUNTIME;

// OS State
const OS = {
    windows: new Map(),
    windowCounter: 0,
    activeWindow: null,
    startMenuOpen: false,
    bootComplete: false,
    sessionReady: false,   // set by initGate — no app opens before it is true
    user: {
        name: 'Leon Operator',
        role: 'System Administrator'
    },
    // Unified API endpoints — every one of them is a GATE route. The desktop
    // is served from the same origin it calls (:9000), and the shell proxies
    // /api/webos/* to the screened gate (:8000). The browser never needs :8000.
    services: {
        api: GATE_ORIGIN,           // the shell origin (proxies to the gate)
        cortex: `${GATE_ORIGIN}/api/webos/cortex/stats`,
        kernel: `${GATE_ORIGIN}/api/webos/v1/dsk/stats`,
        memoire: `${GATE_ORIGIN}/api/webos/alexandria/stats`,
        orchestrator: `${GATE_ORIGIN}/api/webos/sacred/metrics`,
        graphql: `${GATE_ORIGIN}/api/webos/services`,
        trailbase: `${GATE_ORIGIN}/api/webos/services`,
        metrics: `${GATE_ORIGIN}/api/webos/sacred/metrics`
    },
    // Direct service reads — the RESERVED namespace the shell proxies straight
    // to the internal services (DSK :8003, Rust Citadel :8500, LLM :1339).
    // The gate routes above are never shadowed by these.
    direct: {
        dsk: `${SVC_ORIGIN}/api/webos/svc/dsk`,
        dsk7: `${SVC_ORIGIN}/api/webos/svc/dsk7`,
        citadel: `${SVC_ORIGIN}/api/webos/svc/citadel`,
        llm: `${SVC_ORIGIN}/api/webos/svc/llm`
    }
};

// Application Registry
const Apps = {
    cockpit: {
        name: 'CitadelOS Cockpit',
        icon: 'fa-rocket',
        color: '#D4AF37',
        width: 1200,
        height: 800,
        src: '/webui/os/apps/cockpit/index.html'
    },
    chatbox: {
        name: 'Leon Chat',
        icon: 'fa-comments',
        color: '#00D4AA',
        width: 1100,
        height: 750,
        src: '/webui/os/apps/chatbox/index.html'
    },
    hud: {
        name: 'Personal HUD',
        icon: 'fa-user-astronaut',
        color: '#00D4AA',
        width: 900,
        height: 700,
        src: '/webui/os/apps/hud/index.html'
    },
    leoncity: {
        name: 'LeonCity',
        icon: 'fa-city',
        color: '#8B5CF6',
        width: 1400,
        height: 900,
        src: '/webui/os/apps/leoncity/index.html'
    },
    // Trinity Core, Metrics and Citadel are Cockpit FEATURES (views), not
    // separate apps — launchApp('cockpit') carries them.
    dbexplorer: {
        name: 'Database Explorer',
        icon: 'fa-database',
        color: '#3B82F6',
        width: 1300,
        height: 800,
        src: '/webui/os/apps/dbexplorer/index.html'
    },
    graphql: {
        name: 'GraphQL Playground',
        icon: 'fa-project-diagram',
        color: '#E535AB',
        width: 1100,
        height: 750,
        src: '/webui/os/apps/graphql/index.html'
    },
    obsidian: {
        name: 'Obsidian Vault',
        icon: 'fa-gem',
        color: '#8B5CF6',
        width: 1200,
        height: 800,
        src: '/webui/os/apps/obsidian/index.html'
    },
    ide: {
        name: 'Web IDE',
        icon: 'fa-code',
        color: '#00D4AA',
        width: 1400,
        height: 900,
        src: '/webui/os/apps/ide/index.html'
    },
    apibridge: {
        name: 'API Bridge',
        icon: 'fa-network-wired',
        color: '#00D4AA',
        width: 1280,
        height: 820,
        src: '/webui/os/apps/apibridge/index.html'
    }
};

// Initialize OS
document.addEventListener('DOMContentLoaded', () => {
    initBoot();
    initDesktop();
    initTaskbar();
    initCanvas();
    initDelegatedActions();
    updateTime();
    setInterval(updateTime, 1000);
    // Fetch initial service status
    fetchServiceStatus();
    setInterval(fetchServiceStatus, 5000);
});

// Declarative activation — the desktop markup carries intent, not handlers.
// [data-launch="<app>"] opens an application; [data-action="<fn>"] runs a
// shell command. The markup stays free of inline onclick attributes, so the
// document is one declarative surface and the behaviour lives in one place.
function initDelegatedActions() {
    document.addEventListener('click', (e) => {
        const target = e.target;
        if (!target || !target.closest) return;
        const launch = target.closest('[data-launch]');
        if (launch) {
            e.preventDefault();
            const app = launch.dataset.launch;
            if (app) launchApp(app);
            if (launch.dataset.closeStart === 'true' && OS.startMenuOpen) {
                toggleStartMenu();
            }
            return;
        }
        const action = target.closest('[data-action]');
        if (action) {
            e.preventDefault();
            const fn = action.dataset.action;
            if (fn && typeof window[fn] === 'function') window[fn]();
        }
    });

    // Keyboard parity: a focused icon opens with Enter or Space.
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const icon = e.target.closest && e.target.closest('.desktop-icon');
        if (icon && icon.dataset.app) {
            e.preventDefault();
            launchApp(icon.dataset.app);
        }
    });
}

// Boot Sequence
function initBoot() {
    const bootScreen = document.getElementById('boot-screen');
    const bootStatus = document.getElementById('boot-status');
    // CitadelOS boots the Intelligence model, not a kernel of apps: the pole
    // topology comes up first, then the gate — Pole C is the only way in.
    const statuses = [
        'Mounting TRINITY_CKM intelligence model...',
        'Binding Bifrost transport (44B/64B/68B)...',
        'Arming the Citadel forteresse — auth is an OS operation...',
        'Loading Sacred Geometry Semantic Router — the algorithm...',
        'Attaching Pole K (Kernel) and Pole M (Memory)...',
        'Opening the Pole C gate...',
        'CitadelOS ready — every operation routes through the model · WASM runtime, no Node'
    ];

    let i = 0;
    const interval = setInterval(() => {
        if (i < statuses.length) {
            bootStatus.textContent = statuses[i];
            i++;
        }
    }, 400);

    setTimeout(() => {
        clearInterval(interval);
        bootScreen.classList.add('hidden');
        OS.bootComplete = true;
        showNotification('CitadelOS ready', 'Every operation — authentication included — routes through Pole C and the Sacred Router', 'info');
        // Initialize service connections
        initializeServiceConnections();
        setInterval(initializeServiceConnections, 5000);
        // The gate: no session, no desktop.
        initGate();
    }, 3000);
}

// ==================== GATE-AWARE FETCH ====================
// The OS consumes the Cortex's JSON responses through the gate: the session
// token travels with every request, and a 401 re-arms the gate. Doors such as
// /api/webos/services are admin-guarded — without the token they answer 401 and the
// shell would silently show dark status lights.
async function osFetch(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (typeof citadelOSAPI !== 'undefined' && citadelOSAPI.authHeader && citadelOSAPI.authHeader.Authorization) {
        headers.Authorization = citadelOSAPI.authHeader.Authorization;
    }
    const r = await fetch(`${OS.services.api}${path}`, { mode: 'cors', ...options, headers });
    if (r.status === 401) {
        // A background poll must never re-open the gate over a session that is
        // already settled — only an explicit, session-less call arms the gate.
        if (!OS.sessionReady) showAuthGate();
        throw new Error(`401 ${path} — the gate closed this session`);
    }
    return r;
}

// Fetch Service Status
async function fetchServiceStatus() {
    // Trinity (Pole C) — real cortex stats
    try {
        const c = await (await osFetch('/api/webos/cortex/stats')).json();
        const trin = document.getElementById('trinity-status');
        if (trin) trin.classList.toggle('active', Boolean(c.bifrost));
    } catch (e) { /* gate closed or offline */ }

    // Citadel security — real services list (admin-guarded: needs the session)
    try {
        const s = await (await osFetch('/api/webos/services')).json();
        const cit = (s.services || []).find(x => x.name === 'rust_citadel' || x.name === 'citadel');
        const up = cit ? cit.status === 'running' : false;
        const sec = document.getElementById('security-status');
        if (sec) sec.classList.toggle('active', up);

        // Telegram bot — real services list
        const tg = (s.services || []).find(x => x.name === 'telegram');
        const tgUp = tg ? tg.status === 'running' : false;
        const tgEl = document.getElementById('telegram-status');
        if (tgEl) tgEl.classList.toggle('active', tgUp);
    } catch (e) { /* gate closed or offline */ }
}

// Initialize Service Connections — same live stats the dashboard shows
async function initializeServiceConnections() {
    try {
        const sys = await (await osFetch('/api/webos/system/stats')).json();
        if (sys) {
            const cpu = document.getElementById('tray-cpu');
            const ram = document.getElementById('tray-ram');
            if (cpu) cpu.querySelector('.tray-stat-value').textContent = Math.round(sys.cpu_percent);
            if (ram) ram.querySelector('.tray-stat-value').textContent = Math.round(sys.ram_percent);
            cpu.classList.toggle('warning', sys.cpu_percent > 80);
            ram.classList.toggle('warning', sys.ram_percent > 80);
        }
    } catch (e) {
        console.warn('[OS] Could not fetch system stats:', e.message);
    }

    try {
        const metrics = await (await osFetch('/api/webos/sacred/metrics')).json();
        console.log('[OS] Service metrics:', metrics);
        updateServiceMetrics(metrics);
    } catch (e) {
        console.warn('[OS] Could not fetch initial metrics:', e.message);
    }
}

// Update Service Metrics Display
function updateServiceMetrics(metrics) {
    const trinityHealth = document.querySelector('.trinity-health-value');
    if (trinityHealth) {
        const eq = (metrics && (metrics.equilibrium || metrics.balance)) || '0.618';
        trinityHealth.textContent = typeof eq === 'number' ? (eq * 100).toFixed(1) + '%' : String(eq);
    }
}

// ==================== THE GATE ====================
// CitadelOS is a forteresse: authentication is an OS operation like any other,
// and no operation — including opening an app — enters the system except
// through Pole C. The gate is therefore the first thing the shell arms.

async function initGate() {
    // A dead session (server restart, revoke) must re-arm the gate.
    citadelOSAPI.onAuthLost = (reason) => {
        console.warn('[CitadelOS] Gate session lost:', reason);
        showAuthGate();
        showNotification('Session expired', 'The gate closed — sign in again', 'warning');
    };

    const ok = await citadelOSAuth.checkSession();
    if (ok && citadelOSAuth.user) {
        hideAuthGate();
        OS.sessionReady = true;
        launchFromHash();
        OS.user = {
            name: citadelOSAuth.user.username || 'operator',
            role: citadelOSAuth.user.role || 'ROOT_IAC'
        };
        showSessionChip();
        showNotification('Gate session active', `${OS.user.name} · ${OS.user.role}`, 'info');
    } else {
        OS.sessionReady = false;
        showAuthGate();
    }
}

// Deep links: index.html#<app> opens that app once the gate session exists.
// Manifest shortcuts and OS mini-app launchers use this; launchApp itself
// re-arms the gate when the session is not ready, and maps Cockpit-feature
// ids (trinity, metrics…) onto cockpit.
function launchFromHash() {
    const appId = (window.location.hash || '').replace(/^#/, '');
    if (!appId) return;
    launchApp(appId);
}
window.addEventListener('hashchange', launchFromHash);

// The OS session, visible at all times: principal, role, the session id and
// the Citadel grant that admits this identity to TRINITY_CKM.
function showSessionChip() {
    const el = document.getElementById('tray-session-label');
    if (!el) return;
    const u = citadelOSAuth.user || {};
    const sid = (citadelOSAPI.auth && citadelOSAPI.auth.token) ? citadelOSAPI.auth.token.slice(0, 8) : '—';
    el.textContent = `${u.username || 'operator'} · ${u.role || '—'} · ${sid}`;
    const chip = document.getElementById('tray-session');
    if (chip) {
        chip.classList.add('active');
        const grant = (u.citadel_grant || citadelOSAuth.lastGrant);
        const rbac = (grant && grant.rbac) || {};
        const quadrants = (rbac.quadrants || []).join(' ');
        chip.title = grant
            ? `Gate session ${sid} — ${u.username} (${u.role})\nRBAC: authority ${rbac.authority || '—'}${quadrants ? ' · quadrants ' + quadrants : ''}\nCitadel grant: ${grant.granted ? 'GRANTED' : 'DENIED'} · ooc ${grant.ooc_level || '—'} · physical ${grant.physical_level || '—'}\nhmac ${grant.hmac_chain || '—'} · pqc ${(grant.pqc_signature || '—').slice(0, 24)} · ${grant._leg || ''}`
            : `Gate session ${sid} — ${u.username} (${u.role})`;
    }
}
window.showSessionChip = showSessionChip;

function showAuthGate() {
    const gate = document.getElementById('auth-gate');
    if (gate) gate.style.display = 'flex';
    if (typeof citadelOSAuth !== 'undefined' && citadelOSAuth.setupAuthUI) {
        citadelOSAuth.setupAuthUI();
    }
}

function hideAuthGate() {
    const gate = document.getElementById('auth-gate');
    if (gate) gate.style.display = 'none';
}

window.showAuthGate = showAuthGate;

// ==================== THE OPERATION ROUTER ====================
// The forteresse rule, made operational: every operation is routed by the
// Sacred Router through the screened Pole C surface BEFORE the system acts on
// it. The verdict is displayed; the operation still runs (the Router decides
// intent — destructive operations screen CRITICAL and are surfaced as such).

async function routeOperation(op, label) {
    try {
        const r = await citadelOSAPI.sacredRoute(label);
        if (!r) return null;
        const screening = r.security_screening || {};
        const verdict = screening.verdict || r.verdict || 'NOMINAL';
        const score = screening.score != null ? screening.score : (r.score != null ? r.score : 0);
        const intent = r.intent || 'UNDETERMINED';
        const biome = r.biome || 'general';
        const crit = verdict === 'CRITICAL' || verdict === 'SECURITY_ALERT';
        showNotification(
            crit ? 'Screened — CRITICAL' : 'Routed via Pole C',
            `${op} · intent ${intent} · biome ${biome} · screen ${verdict} ${Number(score).toFixed(2)}`,
            crit ? 'warning' : 'info'
        );
        OS.lastRoute = { op, intent, biome, verdict, score };
        return OS.lastRoute;
    } catch (e) {
        if (e && e.name === 'SessionExpired') showAuthGate();
        return null; // advisory display — never block the desktop on the router
    }
}

// Desktop Canvas Animation
function initCanvas() {
    const canvas = document.getElementById('desktop-canvas');
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    let rotation = 0;
    let particles = [];
    
    function resize() {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }
    
    function createParticles() {
        particles = [];
        for (let i = 0; i < 60; i++) {
            particles.push({
                x: Math.random() * canvas.width,
                y: Math.random() * canvas.height,
                size: Math.random() * 2 + 0.5,
                speedX: (Math.random() - 0.5) * 0.3,
                speedY: (Math.random() - 0.5) * 0.3,
                opacity: Math.random() * 0.5 + 0.2
            });
        }
    }
    
    function draw() {
        if (!OS.bootComplete) {
            requestAnimationFrame(draw);
            return;
        }
        
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        const centerX = canvas.width / 2;
        const centerY = canvas.height / 2;
        
        rotation += 0.0003;
        
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.rotate(rotation);
        
        // Sacred geometry rings
        ctx.beginPath();
        ctx.arc(0, 0, 300, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.05)';
        ctx.lineWidth = 1;
        ctx.setLineDash([40, 20]);
        ctx.stroke();
        
        ctx.beginPath();
        ctx.arc(0, 0, 220, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0, 212, 170, 0.05)';
        ctx.setLineDash([30, 15]);
        ctx.stroke();
        
        ctx.beginPath();
        ctx.arc(0, 0, 140, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(139, 92, 246, 0.05)';
        ctx.setLineDash([20, 10]);
        ctx.stroke();
        
        ctx.restore();
        
        // Particles
        particles.forEach(p => {
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 255, 255, ${p.opacity})`;
            ctx.fill();
            
            p.x += p.speedX;
            p.y += p.speedY;
            
            if (p.x < 0 || p.x > canvas.width) p.speedX *= -1;
            if (p.y < 0 || p.y > canvas.height) p.speedY *= -1;
        });
        
        requestAnimationFrame(draw);
    }
    
    resize();
    window.addEventListener('resize', resize);
    createParticles();
    draw();
}

// Desktop Events
function initDesktop() {
    const desktop = document.querySelector('.desktop-bg');
    const contextMenu = document.getElementById('context-menu');
    
    desktop.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        showContextMenu(e.clientX, e.clientY);
    });
    
    desktop.addEventListener('click', () => {
        hideContextMenu();
    });
    
    // Icon selection
    document.querySelectorAll('.desktop-icon').forEach(icon => {
        icon.addEventListener('click', (e) => {
            e.stopPropagation();
            document.querySelectorAll('.desktop-icon').forEach(i => i.classList.remove('selected'));
            icon.classList.add('selected');
        });
        
        icon.addEventListener('dblclick', () => {
            const app = icon.dataset.app;
            if (app) launchApp(app);
        });
    });
}

// Context Menu
function showContextMenu(x, y) {
    const menu = document.getElementById('context-menu');
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    menu.classList.remove('hidden');
}

function hideContextMenu() {
    document.getElementById('context-menu').classList.add('hidden');
}

// Taskbar
function initTaskbar() {
    // Start button
    document.getElementById('start-button').addEventListener('click', toggleStartMenu);
}

// Start Menu
function toggleStartMenu() {
    const menu = document.getElementById('start-menu');
    OS.startMenuOpen = !OS.startMenuOpen;

    if (OS.startMenuOpen) {
        menu.classList.remove('hidden');
    } else {
        menu.classList.add('hidden');
    }
    // The start button carries the state for assistive technology.
    const btn = document.getElementById('start-button');
    if (btn) btn.setAttribute('aria-expanded', OS.startMenuOpen ? 'true' : 'false');
}

// Launch Application
function launchApp(appId) {
    if (appId === 'home') {
        for (const id of Array.from(OS.windows.keys())) closeWindow(id);
        return;
    }
    if (appId === 'cockpit') {
        const role = citadelOSAPI && citadelOSAPI.auth && citadelOSAPI.auth.user && citadelOSAPI.auth.user.role;
        if (role && role !== 'ROOT_IAC') {
            showNotification('Operator only', 'Cockpit is reserved for IAC_ROOT (jesse)', 'warning');
            return;
        }
    }
    const app = Apps[appId];
    if (!app) {
        // Trinity Core, Metrics, Citadel, Alexandria, Terminal and Settings are
        // Cockpit features or shell surfaces — say so instead of doing nothing.
        const asFeature = { trinity: 'Trinity Core', metrics: 'Metrics', citadel: 'Citadel & RBAC', alexandria: 'Alexandria' };
        if (asFeature[appId]) {
            showNotification('Cockpit feature', `${asFeature[appId]} lives in the CitadelOS Cockpit — opening it`, 'info');
            return launchApp('cockpit');
        }
        showNotification('Not available', `No application '${appId}' on this desktop`, 'warning');
        return;
    }

    // The gate comes first: the login happens on this desktop (the index), and
    // no application opens before the session exists and the Citadel's grant
    // rides with it. This is what "login on the index" means in practice.
    if (!OS.sessionReady) {
        showAuthGate();
        showNotification('Gate closed', 'Sign in on the desktop first — no application opens before the session exists', 'warning');
        return;
    }

    // Check if window already exists
    for (const [id, win] of OS.windows) {
        if (win.dataset.app === appId) {
            focusWindow(id);
            return;
        }
    }

    // Forteresse rule: the operation is routed through Pole C first. This is
    // fire-and-forget — the Sacred Router's verdict is displayed as it lands,
    // the window opens immediately (the Router decides intent, not permission).
    routeOperation(`Open ${app.name}`, `open ${app.name}`);

    OS.windowCounter++;
    const windowId = `win-${OS.windowCounter}`;
    
    const windowEl = createWindowElement(windowId, app);
    document.getElementById('window-container').appendChild(windowEl);
    
    // Calculate centered position
    const rect = windowEl.getBoundingClientRect();
    const x = Math.max(50, (window.innerWidth - app.width) / 2 + (OS.windowCounter * 30) % 200);
    const y = Math.max(50, (window.innerHeight - app.height) / 2 + (OS.windowCounter * 30) % 200);
    
    windowEl.style.left = `${x}px`;
    windowEl.style.top = `${y}px`;
    windowEl.style.width = `${app.width}px`;
    windowEl.style.height = `${app.height}px`;
    
    OS.windows.set(windowId, windowEl);
    focusWindow(windowId);
    updateTaskbar();
    
    // Hide start menu if open
    if (OS.startMenuOpen) {
        toggleStartMenu();
    }
}

// Create Window Element
function createWindowElement(windowId, app) {
    const win = document.createElement('div');
    win.className = 'os-window';
    win.id = windowId;
    const appId = Object.keys(Apps).find(key => Apps[key] === app);
    win.dataset.app = appId;
    
    win.innerHTML = `
        <div class="window-header" onmousedown="startDrag(event, '${windowId}')">
            <div class="window-title">
                <i class="fas ${app.icon}" style="color: ${app.color}"></i>
                <span>${app.name}</span>
            </div>
            <div class="window-controls">
                <button class="window-btn minimize" onclick="minimizeWindow('${windowId}')">
                    <i class="fas fa-minus"></i>
                </button>
                <button class="window-btn maximize" onclick="maximizeWindow('${windowId}')">
                    <i class="fas fa-expand"></i>
                </button>
                <button class="window-btn close" onclick="closeWindow('${windowId}')">
                    <i class="fas fa-times"></i>
                </button>
            </div>
        </div>
        <div class="window-content">
            ${app.src ? 
                `<iframe src="${app.src}" style="width:100%;height:100%;border:none;border-radius:0 0 12px 12px;" onload="injectServiceConfig(this, '${appId}')"></iframe>` :
                `<div style="padding:40px;text-align:center;color:var(--starlight-dim)">
                    <i class="fas ${app.icon}" style="font-size:3rem;color:${app.color};margin-bottom:20px;display:block;"></i>
                    <h2>${app.name}</h2>
                    <p>Application interface coming soon...</p>
                    <div style="margin-top:20px;">
                        <button class="action-btn" onclick="connectToService('${appId}')">
                            <i class="fas fa-plug"></i> Connect to Service
                        </button>
                    </div>
                </div>`
            }
        </div>
        <div class="window-resize-handle" onmousedown="startResize(event, '${windowId}')"></div>
    `;
    
    win.addEventListener('mousedown', () => focusWindow(windowId));
    
    return win;
}

// Inject Service Configuration into iframes
function injectServiceConfig(iframe, appId) {
    try {
        const iframeDoc = iframe.contentDocument || iframe.contentWindow.document;
        if (iframeDoc) {
            // Inject service configuration
            const script = iframeDoc.createElement('script');
            script.textContent = `
                window.CITADELOS_SERVICES = ${JSON.stringify(OS.services)};
                console.log('[${appId}] Service config injected:', window.CITADELOS_SERVICES);
            `;
            iframeDoc.head.appendChild(script);
        }
    } catch (e) {
        console.warn(`[OS] Could not inject config into ${appId}:`, e.message);
    }
}

// Connect to Service
async function connectToService(appId) {
    const app = Apps[appId];
    if (!app) return;

    try {
        // Connecting is an OS operation: it goes through the gate (the fake
        // X-CITADELOS-Token header did nothing — the gate reads Bearer only).
        const response = await osFetch('/health');

        if (response.ok) {
            const health = await response.json().catch(() => null);
            const svcCount = health && health.services ? Object.keys(health.services).length : 0;
            showNotification(`${app.name}`, `Connected through the gate${svcCount ? ' · ' + svcCount + ' services reporting' : ''}`, 'success');
        } else {
            showNotification(`${app.name}`, `Service not available`, 'warning');
        }
    } catch (e) {
        showNotification(`${app.name}`, `Connection failed: ${e.message}`, 'error');
    }
}

// Window Controls
function closeWindow(windowId) {
    const win = OS.windows.get(windowId);
    if (win) {
        win.remove();
        OS.windows.delete(windowId);
        updateTaskbar();
    }
}

function minimizeWindow(windowId) {
    const win = OS.windows.get(windowId);
    if (win) {
        win.classList.add('minimized');
        updateTaskbar();
    }
}

function maximizeWindow(windowId) {
    const win = OS.windows.get(windowId);
    if (win) {
        win.classList.toggle('maximized');
        const btn = win.querySelector('.window-btn.maximize i');
        btn.className = win.classList.contains('maximized') ? 'fas fa-compress' : 'fas fa-expand';
    }
}

function focusWindow(windowId) {
    // Remove active from all windows
    OS.windows.forEach(w => w.classList.remove('active'));
    
    // Add active to focused window
    const win = OS.windows.get(windowId);
    if (win) {
        win.classList.remove('minimized');
        win.classList.add('active');
        OS.activeWindow = windowId;
        
        // Bring to front
        win.style.zIndex = 200 + OS.windows.size;
    }
    
    updateTaskbar();
}

// Drag & Resize
let dragData = null;
let resizeData = null;

function startDrag(e, windowId) {
    if (e.target.closest('.window-controls')) return;
    
    const win = OS.windows.get(windowId);
    if (win.classList.contains('maximized')) return;
    
    dragData = {
        windowId,
        offsetX: e.clientX - win.offsetLeft,
        offsetY: e.clientY - win.offsetTop
    };
    
    document.addEventListener('mousemove', onDrag);
    document.addEventListener('mouseup', stopDrag);
}

function onDrag(e) {
    if (!dragData) return;
    
    const win = OS.windows.get(dragData.windowId);
    if (win) {
        win.style.left = `${e.clientX - dragData.offsetX}px`;
        win.style.top = `${e.clientY - dragData.offsetY}px`;
    }
}

function stopDrag() {
    dragData = null;
    document.removeEventListener('mousemove', onDrag);
    document.removeEventListener('mouseup', stopDrag);
}

function startResize(e, windowId) {
    e.preventDefault();
    const win = OS.windows.get(windowId);
    
    resizeData = {
        windowId,
        startX: e.clientX,
        startY: e.clientY,
        startWidth: win.offsetWidth,
        startHeight: win.offsetHeight
    };
    
    document.addEventListener('mousemove', onResize);
    document.addEventListener('mouseup', stopResize);
}

function onResize(e) {
    if (!resizeData) return;
    
    const win = OS.windows.get(resizeData.windowId);
    if (win) {
        const newWidth = resizeData.startWidth + (e.clientX - resizeData.startX);
        const newHeight = resizeData.startHeight + (e.clientY - resizeData.startY);
        
        win.style.width = `${Math.max(400, newWidth)}px`;
        win.style.height = `${Math.max(300, newHeight)}px`;
    }
}

function stopResize() {
    resizeData = null;
    document.removeEventListener('mousemove', onResize);
    document.removeEventListener('mouseup', stopResize);
}

// Taskbar Updates
function updateTaskbar() {
    const container = document.getElementById('open-windows');
    container.innerHTML = '';
    
    OS.windows.forEach((win, id) => {
        const app = Apps[win.dataset.app];
        const isActive = id === OS.activeWindow;
        const isMinimized = win.classList.contains('minimized');
        
        const preview = document.createElement('div');
        preview.className = `window-preview ${isActive ? 'active' : ''} ${isMinimized ? 'minimized' : ''}`;
        preview.innerHTML = `
            <i class="fas ${app.icon}" style="color: ${app.color}"></i>
            <span>${app.name}</span>
        `;
        preview.onclick = () => {
            if (isMinimized || !isActive) {
                focusWindow(id);
            } else {
                minimizeWindow(id);
            }
        };
        
        container.appendChild(preview);
    });
}

// Time
function updateTime() {
    const now = new Date();
    const timeEl = document.querySelector('.datetime .time');
    const dateEl = document.querySelector('.datetime .date');
    
    timeEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    dateEl.textContent = now.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

// Power Menu
function showPowerMenu() {
    document.getElementById('power-menu').classList.remove('hidden');
    if (OS.startMenuOpen) toggleStartMenu();
}

function hidePowerMenu() {
    document.getElementById('power-menu').classList.add('hidden');
}

function sleepSystem() {
    hidePowerMenu();
    showNotification('Sleep Mode', 'System entering sleep mode...', 'info');
}

function restartSystem() {
    hidePowerMenu();
    location.reload();
}

function shutdownSystem() {
    hidePowerMenu();
    document.body.innerHTML = `
        <div style="position:fixed;top:0;left:0;width:100%;height:100%;background:#050508;display:flex;align-items:center;justify-content:center;color:#E8E8F0;font-family:JetBrains Mono,sans-serif;flex-direction:column;gap:20px;">
            <i class="fas fa-power-off" style="font-size:4rem;color:#00D4AA;"></i>
            <h1>System Shutdown</h1>
            <p>It is now safe to close this window</p>
        </div>
    `;
}

function lockSession() {
    if (OS.startMenuOpen) toggleStartMenu();
    showNotification('Session Locked', 'System locked for security', 'warning');
}

// Refresh Desktop
function refreshDesktop() {
    hideContextMenu();
    document.querySelectorAll('.desktop-icon').forEach(icon => {
        icon.style.animation = 'none';
        icon.offsetHeight; // Trigger reflow
        icon.style.animation = '';
    });
    showNotification('Desktop Refreshed', '', 'info');
}

// Notifications
function showNotification(title, message, type = 'info') {
    const notifCenter = document.getElementById('notification-center');
    const notifList = document.getElementById('notif-list');
    
    const icons = {
        info: 'fa-info-circle',
        success: 'fa-check-circle',
        warning: 'fa-exclamation-triangle',
        error: 'fa-times-circle'
    };
    
    const colors = {
        info: '#00D4AA',
        success: '#10B981',
        warning: '#F59E0B',
        error: '#EF4444'
    };
    
    const notif = document.createElement('div');
    notif.className = 'notif-item';
    notif.innerHTML = `
        <div class="notif-icon" style="background: ${colors[type]}20; color: ${colors[type]}">
            <i class="fas ${icons[type]}"></i>
        </div>
        <div class="notif-content">
            <h4>${title}</h4>
            <p>${message}</p>
            <span class="notif-time">Just now</span>
        </div>
    `;
    
    notifList.insertBefore(notif, notifList.firstChild);
    notifCenter.classList.remove('hidden');
    
    setTimeout(() => {
        notifCenter.classList.add('hidden');
    }, 5000);
}

function clearNotifications() {
    document.getElementById('notif-list').innerHTML = '';
}

// Global exports
window.launchApp = launchApp;
window.toggleStartMenu = toggleStartMenu;
window.closeWindow = closeWindow;
window.minimizeWindow = minimizeWindow;
window.maximizeWindow = maximizeWindow;
window.startDrag = startDrag;
window.startResize = startResize;
window.showContextMenu = showContextMenu;
window.hideContextMenu = hideContextMenu;
window.refreshDesktop = refreshDesktop;
window.showPowerMenu = showPowerMenu;
window.sleepSystem = sleepSystem;
window.restartSystem = restartSystem;
window.shutdownSystem = shutdownSystem;
window.lockSession = lockSession;
window.clearNotifications = clearNotifications;
window.fetchServiceStatus = fetchServiceStatus;
window.initializeServiceConnections = initializeServiceConnections;
