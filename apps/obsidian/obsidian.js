/**
 * CitadelOS Obsidian Vault
 * Markdown note management with graph visualization
 */

class ObsidianVault {
    constructor() {
        this.currentNote = null;
        this.currentPath = null;
        this.vaultPath = '/DATA/obsidian_vault';
        this.notes = new Map();
        this.unsaved = false;
        this.currentMode = 'preview';
        
        this.init();
    }
    
    init() {
        this.setupEventListeners();
        this.loadVault();
        this.setupMarked();
    }
    
    setupEventListeners() {
        // Navigation
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const view = btn.dataset.view;
                this.switchView(view);
                
                document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });
        
        // Editor
        const editor = document.getElementById('note-editor');
        editor?.addEventListener('input', () => {
            this.unsaved = true;
            this.updateUnsavedIndicator();
            this.updatePreview();
        });
        
        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                this.saveNote();
            }
        });
        
        // Search
        const searchInput = document.getElementById('vault-search');
        searchInput?.addEventListener('input', (e) => {
            this.searchNotes(e.target.value);
        });
    }
    
    setupMarked() {
        // Configure marked for Obsidian-style features
        marked.setOptions({
            gfm: true,
            breaks: true,
            headerIds: true,
            mangle: false,
            sanitize: false
        });
        
        // Custom renderer
        const renderer = new marked.Renderer();
        
        // Wiki links [[Note Name]]
        renderer.text = (text) => {
            // Handle wiki links
            return text.replace(/\[\[([^\]]+)\]\]/g, (match, link) => {
                const exists = this.noteExists(link);
                const className = exists ? 'wiki-link' : 'wiki-link unresolved';
                return `<a href="#note/${link}" class="${className}" onclick="vault.openNoteByName('${link}')">${link}</a>`;
            });
        };
        
        marked.use({ renderer });
    }
    
    async loadVault() {
        const fileTree = document.getElementById('file-tree');
        if (!fileTree) return;
        
        try {
            // Load real stored documents from the CitadelOS Alexandria API
            const resp = await citadelOSAPI.listVaultNotes();
            if (!resp) throw new Error('No documents');
            const docs = resp.documents || [];
            
            const data = docs.map(d => ({
                name: (d.title || d.id || 'note').replace(/\.md$/i, '') + '.md',
                type: 'file',
                path: '/' + (d.id || d.title || 'note')
            }));
            
            this.renderFileTree(data);
            this.extractAllNotes(data);
        } catch (e) {
            fileTree.innerHTML = `
                <div class="tree-loading">
                    <i class="fas fa-exclamation-circle" style="color: var(--error)"></i>
                    <span>Failed to load vault</span>
                </div>
            `;
        }
    }
    
    renderFileTree(items, level = 0) {
        const fileTree = document.getElementById('file-tree');
        if (!fileTree) return;
        
        if (!items || items.length === 0) {
            fileTree.innerHTML = `
                <div class="tree-loading">
                    <i class="fas fa-folder-open" style="color: var(--starlight-faint)"></i>
                    <span>Vault is empty</span>
                </div>
            `;
            return;
        }
        
        const render = (data, indent = 0) => {
            return data.map(item => {
                const padding = indent * 12 + 8;
                const isMd = item.name.endsWith('.md');
                const icon = item.type === 'directory' ? 'fa-folder' : 
                            isMd ? 'fa-markdown' : 'fa-file-alt';
                
                let html = `
                    <div class="tree-node ${item.type === 'directory' ? '' : ''}" 
                         data-path="${item.path}" 
                         data-type="${item.type}"
                         data-name="${item.name}"
                         style="padding-left: ${padding}px"
                         onclick="vault.handleNodeClick(this, event)">
                        <i class="fas ${item.type === 'directory' ? 'fa-chevron-right' : ''}"></i>
                        <i class="fas ${icon}"></i>
                        <span>${item.name}</span>
                    </div>
                `;
                
                if (item.type === 'directory' && item.children) {
                    html += `<div class="tree-children" style="display: none;">${render(item.children, indent + 1)}</div>`;
                }
                
                return html;
            }).join('');
        };
        
        fileTree.innerHTML = render(items);
    }
    
    extractAllNotes(items) {
        items.forEach(item => {
            if (item.type === 'file' && item.name.endsWith('.md')) {
                this.notes.set(item.name.replace('.md', ''), item.path);
            } else if (item.type === 'directory' && item.children) {
                this.extractAllNotes(item.children);
            }
        });
    }
    
    noteExists(name) {
        return this.notes.has(name);
    }
    
    handleNodeClick(node, event) {
        event.stopPropagation();
        
        const type = node.dataset.type;
        const path = node.dataset.path;
        const name = node.dataset.name;
        
        if (type === 'directory') {
            node.classList.toggle('expanded');
            const icon = node.querySelector('.fa-chevron-right, .fa-chevron-down');
            if (icon) {
                icon.classList.toggle('fa-chevron-right');
                icon.classList.toggle('fa-chevron-down');
            }
            
            const children = node.nextElementSibling;
            if (children) {
                children.style.display = children.style.display === 'none' ? 'block' : 'none';
            }
        } else if (name.endsWith('.md')) {
            this.openNote(path, name);
        }
        
        // Update selection
        document.querySelectorAll('.tree-node').forEach(n => n.classList.remove('selected'));
        node.classList.add('selected');
    }
    
    async openNote(path, name) {
        this.currentPath = path;
        this.currentNote = name;
        
        try {
            const content = await citadelOSAPI.getVaultNote(path);
            
            const editor = document.getElementById('note-editor');
            const breadcrumb = document.getElementById('breadcrumb');
            
            if (editor) editor.value = content;
            if (breadcrumb) breadcrumb.textContent = name;
            
            this.unsaved = false;
            this.updateUnsavedIndicator();
            this.updatePreview();
            this.extractMetadata(content);
            this.updateOutline(content);
        } catch (e) {
            console.error('Failed to open note:', e);
        }
    }
    
    async openNoteByName(name) {
        const path = this.notes.get(name);
        if (path) {
            await this.openNote(path, name + '.md');
        }
    }
    
    updatePreview() {
        const editor = document.getElementById('note-editor');
        const preview = document.getElementById('markdown-preview');
        if (!editor || !preview) return;
        
        const content = editor.value;
        
        if (!content.trim()) {
            preview.innerHTML = `
                <div class="preview-placeholder">
                    <i class="fas fa-file-alt"></i>
                    <h3>Start writing...</h3>
                </div>
            `;
            return;
        }
        
        // Render markdown
        let html = marked.parse(content);
        
        // Handle hashtags
        html = html.replace(/#(\w+)/g, '<span class="tag">#$1</span>');
        
        preview.innerHTML = html;
        
        // Render math with KaTeX
        if (typeof renderMathInElement !== 'undefined') {
            renderMathInElement(preview, {
                delimiters: [
                    {left: '$$', right: '$$', display: true},
                    {left: '$', right: '$', display: false}
                ]
            });
        }
    }
    
    extractMetadata(content) {
        // Extract tags
        const tags = [...content.matchAll(/#(\w+)/g)].map(m => m[1]);
        this.renderTags(tags);
        
        // Extract backlinks
        const links = [...content.matchAll(/\[\[([^\]]+)\]\]/g)].map(m => m[1]);
        this.renderBacklinks(links);
    }
    
    renderTags(tags) {
        const container = document.getElementById('note-tags');
        if (!container) return;
        
        if (tags.length === 0) {
            container.innerHTML = '<p class="empty-text">No tags in this note</p>';
            return;
        }
        
        const uniqueTags = [...new Set(tags)];
        container.innerHTML = uniqueTags.map(tag => `
            <span class="tag" onclick="vault.searchByTag('${tag}')">#${tag}</span>
        `).join('');
    }
    
    renderBacklinks(links) {
        const container = document.getElementById('backlinks-list');
        const count = document.getElementById('backlinks-count');
        
        if (count) count.textContent = links.length;
        
        if (!container) return;
        
        if (links.length === 0) {
            container.innerHTML = '<p class="empty-text">No links to other notes</p>';
            return;
        }
        
        container.innerHTML = links.map(link => `
            <div class="backlink-item" onclick="vault.openNoteByName('${link}')">
                <i class="fas fa-file-alt"></i>
                <span>${link}</span>
            </div>
        `).join('');
    }
    
    updateOutline(content) {
        const container = document.getElementById('outline-list');
        if (!container) return;
        
        const headings = content.match(/^#{1,6}\s+.+$/gm) || [];
        
        if (headings.length === 0) {
            container.innerHTML = '<p class="empty-text">No headings found</p>';
            return;
        }
        
        container.innerHTML = headings.map(heading => {
            const level = heading.match(/^#+/)[0].length;
            const text = heading.replace(/^#+\s+/, '');
            return `
                <div class="outline-item level-${level}" onclick="vault.scrollToHeading('${text}')">
                    ${text}
                </div>
            `;
        }).join('');
    }
    
    scrollToHeading(text) {
        // Find heading in preview and scroll to it
        const preview = document.getElementById('markdown-preview');
        if (!preview) return;
        
        const headings = preview.querySelectorAll('h1, h2, h3, h4, h5, h6');
        headings.forEach(h => {
            if (h.textContent.trim() === text.trim()) {
                h.scrollIntoView({ behavior: 'smooth' });
            }
        });
    }
    
    async saveNote() {
        if (!this.currentPath || !this.unsaved) return;
        
        const editor = document.getElementById('note-editor');
        if (!editor) return;
        
        try {
            await citadelOSAPI.saveVaultNote(this.currentPath, editor.value);
            
            this.unsaved = false;
            this.updateUnsavedIndicator();
            this.showNotification('Note saved', 'success');
        } catch (e) {
            this.showNotification('Failed to save: ' + e.message, 'error');
        }
    }
    
    newNote() {
        const name = prompt('Note name:');
        if (!name) return;
        
        const path = `${this.vaultPath}/${name}.md`;
        this.currentPath = path;
        this.currentNote = `${name}.md`;
        
        const editor = document.getElementById('note-editor');
        const breadcrumb = document.getElementById('breadcrumb');
        
        if (editor) editor.value = `# ${name}\n\n`;
        if (breadcrumb) breadcrumb.textContent = `${name}.md`;
        
        this.unsaved = true;
        this.updateUnsavedIndicator();
        this.updatePreview();
        
        // Add to tree
        this.refreshVault();
    }
    
    newFolder() {
        const name = prompt('Folder name:');
        if (name) {
            this.showNotification('Create folder: ' + name, 'info');
        }
    }
    
    renameNote() {
        if (!this.currentNote) {
            this.showNotification('No note selected', 'warning');
            return;
        }
        
        const newName = prompt('New name:', this.currentNote);
        if (newName && newName !== this.currentNote) {
            this.showNotification('Rename to: ' + newName, 'info');
        }
    }
    
    deleteNote() {
        if (!this.currentNote) {
            this.showNotification('No note selected', 'warning');
            return;
        }
        
        if (confirm(`Delete "${this.currentNote}"?`)) {
            this.showNotification('Note deleted', 'success');
            this.currentNote = null;
            this.currentPath = null;
            
            const editor = document.getElementById('note-editor');
            const breadcrumb = document.getElementById('breadcrumb');
            const preview = document.getElementById('markdown-preview');
            
            if (editor) editor.value = '';
            if (breadcrumb) breadcrumb.textContent = 'Untitled.md';
            if (preview) {
                preview.innerHTML = `
                    <div class="preview-placeholder">
                        <i class="fas fa-file-alt"></i>
                        <h3>Select a note to preview</h3>
                    </div>
                `;
            }
            
            this.refreshVault();
        }
    }
    
    refreshVault() {
        this.loadVault();
    }
    
    collapseAll() {
        document.querySelectorAll('.tree-children').forEach(el => {
            el.style.display = 'none';
        });
        document.querySelectorAll('.fa-chevron-down').forEach(el => {
            el.classList.remove('fa-chevron-down');
            el.classList.add('fa-chevron-right');
        });
    }
    
    setMode(mode) {
        this.currentMode = mode;
        
        const container = document.getElementById('editor-container');
        if (container) {
            container.dataset.mode = mode;
        }
        
        document.querySelectorAll('.toolbar-center .toolbar-btn').forEach(btn => {
            btn.classList.remove('active');
        });
        document.querySelector(`.toolbar-btn[data-mode="${mode}"]`)?.classList.add('active');
    }
    
    switchView(view) {
        document.querySelectorAll('.vault-panel').forEach(p => p.classList.remove('active'));
        document.getElementById(`panel-${view}`)?.classList.add('active');
    }
    
    searchNotes(query) {
        if (!query) {
            document.querySelectorAll('.tree-node').forEach(node => {
                node.style.display = 'flex';
            });
            return;
        }
        
        const lowerQuery = query.toLowerCase();
        document.querySelectorAll('.tree-node').forEach(node => {
            const name = node.dataset.name?.toLowerCase() || '';
            node.style.display = name.includes(lowerQuery) ? 'flex' : 'none';
        });
    }
    
    searchByTag(tag) {
        document.getElementById('vault-search').value = `#${tag}`;
        this.searchNotes(`#${tag}`);
    }
    
    updateUnsavedIndicator() {
        const indicator = document.getElementById('unsaved-indicator');
        if (indicator) {
            indicator.style.display = this.unsaved ? 'inline' : 'none';
        }
    }
    
    showNotification(message, type = 'info') {
        if (typeof showNotification === 'function') {
            showNotification('Vault', message, type);
        } else {
            console.log(`[Vault] ${type}: ${message}`);
        }
    }
}

// Create global instance
const vault = new ObsidianVault();
