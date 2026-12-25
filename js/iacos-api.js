/**
 * iAcOS API Client — COMPAT SHIM (renamed 2026-10-11)
 * The CitadelOS rebrand moved this client to js/citadelos-api.js.
 * Kept as a one-line loader so any legacy reference still resolves; no file
 * deletion is permitted in this tree (AGENTS.md change-safety).
 */
if (typeof citadelOSAPI === 'undefined') {
    document.write('<script src="/webui/os/js/citadelos-api.js"><\/script>');
}
