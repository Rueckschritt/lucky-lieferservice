"""Isolations-Test "Mehrere Familien" gegen die echte Datenbank (nur ueber die oeffentliche API wie die App).

  python tools/test_familien.py

1. Legt eine Testfamilie mit eigener unsichtbarer Anmeldung an, erstellt Auftrag + Chat.
2. Prueft: Testfamilie sieht/aendert NICHTS von Lucky Industries (Tabellen, Server-Funktionen, Fotos).
3. Prueft mit einem Test-Login am Lucky-Testgeraet "claude": Lucky sieht NICHTS von der Testfamilie.
4. Raeumt alles wieder auf (Testfamilie loeschen, Test-Logins entfernen).
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
import setup_supabase as s  # noqa: E402
from backup import q  # noqa: E402

LI = "f0000000-0000-4000-a000-000000000001"
LI_TEST_DEVICE = "8dc0426c-3e1e-4c46-962c-c5ae02094634"  # Geraet "claude" (Testgeraet in Oskars Profil)
cfg = open(os.path.join(s.ROOT, "config.js"), encoding="utf-8").read()
URL = re.search(r'supabaseUrl:\s*"([^"]+)"', cfg).group(1)
KEY = re.search(r'supabaseKey:\s*"([^"]+)"', cfg).group(1)

results = []


def check(name, ok, detail=""):
    results.append((name, ok, detail))
    print(("  ✅ " if ok else "  ❌ ") + name + (f"  ({detail})" if detail else ""))


def http(method, path, jwt=None, body=None, prefer=None):
    h = {"apikey": KEY, "Content-Type": "application/json"}
    if jwt:
        h["Authorization"] = "Bearer " + jwt
    if prefer:
        h["Prefer"] = prefer
    req = urllib.request.Request(URL + path, data=json.dumps(body).encode() if body is not None else None, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            t = r.read().decode()
            return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try:
            return e.code, json.loads(t)
        except Exception:
            return e.code, t


def anon_login():
    st, r = http("POST", "/auth/v1/signup", body={})
    assert st == 200, (st, r)
    return r["access_token"], r["user"]["id"]


def rpc(jwt, name, **args):
    return http("POST", f"/rest/v1/rpc/{name}", jwt, args)


def main():
    s.load_env()
    li_order_ids = [r["id"] for r in q(f"select id from public.orders where family_id = '{LI}' order by id")]
    li_msg_id = q(f"select min(id) id from public.chat_messages where family_id = '{LI}'")[0]["id"]
    li_photo = q(f"select path from public.photo_uploads where family_id = '{LI}' limit 1")
    oskar = "9ee334c2-44c2-4233-baa0-9ebbf21cddf2"
    users = []
    t_token = None
    try:
        # ---------------------------------------------------------- Testfamilie
        print("\n1) Testfamilie anlegen")
        tj, tuid = anon_login(); users.append(tuid)
        st, sess = rpc(tj, "family_create", p_family_name="Testfamilie Prüfung", p_name="Prüfer", p_role="auftraggeber", p_device_name="Testskript", p_kind="pc")
        check("Familie gegründet", st == 200 and sess.get("family", {}).get("name") == "Testfamilie Prüfung", str(st))
        t_token, tfam = sess["token"], sess["family"]["id"]
        st, o = http("POST", "/rest/v1/orders", tj, {"category": "getraenk", "title": "Prüfauftrag", "icon": "🧪", "orderer": "Prüfer"}, "return=representation")
        check("Testfamilie kann bestellen", st == 201, str(st))
        t_order = o[0]
        check("Erste Auftragsnummer der neuen Familie ist #LI-0001", t_order["number"] == 1, f"number={t_order['number']}")
        check("Neuer Auftrag gehört der Testfamilie", t_order["family_id"] == tfam)
        st, m = rpc(tj, "chat_send", p_token=t_token, p_order_id=None, p_body="Hallo aus der Testfamilie")
        check("Testfamilie kann chatten", st == 200, str(st))

        print("\n2) Testfamilie darf NICHTS von Lucky Industries sehen/ändern")
        for t in ["orders", "profiles", "chat_messages", "chat_reads", "app_settings", "points_ledger", "tips", "tip_payouts",
                  "vouchers", "rewards", "recurring_orders", "weekly_reports", "families"]:
            col = "id" if t == "families" else "family_id"
            st, rows = http("GET", f"/rest/v1/{t}?select={col}", tj)
            fams = {r[col] for r in rows} if isinstance(rows, list) else {"FEHLER"}
            check(f"{t:17} nur eigene Familie", st == 200 and fams <= {tfam}, f"{len(rows) if isinstance(rows, list) else rows} Zeilen")
        for t in ["devices", "push_subscriptions", "link_codes", "family_invites", "feedback", "photo_uploads", "app_admins"]:
            st, rows = http("GET", f"/rest/v1/{t}?select=*", tj)
            check(f"{t:17} gesperrt", st in (401, 403) or rows == [], f"HTTP {st}")
        st, rows = http("PATCH", f"/rest/v1/orders?id=eq.{li_order_ids[0]}", tj, {"title": "gehackt"}, "return=representation")
        check("Lucky-Auftrag ändern geht nicht", rows == [] or st >= 400, f"HTTP {st}, {rows if isinstance(rows, list) else ''}")
        st, rows = http("POST", "/rest/v1/orders", tj, {"category": "x", "title": "x", "orderer": "x", "family_id": LI}, "return=representation")
        check("In Lucky hineinbestellen geht nicht", st >= 400, f"HTTP {st}")
        st, rows = http("PATCH", "/rest/v1/app_settings?key=eq.family", tj, {"value": {"names": ["X"]}}, "return=representation")
        check("Nur eigene Einstellungen änderbar", isinstance(rows, list) and all(r["family_id"] == tfam for r in rows), f"{len(rows)} Zeile(n)")
        st, r = rpc(tj, "order_check_item", p_token=t_token, p_order_id=li_order_ids[0], p_index=0, p_done=True)
        check("Server-Funktion auf Lucky-Auftrag blockiert", st >= 400, f"HTTP {st}")
        st, r = rpc(tj, "chat_react", p_token=t_token, p_message_id=li_msg_id, p_emoji="👍")
        check("Reaktion auf Lucky-Chat blockiert", st >= 400, f"HTTP {st}")
        st, r = rpc(tj, "tip_add", p_token=t_token, p_order_id=li_order_ids[0], p_amount_cents=100)
        check("Trinkgeld auf Lucky-Auftrag blockiert", st >= 400, f"HTTP {st}")
        st, r = rpc(tj, "points_balance", p_profile=oskar)
        check("Punkte von Lucky-Profil nicht lesbar", r == 0, f"Ergebnis {r}")
        st, r = rpc(tj, "push_devices")
        check("Push-Geräte von Lucky unsichtbar", r == [], f"{len(r) if isinstance(r, list) else r} Einträge")
        st, r = rpc(tj, "admin_stats", p_token=t_token)
        check("Admin-Statistik gesperrt", st >= 400, f"HTTP {st}")
        st, r = rpc(tj, "family_invite_check", p_code="000000")
        check("Falscher Einladungscode abgelehnt", isinstance(r, dict) and "error" in r)
        if li_photo:
            st, r = http("POST", "/functions/v1/family-photo", tj, {"action": "sign", "token": t_token, "paths": [li_photo[0]["path"]]})
            check("Lucky-Foto nicht abrufbar", st == 200 and r.get("urls") == {}, str(r)[:60])
        st, r = http("POST", "/functions/v1/family-photo", tj, {"action": "view", "token": t_token, "orderIds": li_order_ids})
        check("Lucky-Liefer-Fotos nicht abrufbar", st == 200 and r.get("urls") == {}, str(r)[:60])
        st, rows = http("GET", "/rest/v1/orders?select=id", None)
        check("Ohne Anmeldung: keine Daten", st in (401, 403) or rows == [], f"HTTP {st}")

        # ---------------------------------------------------------- Lucky-Seite
        print("\n3) Lucky Industries darf NICHTS von der Testfamilie sehen")
        lj, luid = anon_login(); users.append(luid)
        q(f"update public.devices set auth_uid = '{luid}' where id = '{LI_TEST_DEVICE}'")
        st, rows = http("GET", "/rest/v1/orders?select=id,number,family_id,title", lj)
        check("Lucky sieht alle eigenen Aufträge", sorted(r["id"] for r in rows) == li_order_ids, f"{len(rows)} Aufträge")
        check("Lucky sieht den Prüfauftrag nicht", all(r["family_id"] == LI for r in rows))
        for t in ["profiles", "chat_messages", "app_settings", "families"]:
            col = "id" if t == "families" else "family_id"
            st, rows = http("GET", f"/rest/v1/{t}?select={col}", lj)
            check(f"{t:17} nur Lucky", {r[col] for r in rows} == {LI}, f"{len(rows)} Zeilen")
        st, rows = http("PATCH", f"/rest/v1/orders?id=eq.{t_order['id']}", lj, {"title": "gehackt"}, "return=representation")
        check("Prüfauftrag ändern geht nicht", rows == [] or st >= 400, f"HTTP {st}")
    finally:
        print("\n4) Aufräumen")
        q(f"update public.devices set auth_uid = null where id = '{LI_TEST_DEVICE}'")
        if t_token:
            st, r = rpc(None, "family_delete", p_token=t_token, p_confirm="Testfamilie Prüfung")
            print("  Testfamilie gelöscht:", st, r)
            http("POST", "/functions/v1/family-photo", None, {"action": "purge"})
        if users:
            q("delete from auth.users where id in (" + ",".join(f"'{u}'" for u in users) + ")")
            print(f"  {len(users)} Test-Logins entfernt")
        left = q("select count(*) n from public.families where name = 'Testfamilie Prüfung'")[0]["n"]
        print("  Testfamilie noch vorhanden:", left)
    bad = [r for r in results if not r[1]]
    print(f"\nErgebnis: {len(results) - len(bad)}/{len(results)} Prüfungen bestanden")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
