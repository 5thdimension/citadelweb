// The Cortex gate is Pole C on :8000 — WebOS user entrypoint is on :9000.
// API calls must target the Cortex origin (cross-origin by design; gate uses Bearer auth + CORS).
// GATE_ORIGIN is already declared by citadelos-api.js (loaded first).
window.IAC_API_ORIGIN = window.IAC_API_ORIGIN || (typeof GATE_ORIGIN !== 'undefined' ? GATE_ORIGIN : 'http://127.0.0.1:9000');

/**
 * CitadelOS Web IDE
 * Monaco Editor + Terminal integration
 */

class IDE {
    constructor() {
        this.editor = null;
        this.terminal = null;
        this.openFiles = new Map();
        this.activeFile = null;
        this.fileCounter = 0;
        this.workspaceRoot = '/media/leon/Backup/opt/opt/CitadelOS';
        
        this.init();
    }
    
    init() {
        try {
            this.initMonaco();
        } catch (e) {
            console.warn('Monaco init failed, continuing in fallback mode:', e);
            // Offline fallback — a plain textarea editor with no dependency.
            // The IDE keeps its file/save surface through the same :8000 API.
            const c = document.getElementById('monaco-editor-container');
            if (c) {
                c.style.display = 'block';
                const w = document.getElementById('editor-welcome');
                if (w) w.classList.remove('active');
                const ta = document.createElement('textarea');
                ta.id = 'citadelos-editor-fallback';
                ta.spellcheck = false;
                ta.placeholder = '// CitadelOS IDE — offline editor (no external dependency)';
                ta.style.cssText = 'width:100%;height:100%;background:#0A0A0F;color:#E8E8F0;border:none;outline:none;padding:12px;font-family:"JetBrains Mono",monospace;font-size:13px;resize:none;box-sizing:border-box';
                c.appendChild(ta);
                this._ta = ta;
                this.editor = {
                    getValue: () => ta.value,
                    setValue: (v) => { ta.value = v == null ? '' : String(v); },
                    layout: () => {},
                    getModel: () => null
                };
            }
        }
        this.setupEventListeners();
        this.loadWorkspace();
        this.initTerminal();
    }
    
    initMonaco() {
        // Monaco's AMD loader is not deployed (and no Node/AMD runtime is
        // authorized) — the dependency-free textarea editor owns this app.
        // This path only runs if an AMD loader is somehow present.
        if (typeof require !== 'function') return;
        const monacoBase = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.50.0/min/vs';
        require.config({
            paths: {
                'vs': monacoBase
            }
        });
        
        require(['vs/editor/editor.main'], () => {
            // Define custom theme
            monaco.editor.defineTheme('CitadelOS-dark', {
                base: 'vs-dark',
                inherit: true,
                rules: [
                    { token: 'comment', foreground: '6A9955' },
                    { token: 'keyword', foreground: '00D4AA' },
                    { token: 'identifier', foreground: 'D4AF37' },
                    { token: 'string', foreground: 'CE9178' },
                    { token: 'number', foreground: 'B5CEA8' }
                ],
                colors: {
                    'editor.background': '#0A0A0F',
                    'editor.foreground': '#E8E8F0',
                    'editor.lineHighlightBackground': '#1A1A24',
                    'editorLineNumber.foreground': '#4A4A5A',
                    'editorLineNumber.activeForeground': '#00D4AA',
                    'editor.selectionBackground': '#00D4AA40',
                    'editor.inactiveSelectionBackground': '#00D4AA20'
                }
            });
            
            // Create editor
            this.editor = monaco.editor.create(document.getElementById('monaco-editor-container'), {
                value: '// Welcome to CitadelOS IDE\n// Start coding...',
                language: 'python',
                theme: 'CitadelOS-dark',
                fontSize: 14,
                fontFamily: 'JetBrains Mono, monospace',
                minimap: { enabled: true },
                automaticLayout: true,
                scrollBeyondLastLine: false,
                renderWhitespace: 'selection',
                tabSize: 4,
                insertSpaces: true,
                wordWrap: 'on'
            });
            
            // Setup keyboard shortcuts
            this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
                this.saveCurrentFile();
            });
            
            this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyN, () => {
                this.newFile();
            });
            
