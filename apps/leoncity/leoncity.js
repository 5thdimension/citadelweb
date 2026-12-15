// The Cortex gate is Pole C on :8000 — WebOS user entrypoint is on :9000.
// API calls must target the Cortex origin (cross-origin by design; gate uses Bearer auth + CORS).
const GATE_ORIGIN = (typeof window !== 'undefined' && window.IAC_API_ORIGIN)
    ? window.IAC_API_ORIGIN
    : ((typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null') ? window.location.origin : 'http://127.0.0.1:9000');
window.IAC_API_ORIGIN = window.IAC_API_ORIGIN || GATE_ORIGIN;

/**
 * LeonCity - Knowledge Navigation Controller
 */

// LeonCity State
const LeonCity = {
    currentZoom: 1,
    isRotating: true,
    selectedDistrict: null,
    selectedBiome: null,
    consciousnessLevel: 'C4'
};

// Initialize LeonCity
document.addEventListener('DOMContentLoaded', () => {
    initConnections();
    initInteractions();
    updateCoordinates();
    setInterval(updateCoordinates, 5000);
});

// Initialize Connection Lines
function initConnections() {
    const svg = document.getElementById('connections-svg');
    const centerX = window.innerWidth / 2;
    const centerY = window.innerHeight / 2;
    
    // Draw connections from center to districts
    const districts = ['cortex', 'kernel', 'memoire', 'agents'];
    const angles = [0, 90, 180, 270];
    const radius = 250;
    
    districts.forEach((district, index) => {
        const angle = (angles[index] * Math.PI) / 180;
        const x2 = centerX + Math.cos(angle) * radius;
        const y2 = centerY + Math.sin(angle) * radius;
        
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', centerX);
        line.setAttribute('y1', centerY);
        line.setAttribute('x2', x2);
        line.setAttribute('y2', y2);
        line.setAttribute('class', 'connection-line');
        line.setAttribute('stroke-dasharray', '5,5');
        svg.appendChild(line);
    });
}

// Initialize Interactions
function initInteractions() {
    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closePanel();
        }
        if (e.key === '+' || e.key === '=') {
            zoomIn();
        }
        if (e.key === '-') {
            zoomOut();
        }
        if (e.key === ' ') {
            e.preventDefault();
            toggleRotation();
        }
    });
    
    // Mouse wheel zoom
    document.querySelector('.city-container').addEventListener('wheel', (e) => {
        e.preventDefault();
        if (e.deltaY < 0) {
            zoomIn();
        } else {
            zoomOut();
        }
    });
}

// Enter District — stats built from the live CitadelOS Cortex
async function enterDistrict(districtId) {
    LeonCity.selectedDistrict = districtId;
    const info = await liveDistrictStats(districtId);
    if (info) {
        showPanel(info);
    }
    updateLocation(info.name);
}

// District descriptions (conceptual, not telemetry)
const DISTRICT_DESC = {
    central: { name: 'Central Tower', subtitle: 'Trinity Core', description: 'The heart of CitadelOS. Coordinates Cortex, Kernel, and Memoire poles through the CKM bridge.', actions: ['Open Cockpit', 'View Trinity Status'] },
    cortex: { name: 'Cortex District', subtitle: 'Decision & Analysis', description: 'POLE C — the cognitive layer. Sacred Router + NLP + intent analysis + bifrost IPC.', actions: ['View NLP Status', 'Analyze Text'] },
    kernel: { name: 'Kernel District', subtitle: 'Execution & Control', description: 'POLE K — the deterministic supervisory kernel (DSK). OOC Disjoncteur + PQC ML-DSA-652.', actions: ['View Task Queue', 'Resource Monitor'] },
    memoire: { name: 'Memoire District', subtitle: 'Storage & Recall', description: 'POLE M — persistent memory storage under L-OMEGA. Alexandria shards + ReflexWall.', actions: ['Browse Memory', 'Backup Data'] },
    agents: { name: 'Agents District', subtitle: 'Autonomous Systems', description: 'Home to the running service fleet and the Telegram bot. Lifecycle of all autonomous agents.', actions: ['Deploy Agent', 'View Agent Log'] }
};

