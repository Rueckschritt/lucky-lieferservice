"""Kleiner Entwicklungs-Server fuer Lucky Industries Lieferservice.

- liefert die App unter http://localhost:8642 aus (richtige MIME-Typen, kein Cache)
- POST /__save?path=icons/x.png  -> speichert den Body (nur unter icons/), fuer die Icon-Erzeugung
- POST /__push                   -> leitet einen im Browser gebauten Web-Push-Request an den
                                    Push-Dienst weiter (zum Testen der Verschluesselung)
Nur fuer lokale Tests gedacht.
"""
import base64
import sys
import types

# Manche Python-Installationen haben ein unvollstaendiges "html"-Paket -> Platzhalter
try:
    import html.entities  # noqa: F401
except ModuleNotFoundError:
    _m = types.ModuleType("html.entities")
    _m.html5, _m.name2codepoint, _m.codepoint2name, _m.entitydefs = {}, {}, {}, {}
    sys.modules["html.entities"] = _m

import http.server
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PORT = int(os.environ.get("PORT") or (sys.argv[1] if len(sys.argv) > 1 else 8642))


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".ts": "text/javascript",
        ".webmanifest": "application/manifest+json",
        ".svg": "image/svg+xml",
        ".json": "application/json",
    }

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if u.path == "/__save":
            rel = urllib.parse.parse_qs(u.query).get("path", [""])[0]
            target = os.path.abspath(os.path.join(ROOT, rel))
            if not target.startswith(os.path.join(ROOT, "icons")) or not rel:
                return self._json(400, {"error": "nur icons/ erlaubt"})
            with open(target, "wb") as f:
                f.write(body)
            return self._json(200, {"saved": rel, "bytes": len(body)})
        if u.path == "/__push":
            req = json.loads(body)
            r = urllib.request.Request(
                req["endpoint"],
                data=base64.b64decode(req["body"]),
                headers=req["headers"],
                method="POST",
            )
            try:
                with urllib.request.urlopen(r, timeout=20) as resp:
                    return self._json(200, {"status": resp.status, "text": resp.read().decode(errors="replace")})
            except urllib.error.HTTPError as e:
                return self._json(200, {"status": e.code, "text": e.read().decode(errors="replace")})
        return self._json(404, {"error": "unbekannt"})


if __name__ == "__main__":
    print(f"Lucky Industries Dev-Server: http://localhost:{PORT}")
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
