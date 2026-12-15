/**
 * CitadelOS GraphQL Playground
 * Interactive GraphQL query interface
 */

class GraphQLPlayground {
    constructor() {
        this.history = JSON.parse(localStorage.getItem('citadelos_graphql_history') || '[]');
        this.schema = null;
        
        this.init();
    }
    
    init() {
        this.setupEventListeners();
        this.updateLineNumbers();
        this.renderHistory();
        this.loadSchema();
    }
    
    setupEventListeners() {
        // Query input
        const queryInput = document.getElementById('query-input');
        queryInput?.addEventListener('input', () => this.updateLineNumbers());
        queryInput?.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.key === 'Enter') {
                this.executeQuery();
            }
            if (e.key === 'Tab') {
                e.preventDefault();
                this.insertTab('query-input');
            }
        });
        
        // Variables input
        const varsInput = document.getElementById('variables-input');
        varsInput?.addEventListener('input', () => this.updateVarsLineNumbers());
        varsInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Tab') {
                e.preventDefault();
                this.insertTab('variables-input');
            }
        });
    }
    
    updateLineNumbers() {
        const input = document.getElementById('query-input');
        const lineNumbers = document.getElementById('query-line-numbers');
        if (!input || !lineNumbers) return;
        
        const lines = input.value.split('\n').length;
        lineNumbers.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
    }
    
    updateVarsLineNumbers() {
        const input = document.getElementById('variables-input');
        const lineNumbers = document.getElementById('vars-line-numbers');
        if (!input || !lineNumbers) return;
        
        const lines = input.value.split('\n').length;
        lineNumbers.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
    }
    
    insertTab(inputId) {
        const input = document.getElementById(inputId);
        if (!input) return;
        
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const value = input.value;
        
        input.value = value.substring(0, start) + '  ' + value.substring(end);
        input.selectionStart = input.selectionEnd = start + 2;
    }
    
    async loadSchema() {
        const docsContent = document.getElementById('docs-content');
        if (!docsContent) return;
        
        try {
            // Fetch schema via introspection
            const introspectionQuery = `
                query IntrospectionQuery {
                    __schema {
                        queryType { name }
                        mutationType { name }
                        subscriptionType { name }
                        types {
                            name
                            kind
                            description
                            fields {
                                name
                                type { name }
                                description
                            }
                        }
                    }
                }
            `;
            
            const result = await citadelOSAPI.graphql(introspectionQuery);
            this.schema = result.__schema;
            this.renderSchema(this.schema);
        } catch (e) {
            docsContent.innerHTML = `
                <div class="docs-loading">
                    <i class="fas fa-exclamation-circle" style="color: var(--error)"></i>
                    <span>Failed to load schema: ${e.message}</span>
                </div>
            `;
        }
    }
    
    renderSchema(schema) {
        const docsContent = document.getElementById('docs-content');
        if (!docsContent || !schema) return;
        
        // Filter out introspection types
        const types = schema.types.filter(t => !t.name.startsWith('__'));
        
        // Group by kind
        const scalars = types.filter(t => t.kind === 'SCALAR');
        const objects = types.filter(t => t.kind === 'OBJECT');
        const enums = types.filter(t => t.kind === 'ENUM');
        const inputs = types.filter(t => t.kind === 'INPUT_OBJECT');
        
        docsContent.innerHTML = `
            <div class="docs-root">
                ${schema.queryType ? `
                    <div class="docs-query-type">
                        <h3>Query Root</h3>
                        <div class="docs-type-name">${schema.queryType.name}</div>
                    </div>
                ` : ''}
                
                ${objects.length > 0 ? `
                    <div class="docs-section">
                        <h4>Types (${objects.length})</h4>
                        ${objects.map(t => this.renderType(t)).join('')}
                    </div>
                ` : ''}
                
                ${inputs.length > 0 ? `
                    <div class="docs-section">
                        <h4>Input Types (${inputs.length})</h4>
                        ${inputs.map(t => this.renderType(t)).join('')}
                    </div>
                ` : ''}
                
                ${enums.length > 0 ? `
                    <div class="docs-section">
                        <h4>Enums (${enums.length})</h4>
                        ${enums.map(t => this.renderType(t)).join('')}
                    </div>
                ` : ''}
                
                ${scalars.length > 0 ? `
                    <div class="docs-section">
                        <h4>Scalars (${scalars.length})</h4>
                        ${scalars.map(t => `
                            <div class="docs-type">
                                <div class="docs-type-name">${t.name}</div>
                            </div>
                        `).join('')}
                    </div>
                ` : ''}
            </div>
        `;
    }
    
    renderType(type) {
        return `
            <div class="docs-type">
                <div class="docs-type-name">${type.name}</div>
                <div class="docs-type-kind">${type.kind.toLowerCase()}</div>
                ${type.description ? `<div class="docs-type-desc">${type.description}</div>` : ''}
                ${type.fields ? `
                    <div class="docs-fields">
                        ${type.fields.map(f => `
                            <div class="docs-field">
                                <span class="docs-field-name">${f.name}</span>
                                <span class="docs-field-type">: ${f.type?.name || 'Unknown'}</span>
                            </div>
                        `).join('')}
                    </div>
                ` : ''}
            </div>
        `;
    }
    
    async executeQuery() {
        const query = document.getElementById('query-input')?.value.trim();
        if (!query) {
            this.showResult({ error: 'Please enter a query' }, 'error');
            return;
        }
        
        let variables = {};
        const varsInput = document.getElementById('variables-input')?.value.trim();
        if (varsInput) {
            try {
                variables = JSON.parse(varsInput);
            } catch (e) {
                this.showResult({ error: 'Invalid JSON in variables: ' + e.message }, 'error');
                return;
            }
        }
        
        this.updateStatus('loading');
        
        try {
            const startTime = performance.now();
            const result = await citadelOSAPI.graphql(query, variables);
            const duration = performance.now() - startTime;
            
            this.showResult(result, 'success', duration);
            this.addToHistory(query, duration);
        } catch (e) {
            this.showResult({ error: e.message }, 'error');
        }
    }
    
    showResult(result, status, duration = 0) {
        const output = document.getElementById('result-output');
        if (!output) return;
        
        // Format JSON with syntax highlighting
        const json = JSON.stringify(result, null, 2);
        output.innerHTML = `<code>${this.highlightJSON(json)}</code>`;
        
        // Update status
        this.updateStatus(status, duration, json.length);
    }
    
    highlightJSON(json) {
        return json
            .replace(/"(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?/g, (match) => {
                let cls = 'json-string';
                if (/:$/.test(match)) {
                    cls = 'json-key';
                }
                return `<span class="${cls}">${match}</span>`;
            })
            .replace(/\b(true|false|null)\b/g, '<span class="json-boolean">$1</span>')
            .replace(/\b(\d+\.?\d*)\b/g, '<span class="json-number">$1</span>');
    }
    
    updateStatus(status, duration = 0, size = 0) {
        const badge = document.getElementById('status-badge');
        const timeEl = document.getElementById('response-time');
        const sizeEl = document.getElementById('response-size');
        
        if (badge) {
            badge.className = `status-badge ${status}`;
            badge.textContent = status === 'success' ? '200 OK' : status === 'loading' ? 'Loading...' : 'Error';
        }
        
        if (timeEl) {
            timeEl.textContent = duration > 0 ? `${duration.toFixed(1)}ms` : '';
        }
        
        if (sizeEl) {
            sizeEl.textContent = size > 0 ? `${(size / 1024).toFixed(2)}KB` : '';
        }
    }
    
    prettify() {
        const input = document.getElementById('query-input');
        if (!input) return;
        
        try {
            const query = input.value;
            // Simple prettification
            const prettified = this.prettifyGraphQL(query);
            input.value = prettified;
            this.updateLineNumbers();
        } catch (e) {
            console.error('Prettify error:', e);
        }
    }
    
    prettifyGraphQL(query) {
        // Basic GraphQL prettification
        let formatted = query
            .replace(/\s+/g, ' ')
            .replace(/\s*\{\s*/g, ' {\n  ')
            .replace(/\s*\}\s*/g, '\n}\n')
            .replace(/\s*,\s*/g, ', ')
            .replace(/\s*:\s*/g, ': ')
            .replace(/\(\s*/g, '(')
            .replace(/\s*\)/g, ')');
        
        // Add indentation
        let indent = 0;
        const lines = formatted.split('\n');
        const result = [];
        
        for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.includes('}')) indent = Math.max(0, indent - 1);
            result.push('  '.repeat(indent) + trimmed);
            if (trimmed.includes('{')) indent++;
        }
        
        return result.join('\n').trim();
    }
    
    copyQuery() {
        const query = document.getElementById('query-input')?.value;
        if (query) {
            navigator.clipboard.writeText(query);
            this.showNotification('Query copied to clipboard', 'success');
        }
    }
    
    clearQuery() {
        const input = document.getElementById('query-input');
        if (input) {
            input.value = '';
            this.updateLineNumbers();
        }
    }
    
    copyResult() {
        const output = document.getElementById('result-output');
        if (output) {
            const text = output.textContent;
            navigator.clipboard.writeText(text);
            this.showNotification('Result copied to clipboard', 'success');
        }
    }
    
    downloadResult() {
        const output = document.getElementById('result-output');
        if (!output) return;
        
        const text = output.textContent;
        const blob = new Blob([text], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `graphql-result-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        this.showNotification('Result downloaded', 'success');
    }
    
    toggleVariables() {
        const editor = document.getElementById('variables-editor');
        const chevron = document.getElementById('variables-chevron');
        
        if (editor && chevron) {
            editor.classList.toggle('collapsed');
            chevron.classList.toggle('collapsed');
        }
    }
    
    showDocs() {
        document.getElementById('docs-panel')?.classList.add('visible');
        document.getElementById('history-panel')?.classList.remove('visible');
    }
    
    hideDocs() {
        document.getElementById('docs-panel')?.classList.remove('visible');
    }
    
    showHistory() {
        document.getElementById('history-panel')?.classList.add('visible');
        document.getElementById('docs-panel')?.classList.remove('visible');
    }
    
    hideHistory() {
        document.getElementById('history-panel')?.classList.remove('visible');
    }
    
    addToHistory(query, duration) {
        const item = {
            query: query.substring(0, 100) + (query.length > 100 ? '...' : ''),
            fullQuery: query,
            duration: Math.round(duration),
            timestamp: Date.now()
        };
        
        // Add to beginning, keep max 50
        this.history.unshift(item);
        if (this.history.length > 50) {
            this.history = this.history.slice(0, 50);
        }
        
        localStorage.setItem('citadelos_graphql_history', JSON.stringify(this.history));
        this.renderHistory();
    }
    
    renderHistory() {
        const container = document.getElementById('history-content');
        if (!container) return;
        
        if (this.history.length === 0) {
            container.innerHTML = `
                <div class="history-empty">
                    <i class="fas fa-history"></i>
                    <p>No queries yet</p>
                </div>
            `;
            return;
        }
        
        container.innerHTML = this.history.map((item, i) => `
            <div class="history-item" onclick="graphql.loadHistoryItem(${i})">
                <div class="history-item-query">${this.escapeHtml(item.query)}</div>
                <div class="history-item-meta">
                    <span>${item.duration}ms</span>
                    <span>${new Date(item.timestamp).toLocaleTimeString()}</span>
                </div>
            </div>
        `).join('');
    }
    
    loadHistoryItem(index) {
        const item = this.history[index];
        if (!item) return;
        
        const input = document.getElementById('query-input');
        if (input) {
            input.value = item.fullQuery;
            this.updateLineNumbers();
            this.hideHistory();
        }
    }
    
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
    
    showNotification(message, type = 'info') {
        if (typeof showNotification === 'function') {
            showNotification('GraphQL', message, type);
        } else {
            console.log(`[GraphQL] ${type}: ${message}`);
        }
    }
}

// Create global instance
const graphql = new GraphQLPlayground();