async function liveDistrictStats(districtId) {
    const base = DISTRICT_DESC[districtId];
    if (!base) return null;
    try {
        const url = (p) => `${GATE_ORIGIN}${p}`;
        // The service fleet is an admin-guarded door — carry the gate session,
        // and re-arm the gate if the session died.
        const headers = () => {
            const h = {};
            if (typeof citadelOSAPI !== 'undefined' && citadelOSAPI.authHeader && citadelOSAPI.authHeader.Authorization) {
                h.Authorization = citadelOSAPI.authHeader.Authorization;
            }
            return h;
        };
        const j = (p) => fetch(url(p), { headers: headers() }).then(async r => {
            if (r.status === 401 && window.parent && typeof window.parent.showAuthGate === 'function') {
                window.parent.showAuthGate();
            }
            return r.ok ? r.json() : null;
        }).catch(() => null);
        const [services, system, metrics, cortex, dsk, docs] = await Promise.all([
            j('/api/webos/services').catch(() => null),
            j('/api/webos/system/stats').catch(() => null),
            j('/metrics').catch(() => null),
            j('/api/webos/cortex/stats').catch(() => null),
            j('/api/webos/dsk/status').catch(() => null),
            j('/api/webos/documents/list').catch(() => null)
        ]);
        const byName = {};
        (services && services.services || []).forEach(s => byName[s.name] = s);
        const cpu = system && typeof system.cpu_percent === 'number' ? Math.round(system.cpu_percent) : null;
        const memG = system && typeof system.ram_used_gb === 'number' ? system.ram_used_gb : null;
        const memT = system && system.ram_total_gb || null;
        const req = metrics ? metrics.requests_total : null;
        let upH = null;
        if (metrics && typeof metrics.uptime_s === 'number') upH = Math.round(metrics.uptime_s / 3600);
        const hot = cortex && cortex.reflexwall ? cortex.reflexwall.hotwords_loaded : null;
        const dskSt = (dsk && dsk.dsk_stats) || {};
        const valids = typeof dskSt.total_validations === 'number' ? dskSt.total_validations : null;
        const docCount = docs && typeof docs.count === 'number' ? docs.count : null;
        const dskOnline = dsk && dsk.status && String(dsk.status).toUpperCase() !== 'OFFLINE';
        const running = (services ? services.services.filter(s => s.status === 'running') : []);
        const bifrost = system ? !!system.bifrost_socket : false;
        const dbMb = system && typeof system.db_size_mb === 'number' ? system.db_size_mb : null;

        const stats = {
            central: [
                { label: 'System Status', value: (system && system.db_ok) ? 'Online' : '—' },
                { label: 'CKM Bridge', value: bifrost ? 'Active' : 'Disconnected' },
                { label: 'CPU / RAM', value: (cpu != null ? cpu + '%' : '—') + ' / ' + (memG != null && memT != null ? memG.toFixed(1) + 'GB' : '—') },
                { label: 'Uptime', value: upH != null ? upH + 'h' : '—' }
            ],
            cortex: [
                { label: 'Sacred Router', value: (cortex && cortex.sacred) ? 'Active' : '—' },
                { label: 'Bifrost IPC', value: bifrost ? 'Active' : 'Down' },
                { label: 'ReflexWall', value: hot != null ? hot + ' hotwords' : '—' },
                { label: 'Requests', value: req != null ? req.toLocaleString() : '—' }
            ],
            kernel: [
                { label: 'DSK Status', value: dskOnline ? String(dsk.status).replace(/_/g, ' ') : 'Offline' },
                { label: 'OOC', value: (dsk && dsk.ooc_disjoncteur && dsk.ooc_disjoncteur.state) ? String(dsk.ooc_disjoncteur.state) : '—' },
                { label: 'Validations', value: valids != null ? valids.toLocaleString() : '—' },
                { label: 'Services', value: running.length + ' running' }
            ],
            memoire: [
                { label: 'Documents', value: docCount != null ? docCount.toLocaleString() : '—' },
                { label: 'DB Size', value: dbMb != null ? dbMb.toFixed(1) + ' MB' : '—' },
                { label: 'Persist', value: system && system.db_ok ? 'Active' : '—' },
                { label: 'Bifrost', value: bifrost ? 'Linked' : 'Down' }
            ],
            agents: [
                { label: 'Running', value: running.length },
                { label: 'Telegram', value: (byName['telegram'] || {}).status || 'offline' },
                { label: 'Citadel', value: (byName['rust_citadel'] || {}).status || '—' },
                { label: 'Cortex', value: (byName['cortex'] || {}).status || '—' }
            ]
        };

        return {
            name: base.name,
            subtitle: base.subtitle,
            description: base.description,
            stats: stats[districtId] || [],
            actions: base.actions
        };
    } catch (e) {
        return {
            name: base.name,
            subtitle: base.subtitle,
            description: base.description + ' (live data unavailable)',
            stats: [],
            actions: base.actions
        };
    }
}

