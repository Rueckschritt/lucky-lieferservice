"""Test Version 6: Familien-Trennung und Rechte bei Karte, Rezepten, Pinnwaenden, Ausweis und Siri-Schluesseln.

  python tools/test_v6.py

Zwei Testfamilien (A und B), nur ueber die oeffentliche API. Danach wird alles geloescht.
"""
import json
import os
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
import test_familien as t  # noqa: E402
from backup import q  # noqa: E402

NAMES = ("Testfamilie V6-A", "Testfamilie V6-B")
ok = t.check


def siri(key):
    req = urllib.request.Request(t.URL + "/functions/v1/shortcut-order", data=json.dumps({"key": key}).encode(), method="POST", headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def family(name, users):
    aj, au = t.anon_login(); users.append(au)
    _, a = t.rpc(aj, "family_create", p_family_name=name, p_name="Mama", p_role="auftraggeber", p_device_name="T", p_kind="pc")
    _, inv = t.rpc(aj, "family_invite_create", p_token=a["token"])
    bj, bu = t.anon_login(); users.append(bu)
    _, b = t.rpc(bj, "profile_create", p_name="Kind", p_role="lieferant", p_device_name="T", p_kind="pc", p_invite=inv["code"])
    return {"fam": a["family"]["id"], "mj": aj, "mt": a["token"], "mid": a["profile"]["id"], "kj": bj, "kt": b["token"], "kid": b["profile"]["id"]}


def main():
    t.s.load_env()
    users = []
    try:
        A, B = family(NAMES[0], users), family(NAMES[1], users)
        get = lambda j, tbl: t.http("GET", f"/rest/v1/{tbl}?select=*", j)  # noqa: E731

        print("\n1) Café-Karte & Rezepte")
        _, ma = get(A["mj"], "menu_items"); _, mb = get(B["mj"], "menu_items")
        ok("Jede neue Familie hat ihre eigene Startkarte", len(ma) == len(mb) == 16 and {m["family_id"] for m in ma} == {A["fam"]})
        ia, ib = ma[0]["id"], mb[0]["id"]
        save = dict(p_section="heiss", p_category="kaffee", p_title="X", p_emoji="<b>☕", p_description="", p_details={}, p_photo=None, p_hidden=False, p_off_today=False)
        st, r = t.rpc(A["kj"], "menu_save", p_token=A["kt"], p_id=None, **save)
        ok("Lieferant legt Eintrag an, HTML im Emoji wird entfernt", st == 200 and r["emoji"] == "☕", str(r)[:40])
        ok("Auftraggeber darf die Karte nicht ändern", t.rpc(A["mj"], "menu_save", p_token=A["mt"], p_id=ia, **save)[0] >= 400)
        ok("Fremde Karte ändern geht nicht", t.rpc(B["kj"], "menu_save", p_token=B["kt"], p_id=ia, **save)[0] >= 400)
        ok("Fremden Eintrag löschen geht nicht", t.rpc(B["kj"], "menu_delete", p_token=B["kt"], p_id=ia)[0] >= 400)
        ok("Spezial mit fremdem Eintrag geht nicht", t.rpc(B["kj"], "menu_special_set", p_token=B["kt"], p_item=ia, p_title="X", p_emoji="", p_note="")[0] >= 400)
        t.rpc(A["kj"], "menu_special_set", p_token=A["kt"], p_item=ia, p_title="Spezial", p_emoji="🤎", p_note="")
        rec = lambda X, who, tok, item, prof: t.rpc(X, "recipe_save", p_token=tok, p_item=item, p_profile=prof, p_steps=["eins", "zwei"])  # noqa: E731
        ok("Mama speichert ihr eigenes Rezept", rec(A["mj"], 0, A["mt"], ia, A["mid"])[0] == 200)
        ok("Mama kann kein Rezept für andere schreiben", rec(A["mj"], 0, A["mt"], ia, A["kid"])[0] >= 400)
        ok("Rezept zu fremdem Eintrag geht nicht", rec(B["mj"], 0, B["mt"], ia, B["mid"])[0] >= 400)
        ok("Rezept für fremde Person geht nicht", rec(B["kj"], 0, B["kt"], ib, A["mid"])[0] >= 400)

        print("\n2) Familien-Pinnwand")
        _, n = t.rpc(A["mj"], "note_add", p_token=A["mt"], p_body="geheim A", p_color="gelb")
        for name, args in (("note_delete", {}), ("note_pin", {"p_on": True}), ("note_react", {"p_emoji": "👍"})):
            ok(f"Fremde Familie: {name} blockiert", t.rpc(B["mj"], name, p_token=B["mt"], p_id=n["id"], **args)[0] >= 400)
        ok("Nicht-Ersteller kann nicht löschen", t.rpc(A["kj"], "note_delete", p_token=A["kt"], p_id=n["id"])[0] >= 400)
        ok("Familienmitglied kann reagieren", t.rpc(A["kj"], "note_react", p_token=A["kt"], p_id=n["id"], p_emoji="👍")[0] == 200)
        q(f"update public.family_notes set expires_at = now() - interval '1 minute' where id = {n['id']}")
        ok("Abgelaufene Notiz ist unsichtbar", get(A["mj"], "family_notes")[1] == [])
        q(f"update public.family_notes set expires_at = null where id = {n['id']}")

        print("\n3) Tabellen getrennt")
        for tbl in ("menu_items", "menu_specials", "recipes", "family_notes"):
            st, rows = get(B["mj"], tbl)
            _, own = get(A["mj"], tbl)
            ok(f"{tbl:14} B sieht nichts von A", st == 200 and all(r["family_id"] == B["fam"] for r in rows) and len(own) > 0, f"A {len(own)}, B {len(rows)}")
            ok(f"{tbl:14} direkt schreiben verboten", t.http("POST", f"/rest/v1/{tbl}", A["mj"], {"family_id": B["fam"]})[0] in (401, 403))
            ok(f"{tbl:14} ohne Anmeldung gesperrt", t.http("GET", f"/rest/v1/{tbl}?select=*")[0] in (401, 403))
        for tbl in ("shortcut_keys", "shortcut_log"):
            ok(f"{tbl:14} für niemanden lesbar", get(A["mj"], tbl)[0] in (401, 403))

        print("\n4) Bewertungs-Pinnwand")
        _, o = t.http("POST", "/rest/v1/orders", A["mj"], {"category": "kaffee", "title": "Kaffee", "orderer": "x", "wall": True}, "return=representation")
        oid = o[0]["id"]
        patch = lambda j, b: t.http("PATCH", f"/rest/v1/orders?id=eq.{oid}", j, b, "return=representation")  # noqa: E731
        ok("Ohne Bewertung landet nichts an der Pinnwand", o[0]["wall"] is False)
        patch(A["kj"], {"status": "abgeliefert", "courier_profile_id": A["kid"]})
        st, r = patch(A["mj"], {"rating": 5, "rating_comment": "Toll", "wall": True})
        ok("Mama bewertet und pinnt an", st == 200 and r[0]["wall"] is True)
        ok("Lieferant kann nicht abnehmen", patch(A["kj"], {"wall": False})[0] >= 400)
        ok("Lieferant reagiert mit Herz", patch(A["kj"], {"wall_heart": True})[0] == 200)
        ok("Mama kann kein Lieferanten-Herz setzen", patch(A["mj"], {"wall_heart": False})[0] >= 400)
        st, r = patch(B["kj"], {"wall_heart": False})
        ok("Fremde Familie erreicht die Bewertung nicht", r == [] or st >= 400)

        print("\n5) Ausweis & Fotos")
        st, up = t.http("POST", "/functions/v1/family-photo", A["kj"], {"action": "media-upload", "kind": "avatar", "token": A["kt"]})
        ok("Foto-Upload vorbereiten", st == 200, str(st))
        ok("Fremdes Foto als Ausweisbild geht nicht", t.rpc(B["kj"], "profile_card_set", p_token=B["kt"], p_photo=up["path"], p_badges=[])[0] >= 400)
        st, r = t.rpc(A["kj"], "profile_card_set", p_token=A["kt"], p_photo=up["path"], p_badges=["first", "<x>", "ten", "fifty", "flash"])
        ok("Eigener Ausweis: höchstens 3 gültige Abzeichen", st == 200 and r["fav_badges"] == ["first", "ten", "fifty"], str(r.get("fav_badges")))
        st, r = t.http("POST", "/functions/v1/family-photo", B["kj"], {"action": "sign", "token": B["kt"], "paths": [up["path"]]})
        ok("Fremdes Ausweisfoto nicht abrufbar", r.get("urls") == {})
        ok("Auftraggeber lädt keine Karten-Fotos hoch", t.http("POST", "/functions/v1/family-photo", A["mj"], {"action": "media-upload", "kind": "menu", "token": A["mt"]})[0] == 403)

        print("\n6) Siri-Schlüssel")
        tpl = {"category": "kaffee", "title": "Siri-Kaffee", "icon": "☕", "details": {"staerke": 4}, "orderer": "Papa", "family_id": B["fam"]}
        ok("Lieferant bekommt keinen Schlüssel", t.rpc(A["kj"], "shortcut_create", p_token=A["kt"], p_name="X", p_template=tpl)[0] >= 400)
        _, k = t.rpc(A["mj"], "shortcut_create", p_token=A["mt"], p_name="Kaffee bei Lucky bestellen", p_template=tpl)
        ok("Datenbank kennt nur den Hash", q(f"select count(*) n from public.shortcut_keys x where x::text like '%{k['key'][6:]}%'")[0]["n"] == 0)
        ok("Schlüssel-Liste zeigt ihn nicht mehr", k["key"] not in json.dumps(t.rpc(A["mj"], "shortcut_list", p_token=A["mt"])[1]))
        ok("Direkter Aufruf der Server-Funktion gesperrt", t.rpc(A["mj"], "shortcut_order", p_key=k["key"])[0] in (401, 403, 404))
        st, txt = siri(k["key"])
        ok("Siri bestellt", st == 200, txt)
        _, rows = t.http("GET", "/rest/v1/orders?title=eq.Siri-Kaffee&select=orderer,family_id", A["mj"])
        ok("Auftrag läuft auf Mama in Familie A, trotz gefälschter Angaben", rows == [{"orderer": "Mama", "family_id": A["fam"]}], str(rows))
        ok("Familie B sieht ihn nicht", t.http("GET", "/rest/v1/orders?title=eq.Siri-Kaffee&select=id", B["mj"])[1] == [])
        siri(k["key"]); siri(k["key"])
        st, txt = siri(k["key"])
        ok("4. Bestellung in einer Minute wird gebremst", st == 429, txt)
        _, k2 = t.rpc(A["mj"], "shortcut_create", p_token=A["mt"], p_name="Zweiter", p_template=tpl)
        ok("Zweiter Schlüssel umgeht die Bremse nicht", siri(k2["key"])[0] == 429)
        ok("Fremde können nicht widerrufen", t.rpc(B["mj"], "shortcut_revoke", p_token=B["mt"], p_id=k["id"])[0] >= 400)
        t.rpc(A["mj"], "shortcut_revoke", p_token=A["mt"], p_id=k["id"])
        ok("Widerrufener Schlüssel ist sofort tot", siri(k["key"])[0] == 401)
    finally:
        q("delete from public.families where name in ('" + "','".join(NAMES) + "')")
        if users:
            ids = ",".join(f"'{u}'" for u in users)
            q(f"delete from public.link_attempts where auth_uid in ({ids})")
            q(f"delete from auth.users where id in ({ids})")
        print("\nAufgeräumt. Testfamilien übrig:", q("select count(*) n from public.families where name like 'Testfamilie V6%'")[0]["n"])
    bad = [r for r in t.results if not r[1]]
    print(f"Ergebnis: {len(t.results) - len(bad)}/{len(t.results)} Prüfungen bestanden")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
