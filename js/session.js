/*
 * CitadelOS WebOS Edition — host-only session shim.
 *
 * The WebOS edition is reached only through the GNOME host (host cookie).
 * It has no login, no token and no write authority: every request is a
 * read-only WEBOS_USER call through /api/webos/*.
 */

(function () {
    'use strict';

    window.CitadelSession = {
        headers: function () { return {}; },
        clear: function () {},
        verify: async function () { return { ok: true, role: 'WEBOS_USER', host: true }; },
        logout: async function () {},
        user: function () { return { username: 'webos', role: 'WEBOS_USER' }; }
    };
})();