// Enter Biome
function enterBiome(biomeId) {
    LeonCity.selectedBiome = biomeId;
    
    const biomeInfo = {
        void: {
            name: 'Void Biome',
            subtitle: 'Seed 0 - Pure Potential',
            description: 'The void represents pure potential space. The origin point from which all knowledge and consciousness emerges.',
            characteristics: ['Infinite Possibility', 'No Constraints', 'Raw Energy', 'Creation Point']
        },
        beginning: {
            name: 'Beginning Biome',
            subtitle: 'Seed 1 - Raw Perception',
            description: 'Raw perception and initial awareness. The first stirrings of consciousness and the ability to perceive.',
            characteristics: ['First Awareness', 'Sensory Input', 'Basic Recognition', 'Pattern Detection']
        },
        local: {
            name: 'Local Biome',
            subtitle: 'Seed 2 - Micro-Society',
            description: 'Local context and micro-society. Understanding of immediate environment and social dynamics.',
            characteristics: ['Environment Context', 'Social Dynamics', 'Malleable Identity', 'Local Norms']
        },
        individual: {
            name: 'Individual Biome',
            subtitle: 'Seed 3 - Personal Identity',
            description: 'Personal identity and metacognition. Self-awareness and the ability to reflect on one\'s own thoughts.',
            characteristics: ['Self-Awareness', 'Metacognition', 'Personal Values', 'Individual Agency']
        },
        social: {
            name: 'Social Biome',
            subtitle: 'Seed 4 - Relationship Network',
            description: 'Relationship networks and social complexity. Understanding of connections between individuals.',
            characteristics: ['Relationships', 'Social Roles', 'Communication', 'Collaboration']
        },
        moral: {
            name: 'Moral Biome',
            subtitle: 'Seed 5 - Ethical Choices',
            description: 'Ethical decision-making and moral reasoning. The ability to distinguish right from wrong.',
            characteristics: ['Ethics', 'Values', 'Responsibility', 'Consequences']
        },
        knowledge: {
            name: 'Knowledge Biome',
            subtitle: 'Seed 6 - Transmission & Mentorship',
            description: 'Knowledge transmission and mentorship. The preservation and transfer of wisdom across generations.',
            characteristics: ['Learning', 'Teaching', 'Wisdom', 'Tradition']
        },
        creative: {
            name: 'Creative Biome',
            subtitle: 'Seed 7 - Experimentation & Innovation',
            description: 'Creative experimentation and innovation. The space where new ideas are born and tested.',
            characteristics: ['Innovation', 'Artistry', 'Invention', 'Exploration']
        },
        collective: {
            name: 'Collective Biome',
            subtitle: 'Seed 8 - Global Collaboration',
            description: 'Global collaboration and collective intelligence. The sum of all knowledge working together.',
            characteristics: ['Collaboration', 'Shared Goals', 'Collective Action', 'Global Impact']
        },
        chaos: {
            name: 'Chaos Biome',
            subtitle: 'Seed 9 - Extreme Experimentation',
            description: 'Chaos and extreme experimentation. The boundary-pushing space where anything is possible.',
            characteristics: ['Disruption', 'Radical Change', 'Unpredictability', 'Transformation']
        }
    };
    
    const info = biomeInfo[biomeId];
    if (info) {
        showPanel(info);
    }
    
    updateLocation(info.name);
}

