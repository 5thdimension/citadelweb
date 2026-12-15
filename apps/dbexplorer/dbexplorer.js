// The Cortex gate is Pole C on :8000 — WebOS user entrypoint is on :9000.
// API calls must target the Cortex origin (cross-origin by design; gate uses Bearer auth + CORS).
// GATE_ORIGIN is already declared by citadelos-api.js (loaded first).
window.IAC_API_ORIGIN = window.IAC_API_ORIGIN || (typeof GATE_ORIGIN !== 'undefined' ? GATE_ORIGIN : 'http://127.0.0.1:9000');

/**
 * CitadelOS Database Explorer
 * SQLite database exploration with WASM support
 */

class DatabaseExplorer {
    constructor() {
        this.currentDb = null;
        this.currentTable = null;
        this.databases = new Map();
        this.tabs = new Map();
        this.activeTab = 'query1';
        this.tabCounter = 1;
        
        this.init();
    }
    
    init() {
        this.setupEventListeners();
        this.loadInitialDatabases();
        this.updateLineNumbers();
    }
    
    setupEventListeners() {
        // Database selector
        document.getElementById('db-selector')?.addEventListener('change', (e) => {
            this.loadDatabase(e.target.value);
        });
        
        // Query input
        const queryInput = document.getElementById('query-input');
        queryInput?.addEventListener('input', () => this.updateLineNumbers());
        queryInput?.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.key === 'Enter') {
                this.executeQuery();
            }
            if (e.key === 'Tab') {
                e.preventDefault();
                this.insertTab();
            }
        });
        
        // Result tabs
        document.querySelectorAll('.result-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                this.switchResultTab(tab.dataset.result);
            });
        });
        
        // Editor tabs
        document.getElementById('editor-tabs')?.addEventListener('click', (e) => {
            const tab = e.target.closest('.editor-tab');
            if (tab && !e.target.closest('.tab-close')) {
                this.switchTab(tab.dataset.tab);
            }
        });
    }
    
    async loadInitialDatabases() {
        try {
            const response = await citadelOSAPI.listDatabases();
            if (response && response.databases) {
                this.updateDatabaseList(response.databases);
            }
        } catch (e) {
            this.log('Failed to load database list: ' + e.message, 'error');
        }
    }
    
    updateDatabaseList(databases) {
        const selector = document.getElementById('db-selector');
        if (!selector) return;
        
        // Keep the first option
        const firstOption = selector.options[0];
        selector.innerHTML = '';
        selector.appendChild(firstOption);
        
        databases.forEach(db => {
            const option = document.createElement('option');
            option.value = db.name;
            option.textContent = `${db.name} (${db.description || db.name.split('.')[0]})`;
            selector.appendChild(option);
        });
    }
    
    async refreshDatabases() {
        this.log('Refreshing database list...', 'info');
        await this.loadInitialDatabases();
        this.log('Database list refreshed', 'success');
    }
    
    async loadDatabase(dbName) {
        if (!dbName) return;
        
        this.currentDb = dbName;
        this.log(`Loading database: ${dbName}...`, 'info');
        
        try {
            // Load tables for this database
            const tables = await citadelOSAPI.listTables(dbName);
            this.renderDatabaseTree(dbName, tables);
            this.log(`Database ${dbName} loaded with ${tables.length} tables`, 'success');
        } catch (e) {
            this.log(`Failed to load database ${dbName}: ${e.message}`, 'error');
        }
    }
    
    renderDatabaseTree(dbName, tables) {
        const tree = document.getElementById('db-tree');
        if (!tree) return;
        
        tree.innerHTML = `
            <div class="tree-node active" onclick="dbExplorer.toggleNode(this)">
                <i class="fas fa-chevron-down"></i>
                <i class="fas fa-database" style="color: var(--phi-gold)"></i>
                <span>${dbName}</span>
            </div>
            <div class="tree-children">
                ${tables.map(table => `
                    <div class="tree-node" onclick="dbExplorer.loadTableSchema('${dbName}', '${table.name}', this)">
                        <i class="fas fa-table node-icon-table"></i>
                        <span>${table.name}</span>
                    </div>
                `).join('')}
            </div>
        `;
    }
    
    toggleNode(node) {
        const icon = node.querySelector('.fa-chevron-down, .fa-chevron-right');
        const children = node.nextElementSibling;
        
        if (children) {
            children.style.display = children.style.display === 'none' ? 'block' : 'none';
            if (icon) {
                icon.classList.toggle('fa-chevron-down');
                icon.classList.toggle('fa-chevron-right');
            }
        }
    }
    
    async loadTableSchema(dbName, tableName, nodeElement) {
        this.currentTable = tableName;
        
        // Update active state
        document.querySelectorAll('.tree-node').forEach(n => n.classList.remove('active'));
        nodeElement.classList.add('active');
        
        try {
            const schema = await citadelOSAPI.getTableSchema(dbName, tableName);
            this.renderProperties(schema);
            
            // Auto-generate SELECT query
            const query = `SELECT * FROM ${tableName} LIMIT 100;`;
            this.setQuery(query);
            
            this.log(`Loaded schema for ${tableName}`, 'success');
        } catch (e) {
            this.log(`Failed to load schema: ${e.message}`, 'error');
        }
    }
    
    renderProperties(schema) {
        const container = document.getElementById('properties-content');
        if (!container) return;
        
        container.innerHTML = `
            <div class="property-group">
                <h4>Table Info</h4>
                <div class="property-item">
                    <span class="property-label">Name</span>
                    <span class="property-value">${schema.name}</span>
                </div>
                <div class="property-item">
                    <span class="property-label">Columns</span>
                    <span class="property-value">${schema.columns?.length || 0}</span>
                </div>
            </div>
            
            <div class="property-group">
                <h4>Columns</h4>
                ${schema.columns?.map(col => `
                    <div class="property-item">
                        <span class="property-label">${col.name}</span>
                        <span class="property-value">${col.type}</span>
                    </div>
                `).join('') || '<p>No columns found</p>'}
            </div>
        `;
    }
    
    updateLineNumbers() {
        const input = document.getElementById('query-input');
        const lineNumbers = document.getElementById('line-numbers');
        if (!input || !lineNumbers) return;
        
        const lines = input.value.split('\n').length;
        lineNumbers.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
    }
    
    insertTab() {
        const input = document.getElementById('query-input');
        if (!input) return;
        
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const value = input.value;
        
        input.value = value.substring(0, start) + '    ' + value.substring(end);
        input.selectionStart = input.selectionEnd = start + 4;
    }
    
    async executeQuery() {
        if (!this.currentDb) {
            this.log('Please select a database first', 'warning');
            return;
        }
        
        const query = document.getElementById('query-input')?.value.trim();
        if (!query) {
            this.log('Please enter a query', 'warning');
            return;
        }
        
        this.log('Executing query...', 'info');
        
        try {
            const startTime = performance.now();
            const results = await citadelOSAPI.queryDatabase(this.currentDb, query);
            const duration = (performance.now() - startTime).toFixed(2);
            
            this.renderResults(results, duration);
            this.log(`Query executed in ${duration}ms`, 'success');
        } catch (e) {
            this.log(`Query failed: ${e.message}`, 'error');
            this.showError(e.message);
        }
    }
    
    renderResults(results, duration) {
        // Grid view
        this.renderGridResults(results);
        
        // JSON view
        this.renderJSONResults(results);
        
        // Update info
        const info = document.getElementById('results-info');
        if (info) {
            const rowCount = Array.isArray(results) ? results.length : 0;
            info.textContent = `${rowCount} rows in ${duration}ms`;
        }
    }
    
    renderGridResults(results) {
        const table = document.getElementById('results-table');
        if (!table) return;
        
        if (!Array.isArray(results) || results.length === 0) {
            table.innerHTML = `
                <thead><tr><th>No results</th></tr></thead>
                <tbody>
                    <tr>
                        <td class="empty-cell">
                            <i class="fas fa-inbox"></i>
                            <p>Query returned no results</p>
                        </td>
                    </tr>
                </tbody>
            `;
            return;
        }
        
        const columns = Object.keys(results[0]);
        
        table.innerHTML = `
            <thead>
                <tr>
                    ${columns.map(col => `<th>${col}</th>`).join('')}
                </tr>
            </thead>
            <tbody>
                ${results.map(row => `
                    <tr>
                        ${columns.map(col => {
                            const val = row[col];
                            let display = val === null ? 'NULL' : 
                                         typeof val === 'object' ? JSON.stringify(val) : 
                                         String(val);
                            return `<td title="${display}">${display}</td>`;
                        }).join('')}
                    </tr>
                `).join('')}
            </tbody>
        `;
    }
    
    renderJSONResults(results) {
        const viewer = document.getElementById('json-viewer');
        if (!viewer) return;
        
        viewer.innerHTML = `<code>${JSON.stringify(results, null, 2)}</code>`;
    }
    
    showError(message) {
        const table = document.getElementById('results-table');
        if (table) {
            table.innerHTML = `
                <thead><tr><th>Error</th></tr></thead>
                <tbody>
                    <tr>
                        <td class="empty-cell" style="color: var(--error)">
                            <i class="fas fa-exclamation-circle"></i>
                            <p>${message}</p>
                        </td>
                    </tr>
                </tbody>
            `;
        }
    }
    
    formatQuery() {
        const input = document.getElementById('query-input');
        if (!input) return;
        
        let query = input.value;
        
        // Simple formatting
        query = query
            .replace(/\s+/g, ' ')
            .replace(/\s*,\s*/g, ', ')
            .replace(/\s*\(\s*/g, ' (')
            .replace(/\s*\)\s*/g, ') ')
            .replace(/\bSELECT\b/gi, '\nSELECT')
            .replace(/\bFROM\b/gi, '\nFROM')
            .replace(/\bWHERE\b/gi, '\nWHERE')
            .replace(/\bGROUP\s+BY\b/gi, '\nGROUP BY')
            .replace(/\bORDER\s+BY\b/gi, '\nORDER BY')
            .replace(/\bLIMIT\b/gi, '\nLIMIT')
            .replace(/\bJOIN\b/gi, '\nJOIN')
            .replace(/\bLEFT\s+JOIN\b/gi, '\nLEFT JOIN')
            .replace(/\bINNER\s+JOIN\b/gi, '\nINNER JOIN')
            .replace(/\bAND\b/gi, '\n  AND')
            .replace(/\bOR\b/gi, '\n  OR')
            .trim();
        
        input.value = query;
        this.updateLineNumbers();
        this.log('Query formatted', 'success');
    }
    
    clearQuery() {
        const input = document.getElementById('query-input');
        if (input) {
            input.value = '';
            this.updateLineNumbers();
        }
    }
    
    setQuery(query) {
        const input = document.getElementById('query-input');
        if (input) {
            input.value = query;
            this.updateLineNumbers();
        }
    }
    
    newQuery() {
        this.clearQuery();
        document.getElementById('query-input')?.focus();
    }
    
    saveQuery() {
        const query = document.getElementById('query-input')?.value;
        if (!query) return;
        
        const name = prompt('Save query as:');
        if (name) {
            const saved = JSON.parse(localStorage.getItem('citadelos_saved_queries') || '[]');
            saved.push({ name, query, timestamp: Date.now() });
            localStorage.setItem('citadelos_saved_queries', JSON.stringify(saved));
            this.log(`Query saved as "${name}"`, 'success');
        }
    }
    
    loadQuery() {
        const saved = JSON.parse(localStorage.getItem('citadelos_saved_queries') || '[]');
        if (saved.length === 0) {
            this.log('No saved queries found', 'warning');
            return;
        }
        
        const options = saved.map((q, i) => `${i + 1}. ${q.name}`).join('\n');
        const choice = prompt(`Select query:\n${options}\n\nEnter number:`);
        
        if (choice) {
            const index = parseInt(choice) - 1;
            if (saved[index]) {
                this.setQuery(saved[index].query);
                this.log(`Loaded query: ${saved[index].name}`, 'success');
            }
        }
    }
    
    newTab() {
        this.tabCounter++;
        const tabId = `query${this.tabCounter}`;
        
        const tabsContainer = document.getElementById('editor-tabs');
        const newTab = document.createElement('div');
        newTab.className = 'editor-tab';
        newTab.dataset.tab = tabId;
        newTab.innerHTML = `
            <i class="fas fa-file-code"></i>
            <span>Query ${this.tabCounter}</span>
            <button class="tab-close" onclick="dbExplorer.closeTab('${tabId}')">
                <i class="fas fa-times"></i>
            </button>
        `;
        
        // Insert before the add button
        const addBtn = tabsContainer.querySelector('.tab-add');
        tabsContainer.insertBefore(newTab, addBtn);
        
        this.tabs.set(tabId, { query: '' });
        this.switchTab(tabId);
    }
    
    closeTab(tabId) {
        const tabs = document.querySelectorAll('.editor-tab');
        if (tabs.length <= 1) {
            this.log('Cannot close the last tab', 'warning');
            return;
        }
        
        const tab = document.querySelector(`.editor-tab[data-tab="${tabId}"]`);
        if (tab) {
            // If closing active tab, switch to another
            if (tabId === this.activeTab) {
                const nextTab = tab.nextElementSibling?.classList.contains('tab-add') 
                    ? tab.previousElementSibling 
                    : tab.nextElementSibling;
                if (nextTab && !nextTab.classList.contains('tab-add')) {
                    this.switchTab(nextTab.dataset.tab);
                }
            }
            
            tab.remove();
            this.tabs.delete(tabId);
        }
    }
    
    switchTab(tabId) {
        // Save current tab content
        if (this.activeTab) {
            const currentQuery = document.getElementById('query-input')?.value;
            this.tabs.set(this.activeTab, { query: currentQuery });
        }
        
        // Update UI
        document.querySelectorAll('.editor-tab').forEach(t => t.classList.remove('active'));
        document.querySelector(`.editor-tab[data-tab="${tabId}"]`)?.classList.add('active');
        
        // Load tab content
        const tabData = this.tabs.get(tabId) || { query: '' };
        this.setQuery(tabData.query);
        
        this.activeTab = tabId;
    }
    
    switchResultTab(tabName) {
        document.querySelectorAll('.result-tab').forEach(t => t.classList.remove('active'));
        document.querySelector(`.result-tab[data-result="${tabName}"]`)?.classList.add('active');
        
        document.querySelectorAll('.result-panel').forEach(p => p.classList.remove('active'));
        document.getElementById(`${tabName}-panel`)?.classList.add('active');
    }
    
    async exportResults(format) {
        const results = await this.getCurrentResults();
        if (!results || results.length === 0) {
            this.log('No results to export', 'warning');
            return;
        }
        
        let content, filename, mimeType;
        
        if (format === 'csv') {
            const columns = Object.keys(results[0]);
            const csv = [
                columns.join(','),
                ...results.map(row => columns.map(col => {
                    const val = row[col];
                    if (val === null) return '';
                    const str = String(val).replace(/"/g, '""');
                    return str.includes(',') ? `"${str}"` : str;
                }).join(','))
            ].join('\n');
            
            content = csv;
            filename = `query_results_${Date.now()}.csv`;
            mimeType = 'text/csv';
        } else {
            content = JSON.stringify(results, null, 2);
            filename = `query_results_${Date.now()}.json`;
            mimeType = 'application/json';
        }
        
        // Download
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        this.log(`Results exported as ${filename}`, 'success');
    }
    
    async exportDatabase() {
        if (!this.currentDb) {
            this.log('Please select a database first', 'warning');
            return;
        }
        
        this.log(`Exporting table listing for ${this.currentDb}...`, 'info');
        try {
            const ep = this.currentDb === 'alexandria' ? '/api/webos/alexandria/tables' : '/api/webos/database/tables';
            const res = await fetch(ep);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            const payload = {
                database: this.currentDb,
                exported_at: new Date().toISOString(),
                source: 'CitadelOS Cortex :8000',
                table_count: (data.tables || []).length,
                tables: data.tables || []
            };
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${this.currentDb}-tables.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            this.log(`Database ${this.currentDb} table listing exported`, 'success');
        } catch (e) {
            this.log('Export failed: ' + e.message, 'error');
        }
    }
    
    async getCurrentResults() {
        // Get results from the JSON panel
        const viewer = document.getElementById('json-viewer');
        if (!viewer) return null;
        
        try {
            const code = viewer.querySelector('code')?.textContent;
            return code ? JSON.parse(code) : null;
        } catch (e) {
            return null;
        }
    }
    
    log(message, type = 'info') {
        const container = document.getElementById('logs-container');
        if (!container) return;
        
        const entry = document.createElement('div');
        entry.className = `log-entry ${type}`;
        entry.innerHTML = `
            <span class="log-time">${new Date().toLocaleTimeString()}</span>
            <span class="log-message">${message}</span>
        `;
        
        container.appendChild(entry);
        container.scrollTop = container.scrollHeight;
        
        // Limit log entries
        while (container.children.length > 100) {
            container.removeChild(container.firstChild);
        }
    }
}

// Create global instance
const dbExplorer = new DatabaseExplorer();
