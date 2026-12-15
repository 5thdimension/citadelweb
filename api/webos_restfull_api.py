import json
import os
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse

LOCAL_URL = os.environ.get("IAC_LOCAL_URL", "http://127.0.0.1:9000").rstrip("/")
WEBOS_TOKEN = os.environ.get("IAC_WEBOS_TOKEN", "")
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers", "transfer-encoding", "upgrade", "host", "content-length"}


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self._proxy()

    def do_POST(self):
        self._proxy()

    def do_PUT(self):
        self._proxy()

    def do_DELETE(self):
        self._proxy()

    def do_PATCH(self):
        self._proxy()

    def do_OPTIONS(self):
        self._proxy()

    def do_HEAD(self):
        self._proxy(head=True)

    def _proxy(self, head=False):
        if not WEBOS_TOKEN:
            return self._send(503, {"error": "IAC_WEBOS_TOKEN absent"})
        parsed = urlparse(self.path)
        path = parsed.path
        # Vercel invokes this file as /api/webos_restfull_api/* (see vercel.json
        # rewrites); fold that alias back into the canonical /api/webos namespace.
        if path == "/api/webos_restfull_api":
            path = "/api/webos"
        elif path.startswith("/api/webos_restfull_api/"):
            path = "/api/webos" + path[len("/api/webos_restfull_api"):]
        if path != "/api/webos" and not path.startswith("/api/webos/"):
            return self._send(404, {"error": "bridge route only accepts /api/webos"})
        # The LOCAL :9000 entrypoint forwards /api/* verbatim to the :8000
        # gate, whose routes are /api/auth/* (no /api/webos namespace there).
        # Strip the cloud namespace here so /api/webos/auth/login reaches the
        # gate as /api/auth/login. The user Bearer token (login/Telegram)
        # travels in Authorization and is preserved end to end.
        upstream = "/api/" if path == "/api/webos" else "/api" + path[len("/api/webos"):]
        target = LOCAL_URL + upstream
        if parsed.query:
            target += "?" + parsed.query
        length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(length) if length else None
        headers = {}
        for key, value in self.headers.items():
            if key.lower() in HOP:
                continue
            headers[key] = value
        headers["X-Webos-Token"] = WEBOS_TOKEN
        request = urllib.request.Request(target, data=body, method=self.command, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                payload = response.read()
                self._send(response.status, b"" if head else payload, response.headers)
        except urllib.error.HTTPError as exc:
            self._send(exc.code, b"" if head else exc.read(), exc.headers)
        except Exception as exc:
            self._send(502, {"error": "local unreachable", "detail": str(exc)})

    def _send(self, status, payload, headers=None):
        if isinstance(payload, (dict, list)):
            payload = json.dumps(payload).encode()
        elif isinstance(payload, str):
            payload = payload.encode()
        self.send_response(status)
        for key, value in (headers or {}).items():
            if key.lower() not in HOP:
                self.send_header(key, value)
        self.send_header("Content-Length", str(len(payload or b"")))
        self.end_headers()
        self.wfile.write(payload or b"")

    def log_message(self, *args):
        return