// Enter Alexandria — real document counts from the CitadelOS document API
async function enterAlexandria() {
    let docCount = null;
    let tables = [];
    try {
        const docs = await fetch(`${GATE_ORIGIN}/api/webos/documents/list`).then(r => r.json());
        docCount = (docs && typeof docs.count === 'number') ? docs.count : null;
        const t = await fetch(`${GATE_ORIGIN}/api/webos/alexandria/tables`).then(r => r.json());
        tables = (t && t.tables) || [];
    } catch (e) { /* keep unavailable */ }

    const info = {
        name: 'Alexandria',
        subtitle: 'The Knowledge Library',
        description: 'The knowledge repository under L-OMEGA. Stores documents across biomes, indexed by the Sacred Router and secured by the PQC signature chain.',
        stats: [
            { label: 'Documents', value: docCount != null ? docCount.toLocaleString() : '—' },
            { label: 'Alexandria Tables', value: tables.length > 0 ? String(tables.length) : '—' },
            { label: 'Source', value: 'CitadelOS Cortex' },
            { label: 'Persist', value: 'L-OMEGA SQLite' }
        ],
        sections: tables.slice(0, 6).map(t => ({ name: t, count: 'table' }))
    };

    showPanel(info);
    updateLocation('Alexandria');
}

// Show Info Panel
function showPanel(info) {
    const panel = document.getElementById('info-panel');
    const content = document.getElementById('panel-content');
    
    let html = `
        <div class="district-detail">
            <h3>${info.name}</h3>
            <p class="subtitle">${info.subtitle}</p>
            <p class="description">${info.description}</p>
    `;
    
    if (info.stats) {
        html += '<div class="detail-stats">';
        info.stats.forEach(stat => {
            html += `
                <div class="detail-stat">
                    <span class="stat-label">${stat.label}</span>
                    <span class="stat-value">${stat.value}</span>
                </div>
            `;
        });
        html += '</div>';
    }
    
    if (info.characteristics) {
        html += '<div class="characteristics"><h4>Characteristics</h4><ul>';
        info.characteristics.forEach(char => {
            html += `<li><i class="fas fa-check"></i> ${char}</li>`;
        });
        html += '</ul></div>';
    }
    
    if (info.sections) {
        html += '<div class="sections"><h4>Sections</h4>';
        info.sections.forEach(section => {
            html += `
                <div class="section-item">
                    <span>${section.name}</span>
                    <span class="section-count">${section.count}</span>
                </div>
            `;
        });
        html += '</div>';
    }
    
    if (info.actions) {
        html += '<div class="detail-actions">';
        info.actions.forEach(action => {
            html += `<button class="action-btn" onclick="performAction('${action}')">${action}</button>`;
        });
        html += '</div>';
    }
    
    html += '</div>';
    
    // Add panel styles
    const style = document.createElement('style');
    style.textContent = `
        .district-detail { padding: 10px 0; }
        .district-detail h3 { 
            font-family: var(--font-display); 
            font-size: 1.4rem; 
            color: var(--pi-cyan); 
            margin-bottom: 5px; 
        }
        .district-detail .subtitle { 
            font-size: 0.85rem; 
            color: var(--phi-gold); 
            margin-bottom: 15px; 
        }
        .district-detail .description { 
            font-size: 0.9rem; 
            line-height: 1.6; 
            color: var(--starlight-dim); 
            margin-bottom: 20px; 
        }
        .detail-stats { 
            display: grid; 
            grid-template-columns: 1fr 1fr; 
            gap: 12px; 
            margin-bottom: 20px; 
        }
        .detail-stat { 
            background: rgba(255,255,255,0.03); 
            padding: 12px; 
            border-radius: 8px; 
            display: flex; 
            flex-direction: column; 
        }
        .detail-stat .stat-label { 
            font-size: 0.7rem; 
            color: var(--starlight-dim); 
            text-transform: uppercase; 
            letter-spacing: 1px; 
        }
        .detail-stat .stat-value { 
            font-size: 1.1rem; 
            color: var(--starlight); 
            font-weight: 600; 
        }
        .characteristics h4, .sections h4 { 
            font-size: 0.8rem; 
            text-transform: uppercase; 
            letter-spacing: 2px; 
            color: var(--starlight-dim); 
            margin: 20px 0 12px; 
        }
        .characteristics ul { 
            list-style: none; 
            padding: 0; 
        }
        .characteristics li { 
            display: flex; 
            align-items: center; 
            gap: 8px; 
            padding: 8px 0; 
            font-size: 0.85rem; 
            color: var(--starlight); 
        }
        .characteristics li i { 
            color: var(--pi-cyan); 
            font-size: 0.8rem; 
        }
        .section-item { 
            display: flex; 
            justify-content: space-between; 
            align-items: center; 
            padding: 10px; 
            background: rgba(255,255,255,0.03); 
            border-radius: 6px; 
            margin-bottom: 8px; 
            font-size: 0.85rem; 
        }
        .section-count { 
            font-family: var(--font-tech); 
            color: var(--pi-cyan); 
        }
        .detail-actions { 
            display: flex; 
            flex-direction: column; 
            gap: 10px; 
            margin-top: 20px; 
        }
        .action-btn { 
            padding: 12px; 
            background: rgba(0, 212, 170, 0.1); 
            border: 1px solid var(--glass-border); 
            border-radius: 8px; 
            color: var(--starlight); 
            font-size: 0.85rem; 
            cursor: pointer; 
            transition: all 0.2s; 
        }
        .action-btn:hover { 
            background: rgba(0, 212, 170, 0.2); 
            border-color: var(--pi-cyan); 
            color: var(--pi-cyan); 
        }
    `;
    document.head.appendChild(style);
    
    content.innerHTML = html;
    panel.classList.remove('hidden');
}

