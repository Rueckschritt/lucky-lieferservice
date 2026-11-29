"""Richtet das Supabase-Projekt fuer Lucky Industries automatisch ein.

Ablauf:
  1. Datenbank-Schema anlegen (supabase/schema.sql)
  2. VAPID-Schluessel erzeugen und als Secrets speichern
  3. Edge Function "send-push" hochladen
  4. config.js mit URL + oeffentlichem Schluessel fuellen

Aufruf:  python tools/setup_supabase.py
Fragt nach Projekt-Referenz und Access Token (Eingabe wird nicht angezeigt).
Der Token wird nirgends gespeichert.
"""
import getpass
import json
import os
import re
import sys
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, os.path.dirname(__file__))
from vapid import generate  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
API = "https://api.supabase.com/v1"


def call(method, path, token, body=None, content_type="application/json", raw=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": content_type,
        "User-Agent": "lucky-lieferservice-setup",
    })
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            t = r.read().decode()
            return json.loads(t) if t else None
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{method} {path} -> {e.code}: {e.read().decode()[:400]}")


def deploy_function(ref, token, slug="send-push"):
    code = open(os.path.join(ROOT, "supabase", "functions", slug, "index.ts"), "rb").read()
    boundary = uuid.uuid4().hex
    meta = json.dumps({"entrypoint_path": "index.ts", "name": slug, "verify_jwt": False}).encode()
    body = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"metadata\"\r\nContent-Type: application/json\r\n\r\n".encode()
        + meta
        + f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"index.ts\"\r\nContent-Type: application/typescript\r\n\r\n".encode()
        + code
        + f"\r\n--{boundary}--\r\n".encode()
    )
    return call("POST", f"/projects/{ref}/functions/deploy?slug={slug}", token,
                content_type=f"multipart/form-data; boundary={boundary}", raw=body)


def load_env():
    """Liest SUPABASE_PROJECT_REF / SUPABASE_ACCESS_TOKEN aus der Datei .env (falls vorhanden)."""
    path = os.path.join(ROOT, ".env")
    if not os.path.exists(path):
        return
    for line in open(path, encoding="utf-8-sig"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip().strip('"').strip("'")
        if v and not os.environ.get(k.strip()):
            os.environ[k.strip()] = v


def main():
    load_env()
    print("🍀 Lucky Industries – Supabase-Einrichtung\n")
    ref = os.environ.get("SUPABASE_PROJECT_REF") or input("Projekt-Referenz (z. B. abcdefghijklmnop oder die Projekt-URL): ").strip()
    m = re.search(r"([a-z0-9]{20})", ref)
    if not m:
        sys.exit("Projekt-Referenz nicht erkannt.")
    ref = m.group(1)
    token = os.environ.get("SUPABASE_ACCESS_TOKEN") or getpass.getpass("Access Token (sbp_…, wird nicht angezeigt): ").strip()

    print("1/4 Datenbank-Schema …")
    for f in ("schema.sql", "migration_002_profile_tips.sql", "migration_003_v3.sql", "migration_004_v4.sql", "migration_005_gutscheine.sql", "migration_006_benachrichtigungen.sql"):
        sql = open(os.path.join(ROOT, "supabase", f), encoding="utf-8").read()
        if "{{" in sql:  # Platzhalter fuer Server-Aufrufe (pg_net)
            keys_list = call("GET", f"/projects/{ref}/api-keys?reveal=false", token) or []
            pub_key = next((k["api_key"] for k in keys_list if k.get("type") == "publishable" and k.get("api_key")), None)                 or next((k["api_key"] for k in keys_list if k.get("name") == "anon"), "")
            sql = sql.replace("{{SUPABASE_URL}}", f"https://{ref}.supabase.co").replace("{{SUPABASE_KEY}}", pub_key)
        call("POST", f"/projects/{ref}/database/query", token, {"query": sql})
    print("    ✓ Tabellen, Regeln und Echtzeit eingerichtet")

    print("2/4 VAPID-Schlüssel …")
    keyfile = os.path.join(ROOT, "tools", ".vapid-keys.json")
    if os.path.exists(keyfile):
        keys = json.load(open(keyfile))
    else:
        keys = generate()
        json.dump(keys, open(keyfile, "w"))
    call("POST", f"/projects/{ref}/secrets", token, [
        {"name": "VAPID_PUBLIC_KEY", "value": keys["publicKey"]},
        {"name": "VAPID_PRIVATE_KEY", "value": keys["privateKey"]},
        {"name": "VAPID_SUBJECT", "value": "https://github.com/"},
    ])
    print("    ✓ Secrets gespeichert")

    print("3/4 Edge Function send-push …")
    deploy_function(ref, token)
    deploy_function(ref, token, "family-photo")
    print("    ✓ Funktion hochgeladen")

    print("4/4 config.js …")
    keys_list = call("GET", f"/projects/{ref}/api-keys?reveal=false", token) or []
    pub = next((k["api_key"] for k in keys_list if k.get("type") == "publishable" and k.get("api_key")), None) \
        or next((k["api_key"] for k in keys_list if k.get("name") == "anon"), None)
    if not pub:
        sys.exit("Öffentlicher Schlüssel nicht gefunden.")
    cfg = (
        "// Lucky Industries Lieferservice – Verbindung zum Server (automatisch erzeugt).\n"
        "// Diese Werte sind oeffentlich (Browser-Schluessel), keine Geheimnisse.\n"
        "window.LUCKY_CONFIG = {\n"
        f'  supabaseUrl: "https://{ref}.supabase.co",\n'
        f'  supabaseKey: "{pub}",\n'
        f'  vapidPublicKey: "{keys["publicKey"]}",\n'
        "};\n"
    )
    open(os.path.join(ROOT, "config.js"), "w", encoding="utf-8").write(cfg)
    print("    ✓ config.js geschrieben\n\n✅ Fertig! Jetzt nur noch veröffentlichen.")


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as e:
        sys.exit(f"\n❌ {e}")
