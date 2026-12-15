/* CitadelOS — per-app setup/config.
 * Every app is a standalone document, but its settings live in one place:
 *   /webui/os/apps/<id>/config.json   (defaults, shipped with the app)
 *   localStorage citadelos_app_config_<id> (operator overrides)
 * Include this script in an app and a Setup button is injected automatically;
 * the shell's Apps page uses AppConfig.openSetup(id) for the same modal.
 */
(function () {
    'use strict';

    var PREFIX = 'citadelos_app_config_';

    function readLocal(id) {
        try {
            var raw = JSON.parse(localStorage.getItem(PREFIX + id) || '{}');
            return raw && typeof raw === 'object' ? raw : {};
        } catch (e) {
            return {};
        }
    }

    function writeLocal(id, value) {
        try {
            localStorage.setItem(PREFIX + id, JSON.stringify(value || {}));
            return true;
        } catch (e) {
            return false;
        }
    }

    function clearLocal(id) {
        try {
            localStorage.removeItem(PREFIX + id);
            return true;
        } catch (e) {
            return false;
        }
    }

    function defaults(id) {
        return fetch('/webui/os/apps/' + encodeURIComponent(id) + '/config.json', { cache: 'no-store' })
            .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .catch(function () {
                return {};
            });
    }

    function get(id) {
        return defaults(id).then(function (base) {
            var override = readLocal(id);
            var merged = {};
            Object.keys(base || {}).forEach(function (key) { merged[key] = base[key]; });
            Object.keys(override).forEach(function (key) { merged[key] = override[key]; });
            return merged;
        });
    }

    function set(id, value) {
        writeLocal(id, value);
        return get(id);
    }

    function reset(id) {
        clearLocal(id);
        return get(id);
    }

    function fieldLabel(key) {
        return String(key).replace(/_/g, ' ');
    }

    function renderField(key, value, schema) {
        var id = 'appcfg-' + key;
        var label = '<label class="field"><span>' + key + '</span>';
        if (schema && Array.isArray(schema.options)) {
            var options = schema.options.map(function (option) {
                var selected = String(option) === String(value) ? ' selected' : '';
                return '<option value="' + option + '"' + selected + '>' + option + '</option>';
            }).join('');
            return label + '<select id="' + id + '" data-key="' + key + '">' + options + '</select></label>';
        }
        if (typeof value === 'boolean') {
            return label + '<input type="checkbox" id="' + id + '" data-key="' + key + '"' + (value ? ' checked' : '') + '></label>';
        }
        if (typeof value === 'number') {
            return label + '<input type="number" step="any" id="' + id + '" data-key="' + key + '" value="' + value + '"></label>';
        }
        if (value !== null && typeof value === 'object') {
            return label + '<textarea id="' + id + '" data-key="' + key + '" rows="3">' + JSON.stringify(value, null, 2) + '</textarea></label>';
        }
        return label + '<input type="text" id="' + id + '" data-key="' + key + '" value="' + (value == null ? '' : String(value)) + '"></label>';
    }

    function openSetup(id) {
        var existing = document.getElementById('appcfg-modal');
        if (existing) existing.remove();

        defaults(id).then(function (base) {
            var override = readLocal(id);
            var merged = {};
            Object.keys(base || {}).forEach(function (key) { merged[key] = base[key]; });
            Object.keys(override).forEach(function (key) { merged[key] = override[key]; });
            var schema = (base && base._schema) || {};

            var overlay = document.createElement('div');
            overlay.id = 'appcfg-modal';
            overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px';
            overlay.innerHTML = [
                '<div style="max-width:560px;width:100%;max-height:86vh;overflow:auto;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px">',
                '<h3 style="margin:0 0 4px">Setup — ' + id + '</h3>',
                '<p class="muted" style="margin:0 0 12px">Defaults ship with the app; overrides stay in this browser (localStorage).</p>',
                '<div class="form-grid" id="appcfg-fields">',
                Object.keys(merged).filter(function (key) { return key.charAt(0) !== '_'; }).map(function (key) {
                    return renderField(key, merged[key], schema[key]);
                }).join(''),
                '</div>',
                '<div class="actions" style="margin-top:12px">',
                '<button class="btn" type="button" id="appcfg-save">Save</button>',
                '<button class="btn" type="button" id="appcfg-reset">Reset to defaults</button>',
                '<button class="btn" type="button" id="appcfg-close">Close</button>',
                '</div></div>'
            ].join('');
            document.body.appendChild(overlay);

            overlay.addEventListener('click', function (event) {
                if (event.target === overlay) overlay.remove();
            });
            document.getElementById('appcfg-close').addEventListener('click', function () { overlay.remove(); });
            document.getElementById('appcfg-reset').addEventListener('click', function () {
                reset(id);
                overlay.remove();
                openSetup(id);
            });
            document.getElementById('appcfg-save').addEventListener('click', function () {
                var payload = {};
                Array.prototype.forEach.call(overlay.querySelectorAll('[data-key]'), function (node) {
                    var key = node.getAttribute('data-key');
                    var original = merged[key];
                    var value;
                    if (node.type === 'checkbox') value = node.checked;
                    else if (node.tagName === 'TEXTAREA') {
                        try { value = JSON.parse(node.value); } catch (e) { value = node.value; }
                    } else if (typeof original === 'number') {
                        value = node.value === '' ? original : Number(node.value);
                        if (isNaN(value)) value = node.value;
                    } else {
                        value = node.value;
                    }
                    payload[key] = value;
                });
                var saved = set(id, payload);
                overlay.remove();
                var toast = document.createElement('div');
                toast.textContent = 'Setup saved — ' + id;
                toast.style.cssText = 'position:fixed;right:16px;bottom:16px;padding:8px 12px;border-radius:8px;background:var(--card);border:1px solid var(--line);font-size:.8rem;z-index:9999';
                document.body.appendChild(toast);
                setTimeout(function () { toast.remove(); }, 2200);
                document.dispatchEvent(new CustomEvent('citadelos:appconfig', { detail: { id: id, config: saved } }));
            });
        });
    }

    function injectButton() {
        if (window.location.pathname.indexOf('/webui/os/apps/') !== 0) return;
        if (document.getElementById('appcfg-launch')) return;
        var button = document.createElement('button');
        button.id = 'appcfg-launch';
        button.type = 'button';
        button.textContent = '⚙ Setup';
        button.style.cssText = 'position:fixed;right:16px;bottom:16px;padding:8px 12px;border-radius:999px;background:var(--card);border:1px solid var(--line);color:var(--text);font-family:var(--font);font-size:.8rem;z-index:9998;cursor:pointer';
        var id = window.location.pathname.split('/')[5] || 'app';
        button.addEventListener('click', function () { openSetup(id); });
        document.body.appendChild(button);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectButton);
    } else {
        injectButton();
    }

    window.AppConfig = { get: get, set: set, reset: reset, defaults: defaults, openSetup: openSetup };
})();