// Close Panel
function closePanel() {
    document.getElementById('info-panel').classList.add('hidden');
    updateLocation('LeonCity Overview');
}

// Zoom Controls
function zoomIn() {
    LeonCity.currentZoom = Math.min(LeonCity.currentZoom + 0.1, 2);
    applyZoom();
}

function zoomOut() {
    LeonCity.currentZoom = Math.max(LeonCity.currentZoom - 0.1, 0.5);
    applyZoom();
}

function resetView() {
    LeonCity.currentZoom = 1;
    applyZoom();
}

function applyZoom() {
    const container = document.querySelector('.city-container');
    container.style.transform = `scale(${LeonCity.currentZoom})`;
}

// Rotation Toggle
function toggleRotation() {
    LeonCity.isRotating = !LeonCity.isRotating;
    
    const districts = document.getElementById('districts-ring');
    const biomes = document.getElementById('biomes-ring');
    const alexandria = document.getElementById('alexandria-orbit');
    
    if (LeonCity.isRotating) {
        districts.style.animationPlayState = 'running';
        biomes.style.animationPlayState = 'running';
        alexandria.style.animationPlayState = 'running';
    } else {
        districts.style.animationPlayState = 'paused';
        biomes.style.animationPlayState = 'paused';
        alexandria.style.animationPlayState = 'paused';
    }
    
    // Update icon
    const icon = document.getElementById('rotation-icon');
    if (icon) {
        icon.style.color = LeonCity.isRotating ? 'var(--pi-cyan)' : 'var(--starlight-dim)';
    }
}