            this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyO, () => {
                this.openFile();
            });
            
            // Hide welcome screen when editor is ready
            document.getElementById('editor-welcome').classList.remove('active');
            document.getElementById('monaco-editor-container').style.display = 'block';
        }, (err) => {
            // Monaco failed to load - show fallback
            console.warn('Monaco editor failed to load, using fallback editor', err);
            document.getElementById('editor-welcome').classList.add('active');
            document.getElementById('monaco-editor-container').style.display = 'none';
        });
    }
    
    initTerminal() {
        const container = document.getElementById('terminal-container');
        if (!container || typeof Terminal === 'undefined') return;
        
        this.terminal = new Terminal({
            theme: {
                background: '#0A0A0F',
                foreground: '#E8E8F0',
                cursor: '#00D4AA',
                selectionBackground: '#00D4AA40',
                black: '#050508',
                red: '#EF4444',
                green: '#10B981',
                yellow: '#F59E0B',
                blue: '#3B82F6',
                magenta: '#8B5CF6',
                cyan: '#00D4AA',
                white: '#E8E8F0'
            },
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 13,
            cursorBlink: true,
            cursorStyle: 'block'
        });
        
        // Add fit addon if available
        if (typeof FitAddon !== 'undefined') {
            const fitAddon = new FitAddon.FitAddon();
            this.terminal.loadAddon(fitAddon);
        }
        
        this.terminal.open(container);
        
        // Welcome message
        this.terminal.writeln('\x1b[1;32mCitadelOS Terminal\x1b[0m - forteresse of the iAc Technologie model');
        this.terminal.writeln('\x1b[90mType "help" for available commands\x1b[0m');
        this.terminal.write('\r\n\x1b[1;36m$\x1b[0m ');
        
        // Handle input
        let currentLine = '';
        this.terminal.onData((data) => {
            const code = data.charCodeAt(0);
            
            if (code === 13) { // Enter
                this.terminal.writeln('');
                this.executeCommand(currentLine);
                currentLine = '';
                this.terminal.write('\x1b[1;36m$\x1b[0m ');
            } else if (code === 127) { // Backspace
                if (currentLine.length > 0) {
                    currentLine = currentLine.slice(0, -1);
                    this.terminal.write('\b \b');
                }
            } else if (code >= 32) { // Printable
                currentLine += data;
                this.terminal.write(data);
            }
        });
    }
    
    executeCommand(cmd) {
        const command = cmd.trim().toLowerCase();
        
        switch (command) {
            case 'help':
                this.terminal.writeln('Available commands:');
                this.terminal.writeln('  \x1b[36mls\x1b[0m        - List directory contents');
                this.terminal.writeln('  \x1b[36mpwd\x1b[0m       - Print working directory');
                this.terminal.writeln('  \x1b[36mcd <dir>\x1b[0m  - Change directory');
                this.terminal.writeln('  \x1b[36mcat <file>\x1b[0m - Display file contents');
                this.terminal.writeln('  \x1b[36mclear\x1b[0m     - Clear terminal');
                this.terminal.writeln('  \x1b[36mstatus\x1b[0m    - Show system status');
                this.terminal.writeln('  \x1b[36mversion\x1b[0m   - Show version info');
                break;
                
            case 'clear':
                this.terminal.clear();
                break;
                
            case 'pwd':
                this.terminal.writeln(this.workspaceRoot);
                break;
                
            case 'ls':
                this.terminal.writeln('Filesystem access requires API connection');
                break;
                
            case 'status':
                this.checkSystemStatus();
                break;
                
            case 'version':
                this.terminal.writeln('CitadelOS IDE v10.0.0 - Sovereign Stack');
                break;
                
            default:
                if (command.startsWith('cd ') || command.startsWith('cat ')) {
                    this.terminal.writeln('Filesystem commands require API connection');
                } else if (command) {
                    this.terminal.writeln(`\x1b[31mCommand not found: ${cmd}\x1b[0m`);
                }
        }
    }
    
    async checkSystemStatus() {
        this.terminal.writeln('Checking system status...');
        try {
            const status = await citadelOSAPI.checkHealth();
            this.terminal.writeln(`\x1b[32mSystem: ${status.healthy ? 'Healthy' : 'Unhealthy'}\x1b[0m`);
            
            const services = await citadelOSAPI.getServiceStatus();
            Object.entries(services).forEach(([name, svc]) => {
                const color = svc.online ? '32' : '31';
                this.terminal.writeln(`  ${name}: \x1b[${color}m${svc.status}\x1b[0m`);
            });
        } catch (e) {
            this.terminal.writeln(`\x1b[31mError: ${e.message}\x1b[0m`);
        }
    }
    
    setupEventListeners() {
        // Activity bar
        document.querySelectorAll('.activity-btn').forEach(btn => {
            if (!btn.onclick) { // Skip buttons with explicit handlers
                btn.addEventListener('click', () => {
                    const panel = btn.dataset.panel;
                    if (panel) {
                        this.switchPanel(panel);
                        
                        // Update active state
                        document.querySelectorAll('.activity-btn').forEach(b => b.classList.remove('active'));
                        btn.classList.add('active');
                    }
                });
            }
        });
        
        // Search functionality
        const searchInput = document.getElementById('search-input');
        if (searchInput) {
            let searchTimeout;
            searchInput.addEventListener('input', () => {
                clearTimeout(searchTimeout);
                searchTimeout = setTimeout(() => this.performSearch(searchInput.value), 300);
            });
        }
        
        // Search options
        document.querySelectorAll('.search-options .checkbox').forEach(cb => {
            cb.addEventListener('click', () => {
                cb.classList.toggle('active');
                const input = cb.querySelector('input');
                if (input) input.checked = !input.checked;
            });
        });
        
        // Settings
        document.querySelectorAll('.settings-container input, .settings-container select').forEach(el => {
            el.addEventListener('change', () => this.applySettings());
        });
        
        // Terminal tabs
        document.querySelectorAll('.terminal-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                document.querySelectorAll('.terminal-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
            });
        });
        
        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey) {
                switch (e.key) {
                    case '`':
                        e.preventDefault();
                        this.toggleTerminal();
                        break;
                    case 'b':
                        if (e.key === 'b') {
                            e.preventDefault();
                            this.toggleSidebar();
                        }
                        break;
                }
            }
        });
        
        // Window resize
        window.addEventListener('resize', () => {
            if (this.editor) {
                this.editor.layout();
            }
        });
    }
    
    async loadWorkspace() {
        const fileTree = document.getElementById('file-tree');
        if (!fileTree) return;
        
        try {
            // Build a real tree from the CitadelOS API: test files + database
            // tables. The gate session travels with both requests — /api/webos/test/files
            // is an admin-guarded door and a bare fetch would 401 into an empty tree.
            const headers = {};
            if (typeof citadelOSAPI !== 'undefined' && citadelOSAPI.authHeader && citadelOSAPI.authHeader.Authorization) {
                headers.Authorization = citadelOSAPI.authHeader.Authorization;
            }
            const gateFetch = (p) => fetch(`${GATE_ORIGIN}${p}`, { headers }).then(async r => {
                if (r.status === 401 && window.parent && typeof window.parent.showAuthGate === 'function') {
                    window.parent.showAuthGate();
                }
                return r.ok ? r.json() : null;
            }).catch(() => null);
            const [filesResp, tablesResp] = await Promise.all([
                gateFetch('/api/webos/test/files'),
                gateFetch('/api/webos/database/tables')
            ]);

            const files = ((filesResp && filesResp.files) || []).map(f => {
                const parts = f.split('/');
                const name = parts[parts.length - 1];
                return { name, type: 'file', path: '/tests/' + name };
            });
            const tables = ((tablesResp && tablesResp.tables) || []).map(t => ({ name: t, type: 'file', path: '/database/' + t }));

            const data = [
                { name: 'tests', type: 'directory', path: '/tests', children: files },
                { name: 'database', type: 'directory', path: '/database', children: tables }
            ];
            
            fileTree.innerHTML = this.renderFileTree(data);
            
            // Add click handlers
            fileTree.querySelectorAll('.tree-node').forEach(node => {
                node.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const path = node.dataset.path;
                    const type = node.dataset.type;
                    
                    if (type === 'directory') {
                        node.classList.toggle('expanded');
                    } else {
                        this.openFileByPath(path);
                    }
                    
                    // Update selection
                    fileTree.querySelectorAll('.tree-node').forEach(n => n.classList.remove('selected'));
                    node.classList.add('selected');
                });
            });
        } catch (e) {
            fileTree.innerHTML = `
                <div class="tree-loading">
                    <i class="fas fa-exclamation-circle" style="color: var(--error)"></i>
                    <span>Failed to load workspace</span>
                </div>
            `;
        }
    }
    
    renderFileTree(items, level = 0) {
        if (!items || !Array.isArray(items)) return '';
        
        return items.map(item => {
            const padding = level * 12 + 8;
            const icon = item.type === 'directory' ? 'fa-folder' : this.getFileIcon(item.name);
            
            let html = `
                <div class="tree-node ${item.type === 'directory' ? '' : ''}" 
                     data-path="${item.path}" 
                     data-type="${item.type}"
                     style="padding-left: ${padding}px">
                    <i class="fas ${item.type === 'directory' ? 'fa-chevron-right' : ''}"></i>
                    <i class="fas ${icon}"></i>
                    <span>${item.name}</span>
                </div>
            `;
            
            if (item.type === 'directory' && item.children) {
                html += `<div class="tree-children">${this.renderFileTree(item.children, level + 1)}</div>`;
            }
            
            return html;
        }).join('');
    }
    
    getFileIcon(filename) {
        const ext = filename.split('.').pop()?.toLowerCase();
        const icons = {
            'py': 'fa-file-code',
            'js': 'fa-file-code',
            'ts': 'fa-file-code',
            'json': 'fa-file-code',
            'yaml': 'fa-file-alt',
            'yml': 'fa-file-alt',
            'md': 'fa-file-alt',
            'txt': 'fa-file-alt',
            'html': 'fa-file-code',
            'css': 'fa-file-code',
            'sql': 'fa-database',
            'sh': 'fa-terminal'
        };
        return icons[ext] || 'fa-file';
    }
    
    getLanguageFromFilename(filename) {
        const ext = filename.split('.').pop()?.toLowerCase();
        const languages = {
            'py': 'python',
            'js': 'javascript',
            'ts': 'typescript',
            'json': 'json',
            'yaml': 'yaml',
            'yml': 'yaml',
            'md': 'markdown',
            'html': 'html',
            'css': 'css',
            'sql': 'sql',
            'sh': 'shell'
        };
        return languages[ext] || 'plaintext';
    }
    
    switchPanel(panelId) {
        document.querySelectorAll('.sidebar-panel').forEach(p => p.classList.remove('active'));
        document.getElementById(`panel-${panelId}`)?.classList.add('active');
    }
    
    toggleTerminal() {
        const panel = document.getElementById('terminal-panel');
        panel?.classList.toggle('collapsed');
        
        if (!panel?.classList.contains('collapsed') && this.terminal) {
            setTimeout(() => this.terminal?.focus(), 100);
        }
    }
    
    toggleSidebar() {
        const sidebar = document.querySelector('.ide-sidebar');
        sidebar?.classList.toggle('collapsed');
    }
    
    async openFileByPath(path) {
        try {
            const content = await citadelOSAPI.readFile(path);
            const filename = path.split('/').pop();
            
            this.openFileInEditor(filename, content, path);
        } catch (e) {
            console.error('Failed to open file:', e);
        }
    }
    
    openFileInEditor(filename, content, path) {
        const fileId = `file-${++this.fileCounter}`;
        
        this.openFiles.set(fileId, {
            path,
            filename,
            content,
            modified: false
        });
        
        // Create tab
        const tabsContainer = document.getElementById('editor-tabs');
        const tab = document.createElement('div');
        tab.className = 'editor-tab';
        tab.dataset.file = fileId;
        tab.innerHTML = `
            <i class="fas ${this.getFileIcon(filename)}"></i>
            <span>${filename}</span>
            <button class="tab-close" onclick="ide.closeTab('${fileId}')">
                <i class="fas fa-times"></i>
            </button>
        `;
        tab.addEventListener('click', (e) => {
            if (!e.target.closest('.tab-close')) {
                this.switchToFile(fileId);
            }
        });
        
        tabsContainer.appendChild(tab);
        this.switchToFile(fileId);
        
        // Update editor
        if (this.editor) {
            this.editor.setValue(content);
            if (typeof monaco !== 'undefined' && this.editor.getModel()) {
                monaco.editor.setModelLanguage(this.editor.getModel(), this.getLanguageFromFilename(filename));
            }
        }
    }
    
    switchToFile(fileId) {
        // Update tab states
        document.querySelectorAll('.editor-tab').forEach(t => t.classList.remove('active'));
        document.querySelector(`.editor-tab[data-file="${fileId}"]`)?.classList.add('active');
        
        this.activeFile = fileId;
        
        const file = this.openFiles.get(fileId);
        if (file && this.editor) {
            this.editor.setValue(file.content);
        }
        
        // Hide welcome, show editor
        document.getElementById('editor-welcome')?.classList.remove('active');
        document.getElementById('monaco-editor-container').style.display = 'block';
    }
    
    closeTab(fileId) {
        const tab = document.querySelector(`.editor-tab[data-file="${fileId}"]`);
        const file = this.openFiles.get(fileId);
        
        if (file?.modified) {
            if (!confirm(`"${file.filename}" has unsaved changes. Close anyway?`)) {
                return;
            }
        }
        
        tab?.remove();
        this.openFiles.delete(fileId);
        
        // Switch to another file or welcome screen
        if (this.activeFile === fileId) {
            const remaining = document.querySelectorAll('.editor-tab');
            if (remaining.length > 0) {
                this.switchToFile(remaining[remaining.length - 1].dataset.file);
            } else {
                this.activeFile = null;
                document.getElementById('editor-welcome')?.classList.add('active');
                document.getElementById('monaco-editor-container').style.display = 'none';
            }
        }
    }
    
    async saveCurrentFile() {
        if (!this.activeFile || !this.editor) return;
        
        const file = this.openFiles.get(this.activeFile);
        if (!file) return;
        
        try {
            const content = this.editor.getValue();
            await citadelOSAPI.writeFile(file.path, content);
            
            file.content = content;
            file.modified = false;
            
            // Update tab indicator
            const tab = document.querySelector(`.editor-tab[data-file="${this.activeFile}"]`);
            if (tab) {
                tab.classList.remove('modified');
            }
            
            this.showNotification(`Saved ${file.filename}`, 'success');
        } catch (e) {
            this.showNotification(`Failed to save: ${e.message}`, 'error');
        }
    }
    
    newFile() {
        this.fileCounter++;
        const fileId = `new-${this.fileCounter}`;
        const filename = `Untitled-${this.fileCounter}.py`;
        
        this.openFiles.set(fileId, {
            path: null,
            filename,
            content: '',
            modified: false,
            isNew: true
        });
        
        // Create tab
        const tabsContainer = document.getElementById('editor-tabs');
        const tab = document.createElement('div');
        tab.className = 'editor-tab active modified';
        tab.dataset.file = fileId;
        tab.innerHTML = `
            <i class="fas fa-file"></i>
            <span>${filename}</span>
            <button class="tab-close" onclick="ide.closeTab('${fileId}')">
                <i class="fas fa-times"></i>
            </button>
        `;
        tab.addEventListener('click', (e) => {
            if (!e.target.closest('.tab-close')) {
                this.switchToFile(fileId);
            }
        });
        
        // Remove active from others
        document.querySelectorAll('.editor-tab').forEach(t => t.classList.remove('active'));
        
        tabsContainer.appendChild(tab);
        this.switchToFile(fileId);
        
        // Clear editor
        if (this.editor) {
            this.editor.setValue('');
            if (typeof monaco !== 'undefined' && this.editor.getModel()) {
                monaco.editor.setModelLanguage(this.editor.getModel(), 'python');
            }
        }
    }
    
    openFile() {
        // Trigger file input
        const input = document.createElement('input');
        input.type = 'file';
        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = (e) => {
                    this.openFileInEditor(file.name, e.target.result, null);
                };
                reader.readAsText(file);
            }
        };
        input.click();
    }
    
    openFolder() {
        // API-based folder opening
        alert('Open folder via API');
    }
    
    openRecent() {
        alert('Recent folders not yet implemented');
    }
    
    refreshExplorer() {
        this.loadWorkspace();
    }
    
    collapseAll() {
        document.querySelectorAll('.tree-node.expanded').forEach(node => {
            node.classList.remove('expanded');
        });
    }
    
    newFolder() {
        const name = prompt('New folder name:');
        if (name) {
            alert(`Create folder: ${name}`);
        }
    }
    
    performSearch(query) {
        const results = document.getElementById('search-results');
        if (!results || !query) {
            results.innerHTML = '';
            return;
        }
        
        results.innerHTML = '<div class="tree-loading"><i class="fas fa-spinner fa-spin"></i> Searching...</div>';
        
        // Simulate search
        setTimeout(() => {
            results.innerHTML = `<p style="padding: 12px; color: var(--starlight-dim)">Search results for "${query}" would appear here</p>`;
        }, 500);
    }
    
    applySettings() {
        if (!this.editor) return;
        
        const fontSize = parseInt(document.getElementById('setting-font-size')?.value) || 14;
        const tabSize = parseInt(document.getElementById('setting-tab-size')?.value) || 4;
        const wordWrap = document.getElementById('setting-word-wrap')?.value || 'on';
        const minimap = document.getElementById('setting-minimap')?.checked ?? true;
        
        this.editor.updateOptions({
            fontSize,
            tabSize,
            wordWrap,
            minimap: { enabled: minimap }
        });
    }
    
    startDebug() {
        this.showNotification('Debugger not yet implemented', 'warning');
    }
    
    commit() {
        const message = document.getElementById('git-message')?.value;
        if (!message) {
            this.showNotification('Please enter a commit message', 'warning');
            return;
        }
        
        this.showNotification('Git commit not yet implemented', 'warning');
    }
    
    newTerminal() {
        this.showNotification('New terminal instance not yet implemented', 'info');
    }
    
    splitTerminal() {
        this.showNotification('Terminal split not yet implemented', 'info');
    }
    
    killTerminal() {
        if (this.terminal) {
            this.terminal.clear();
            this.terminal.writeln('\x1b[1;32mTerminal restarted\x1b[0m');
            this.terminal.write('\r\n\x1b[1;36m$\x1b[0m ');
        }
    }
    
    showNotification(message, type = 'info') {
        // Use global notification if available
        if (typeof showNotification === 'function') {
            showNotification('IDE', message, type);
        } else {
            console.log(`[IDE] ${type}: ${message}`);
        }
    }
}

// Create global instance
const ide = new IDE();
