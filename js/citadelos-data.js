/* CitadelOS shared data bus — Settings + Dashboard metrics/config feed every
 * page and app. Same origin, Bearer session, no /api cache. */
(function () {
    'use strict';
    var API = window.citadelOSAPI;
    var data = { metrics: {}, config: {}, profile: {}, ts: 0 };
    var listeners = [];

    function emit() {
        var payload = { type: 'citadel:data', data: data };
        try { window.dispatchEvent(new CustomEvent('citadel:data', { detail: data })); } catch (e) { /* ignore */ }
        listeners.forEach(function (fn) { try { fn(data); } catch (e) { /* ignore */ } });
        var frames = document.querySelectorAll('iframe');
        Array.prototype.forEach.call(frames, function (f) {
            try { f.contentWindow.postMessage(payload, location.origin); } catch (e) { /* ignore */ }
        });
    }

    async function refresh() {
        if (!API) return;
        var paths = ['/system/stats', '/services', '/cortex/stats', '/dsk/status', '/config/status', '/system/storage', '/v1/dsk/stats'];
        var out = await Promise.all(paths.map(function (p) {
            return API.request('GET', p, null, true).catch(function () { return null; });
        }));
        data.metrics = { system: out[0], services: out[1], cortex: out[2], dsk: out[3], storage: out[5], dskStats: out[6] };
        data.config = out[4] || {};
        try { data.profile = JSON.parse(localStorage.getItem('citadelos_profile') || '{}'); } catch (e) { data.profile = {}; }
        data.ts = Date.now();
        emit();
    }

    window.CitadelOSData = {
        get: function () { return data; },
        refresh: refresh,
        subscribe: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; }
    };
    setInterval(refresh, 30000);
    refresh();
})();