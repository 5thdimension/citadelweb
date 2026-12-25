// The Cortex gate is Pole C on :8000 — WebOS user entrypoint is on :9000.
// API calls must target the Cortex origin (cross-origin by design; gate uses Bearer auth + CORS).
const GATE_ORIGIN = (typeof window !== 'undefined' && window.IAC_API_ORIGIN)
    ? window.IAC_API_ORIGIN
    : ((typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null') ? window.location.origin : 'http://127.0.0.1:9000');
window.IAC_API_ORIGIN = window.IAC_API_ORIGIN || GATE_ORIGIN;

/**
 * CitadelOS Personal HUD - Heads Up Display Controller
 */

// HUD State
const HUD = {
    isListening: false,
    currentModel: 'trinity',
    conversationHistory: [],
    consciousnessLevel: 'C4'
};

// Initialize HUD
document.addEventListener('DOMContentLoaded', () => {
    initModelSelector();
    updateVitals();
    setInterval(updateVitals, 3000);
    initClock();
    setInterval(initClock, 1000);
});

// Clock
function initClock() {
    const now = new Date();
    const timeEl = document.querySelector('.hud-clock .time');
    const dateEl = document.querySelector('.hud-clock .date');
    
    if (timeEl) {
        timeEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (dateEl) {
        dateEl.textContent = now.toLocaleDateString([], { month: 'short', day: 'numeric' }).toUpperCase();
    }
}

// Model Selector
function initModelSelector() {
    document.querySelectorAll('.model-option').forEach(option => {
        option.addEventListener('click', () => {
            document.querySelectorAll('.model-option').forEach(o => o.classList.remove('active'));
            option.classList.add('active');
            HUD.currentModel = option.dataset.model;
            
            // Update system pills
            document.querySelectorAll('.pill').forEach(pill => pill.classList.remove('active'));
            if (HUD.currentModel === 'trinity') {
                document.querySelector('.pill:first-child').classList.add('active');
            } else if (HUD.currentModel === 'lek') {
                document.querySelector('.pill:last-child').classList.add('active');
            }
        });
    });
}

// Voice Toggle
function toggleVoice() {
    const btn = document.getElementById('voice-btn');
    const wave = document.getElementById('voice-wave');
    
    HUD.isListening = !HUD.isListening;
    
    if (HUD.isListening) {
        btn.classList.add('active');
        wave.classList.add('active');
        btn.innerHTML = '<i class="fas fa-stop"></i>';
        
        // Simulate voice recognition starting
        showNotification('Voice Recognition', 'Listening...', 'info');
        
        // Auto-stop after 5 seconds for demo
        setTimeout(() => {
            if (HUD.isListening) toggleVoice();
        }, 5000);
    } else {
        btn.classList.remove('active');
        wave.classList.remove('active');
        btn.innerHTML = '<i class="fas fa-microphone"></i>';
    }
}

// Input Handling
function handleInput(event) {
    if (event.key === 'Enter') {
        sendRequest();
    }
}

function quickRequest(text) {
    document.getElementById('hud-input').value = text;
    sendRequest();
}

function sendRequest() {
    const input = document.getElementById('hud-input');
    const text = input.value.trim();
    
    if (!text) return;
    
    // Clear input
    input.value = '';
    
    // Hide welcome message
    const welcome = document.querySelector('.response-welcome');
    if (welcome) welcome.style.display = 'none';
    
    // Add user message
    addResponse('user', text);

    // Query the live Cortex gate (POST /api/webos/nlp/chat) — the door is screened
    // by ReflexWall, so the session token travels with the request and a 401
    // re-arms the gate on the desktop.
    const headers = { 'Content-Type': 'application/json' };
    if (typeof citadelOSAPI !== 'undefined' && citadelOSAPI.authHeader && citadelOSAPI.authHeader.Authorization) {
        headers.Authorization = citadelOSAPI.authHeader.Authorization;
    }
    fetch(`${GATE_ORIGIN}/api/webos/nlp/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ message: text })
    })
        .then(async r => {
            if (r.status === 401 && window.parent && typeof window.parent.showAuthGate === 'function') {
                window.parent.showAuthGate();
            }
            return r.json();
        })
        .then(res => {
            const d = (res && res.data) || {};
            const cog = d.cognitive || {};
            const sm = d.sacred_metrics || {};
            const screen = d.security_screening || {};
            const reply = [
                `Intent: ${d.intent || 'unknown'} (biome ${d.biome || '?'}, confidence ${(d.confidence != null ? d.confidence : '?').toFixed ? Number(d.confidence).toFixed(2) : d.confidence})`,
                `Verdict: ${d.verdict || 'n/a'}  •  DSK: ${d.dsk_status || 'n/a'}  •  Citadel: ${d.rust_status || 'n/a'}`,
                `Pipeline: ${d.pipeline || 'TRINITY_CKM'}  •  routed via Pole C`,
                screen.verdict ? `ReflexWall: ${screen.verdict}${screen.score != null ? ' ' + Number(screen.score).toFixed(2) : ''}${screen.reflex_triggered ? ' · reflex triggered' : ''}` : null,
                `Φ sync: Ψ=${(sm.Psi || 0).toFixed(4)}  G_iAc=${sm.G_iAc || 0}  stability=${(sm.stability || 0).toFixed(3)}`
            ].filter(Boolean).join('<br>');
            addResponse('assistant', reply);
        })
        .catch(err => {
            addResponse('assistant', `Cortex unreachable: ${err.message}`);
        });
}

function addResponse(sender, text) {
    const container = document.getElementById('hud-response');
    
    const msg = document.createElement('div');
    msg.className = 'response-message';
    
    if (sender === 'user') {
        msg.innerHTML = `
            <div class="response-avatar" style="background: var(--phi-gold);">
                <i class="fas fa-user"></i>
            </div>
            <div class="response-content">
                <p>${escapeHtml(text)}</p>
            </div>
        `;
    } else {
        msg.innerHTML = `
            <div class="response-avatar">
                <i class="fas fa-atom"></i>
            </div>
            <div class="response-content">
                <p>${escapeHtml(text)}</p>
            </div>
        `;
    }
    
    container.appendChild(msg);
    container.scrollTop = container.scrollHeight;
    
    HUD.conversationHistory.push({ sender, text });
}

// Quick Actions
function quickAction(action) {
    const actions = {
        capture: 'Screen capture saved to Citadel vault',
        translate: 'Translation engine ready - select text to translate',
        calculate: 'Calculator activated - type expression',
        remind: 'Reminder set for 15 minutes'
    };
    
    showNotification('Quick Action', actions[action], 'success');
}

function openContext(context) {
    const contexts = {
        chat: 'Chat history opened',
        tasks: 'Task manager opened',
        notes: 'Notes interface opened',
        files: 'File browser opened'
    };
    
    showNotification('Context', contexts[context], 'info');
}

// Vitals — real CPU/RAM from the CitadelOS Cortex (:8000), no fabricated temp
function updateVitals() {
    fetch(`${GATE_ORIGIN}/api/webos/system/stats`)
        .then(r => r.json())
        .then(s => {
            const cpuW = s.cpu_percent != null ? Math.max(0, Math.min(100, s.cpu_percent)) : null;
            const memW = s.ram_percent != null ? Math.max(0, Math.min(100, s.ram_percent)) : null;

            const cpuBar = document.querySelector('.vital-item:nth-child(1) .bar-fill');
            const cpuValue = document.querySelector('.vital-item:nth-child(1) .vital-value');
            const memBar = document.querySelector('.vital-item:nth-child(2) .bar-fill');
            const memValue = document.querySelector('.vital-item:nth-child(2) .vital-value');
            const tempValue = document.querySelector('.vital-item:nth-child(3) .vital-value');

            if (cpuBar && cpuW != null) cpuBar.style.width = cpuW + '%';
            if (cpuValue) cpuValue.textContent = cpuW != null ? Math.round(cpuW) + '%' : '—';
            if (memBar && memW != null) memBar.style.width = memW + '%';
            if (memValue) memValue.textContent = memW != null ? Math.round(memW) + '%' : '—';
            // No thermal probe endpoint exists in the model — TEMP is not fabricated.
            if (tempValue) tempValue.textContent = '—';
        })
        .catch(() => {
            // API unreachable: show unavailable rather than simulated values
            const cpuValue = document.querySelector('.vital-item:nth-child(1) .vital-value');
            const memValue = document.querySelector('.vital-item:nth-child(2) .vital-value');
            const tempValue = document.querySelector('.vital-item:nth-child(3) .vital-value');
            if (cpuValue) cpuValue.textContent = '—';
            if (memValue) memValue.textContent = '—';
            if (tempValue) tempValue.textContent = '—';
        });
}

// Close HUD
function closeHUD() {
    // In a real OS, this would minimize or close the HUD window
    showNotification('HUD', 'Minimizing to system tray...', 'info');
    
    // Simulate closing with animation
    document.querySelector('.hud-frame').style.animation = 'fadeOut 0.3s ease forwards';
    setTimeout(() => {
        window.parent.postMessage({ action: 'closeWindow', app: 'hud' }, '*');
    }, 300);
}

// Notification System
function showNotification(title, message, type = 'info') {
    // Create notification element
    const notif = document.createElement('div');
    notif.className = 'hud-notification';
    notif.innerHTML = `
        <div class="notif-icon"><i class="fas fa-${type === 'success' ? 'check-circle' : type === 'error' ? 'times-circle' : 'info-circle'}"></i></div>
        <div class="notif-content">
            <h5>${title}</h5>
            <p>${message}</p>
        </div>
    `;
    
    // Add styles
    notif.style.cssText = `
        position: fixed;
        top: 80px;
        right: 20px;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 14px 18px;
        background: rgba(10, 15, 20, 0.95);
        border: 1px solid ${type === 'success' ? '#10B981' : type === 'error' ? '#EF4444' : '#00D4AA'};
        border-radius: 10px;
        color: #E8E8F0;
        z-index: 10000;
        animation: slideInRight 0.3s ease;
        max-width: 300px;
    `;
    
    document.body.appendChild(notif);
    
    // Auto-remove
    setTimeout(() => {
        notif.style.animation = 'slideOutRight 0.3s ease forwards';
        setTimeout(() => notif.remove(), 300);
    }, 4000);
}

// Utilities
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Add animation styles
const style = document.createElement('style');
style.textContent = `
    @keyframes fadeOut {
        to { opacity: 0; transform: scale(0.95); }
    }
    @keyframes slideInRight {
        from { opacity: 0; transform: translateX(100px); }
        to { opacity: 1; transform: translateX(0); }
    }
    @keyframes slideOutRight {
        to { opacity: 0; transform: translateX(100px); }
    }
`;
document.head.appendChild(style);

// Export functions
window.toggleVoice = toggleVoice;
window.handleInput = handleInput;
window.quickRequest = quickRequest;
window.sendRequest = sendRequest;
window.quickAction = quickAction;
window.openContext = openContext;
window.closeHUD = closeHUD;
