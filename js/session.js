/*
 * CitadelOS WebOS Edition — host-only session shim.
 *
 * This shim represents the read-only WEBOS_USER host identity. It does not
 * own user login; Telegram Mini App identity is handled separately by the
 * Telegram initData flow. The server-side bridge token is never exposed here.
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