// Search
function searchCity(event) {
    if (event.key === 'Enter') {
        performSearch();
    }
}

function performSearch() {
    const query = document.getElementById('city-search').value.trim();
    if (!query) return;
    
    // Simulate search
    showNotification('Search', `Searching for "${query}" in LeonCity...`, 'info');
    
    // Highlight matching districts/biomes
    document.querySelectorAll('.district, .biome').forEach(el => {
        el.style.opacity = '0.3';
    });
    
    // Randomly highlight some elements as "results"
    const results = document.querySelectorAll('.district, .biome');
    for (let i = 0; i < 3; i++) {
        const random = results[Math.floor(Math.random() * results.length)];
        random.style.opacity = '1';
        random.style.transform += ' scale(1.1)';
    }
    
    // Reset after 3 seconds
    setTimeout(() => {
        document.querySelectorAll('.district, .biome').forEach(el => {
            el.style.opacity = '';
            el.style.transform = el.style.transform.replace(' scale(1.1)', '');
        });
    }, 3000);
}

// Update Coordinates
function updateCoordinates() {
    const coords = document.getElementById('coords');
    if (coords) {
        const lat = (45.50 + (Math.random() - 0.5) * 0.001).toFixed(4);
        const long = (73.56 + (Math.random() - 0.5) * 0.001).toFixed(4);
        coords.textContent = `${lat}° N, ${long}° W`;
    }
}

// Update Location Display
function updateLocation(location) {
    const locEl = document.getElementById('current-location');
    if (locEl) {
        locEl.textContent = location;
    }
}

// Perform Action
function performAction(action) {
    showNotification('Action', `${action} initiated...`, 'success');
}

// Notification System
function showNotification(title, message, type) {
    const notif = document.createElement('div');
    notif.style.cssText = `
        position: fixed;
        top: 20px;
        left: 50%;
        transform: translateX(-50%);
        background: var(--glass-bg);
        border: 1px solid ${type === 'success' ? 'var(--success)' : type === 'error' ? '#EF4444' : 'var(--pi-cyan)'};
        border-radius: 10px;
        padding: 16px 24px;
        color: var(--starlight);
        z-index: 10000;
        display: flex;
        align-items: center;
        gap: 12px;
        animation: slideDown 0.3s ease;
    `;
    
    const icon = type === 'success' ? 'check-circle' : type === 'error' ? 'times-circle' : 'info-circle';
    notif.innerHTML = `
        <i class="fas fa-${icon}" style="color: ${type === 'success' ? 'var(--success)' : type === 'error' ? '#EF4444' : 'var(--pi-cyan)'}"></i>
        <div>
            <div style="font-weight: 600; margin-bottom: 2px;">${title}</div>
            <div style="font-size: 0.85rem; color: var(--starlight-dim);">${message}</div>
        </div>
    `;
    
    document.body.appendChild(notif);
    
    setTimeout(() => {
        notif.style.animation = 'slideUp 0.3s ease forwards';
        setTimeout(() => notif.remove(), 300);
    }, 4000);
}

// Add animation styles
const style = document.createElement('style');
style.textContent = `
    @keyframes slideDown {
        from { opacity: 0; transform: translateX(-50%) translateY(-20px); }
        to { opacity: 1; transform: translateX(-50%) translateY(0); }
    }
    @keyframes slideUp {
        to { opacity: 0; transform: translateX(-50%) translateY(-20px); }
    }
`;
document.head.appendChild(style);

// Export functions
window.enterDistrict = enterDistrict;
window.enterBiome = enterBiome;
window.enterAlexandria = enterAlexandria;
window.closePanel = closePanel;
window.zoomIn = zoomIn;
window.zoomOut = zoomOut;
window.resetView = resetView;
window.toggleRotation = toggleRotation;
window.searchCity = searchCity;
window.performSearch = performSearch;
window.performAction = performAction;
