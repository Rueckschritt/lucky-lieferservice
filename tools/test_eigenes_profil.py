"""Test "Nur im eigenen Namen": Kein Geraet kann im Namen eines anderen Profils bestellen, bewerten,
stornieren, Trinkgeld geben, chatten oder wiederkehrende Auftraege anlegen – auch nicht per direktem API-Aufruf.

  python tools/test_eigenes_profil.py

Legt eine Testfamilie (Test-Mama, Test-Papa, Test-Kind) an und loescht sie danach wieder komplett.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import test_familien as t  # noqa: E402  (http, rpc, anon_login, check, results)
from backup import q  # noqa: E402

FAM = "Testfamilie Eigenes Profil"


def main():
    t.s.load_env()
    users, a_tok = [], None
    try:
        print("\n1) Testfamilie mit drei Geräten")
        aj, au = t.anon_login(); users.append(au)
        st, sa = t.rpc(aj, "family_create", p_family_name=FAM, p_name="Test-Mama", p_role="auftraggeber", p_device_name="Mama-Handy", p_kind="iphone")
        a_tok = sa["token"]
        st, inv = t.rpc(aj, "family_invite_create", p_token=a_tok)
        bj, bu = t.anon_login(); users.append(bu)
        st, sb = t.rpc(bj, "profile_create", p_name="Test-Papa", p_role="auftraggeber", p_device_name="Papa-Handy", p_kind="iphone", p_invite=inv["code"])
        b_tok, b_id = sb["token"], sb["profile"]["id"]
        cj, cu = t.anon_login(); users.append(cu)
        st, sc = t.rpc(cj, "profile_create", p_name="Test-Kind", p_role="lieferant", p_device_name="Kind-Handy", p_kind="android", p_invite=inv["code"])
        c_id = sc["profile"]["id"]
        t.check("Familie mit Mama, Papa, Kind angelegt", bool(a_tok and b_tok and c_id))

        print("\n2) Bestellen nur im eigenen Namen")
        st, r = t.http("POST", "/rest/v1/orders", aj, {"category": "kaffee", "title": "Kaffee", "orderer": "Test-Papa"}, "return=representation")
        o = r[0]
        t.check("Mama schickt 'orderer: Test-Papa' → gespeichert wird Test-Mama", st == 201 and o["orderer"] == "Test-Mama", f"orderer={o['orderer']}")
        st, r = t.http("POST", "/rest/v1/orders", aj, {"category": "kaffee", "title": "Kaffee", "orderer": "Mama", "courier_profile_id": c_id, "voucher_id": 1}, "return=representation")
        t.check("Fremder Name, Lieferant und Gutschein beim Anlegen werden ignoriert",
                st == 201 and r[0]["orderer"] == "Test-Mama" and r[0]["courier_profile_id"] is None and r[0]["voucher_id"] is None, f"orderer={r[0]['orderer']}")
        o2 = r[0]
        st, r = t.http("POST", "/rest/v1/orders", cj, {"category": "kaffee", "title": "Kaffee", "orderer": "Test-Mama"}, "return=representation")
        t.check("Lieferant kann nicht bestellen", st >= 400, f"HTTP {st}")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o['id']}", aj, {"orderer": "Test-Papa"}, "return=representation")
        t.check("Besteller nachträglich umschreiben geht nicht", st == 200 and r[0]["orderer"] == "Test-Mama", f"orderer={r[0]['orderer'] if r else r}")

        print("\n3) Stornieren / Status nur durch die Richtigen")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o2['id']}", bj, {"status": "storniert"}, "return=representation")
        t.check("Papa kann Mamas Auftrag NICHT stornieren", st >= 400, f"HTTP {st}")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o2['id']}", aj, {"status": "abgeliefert"}, "return=representation")
        t.check("Mama kann nicht selbst 'abgeliefert' setzen", st >= 400, f"HTTP {st}")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o2['id']}", aj, {"status": "storniert"}, "return=representation")
        t.check("Mama kann ihren eigenen Auftrag stornieren", st == 200 and r[0]["status"] == "storniert", f"HTTP {st}")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o['id']}", cj, {"status": "angenommen", "courier_profile_id": b_id}, "return=representation")
        t.check("Lieferant kann Auftrag nicht einem anderen Profil zuschreiben", st >= 400, f"HTTP {st}")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o['id']}", cj, {"status": "angenommen", "courier_profile_id": c_id}, "return=representation")
        t.check("Lieferant nimmt im eigenen Namen an", st == 200 and r[0]["courier_profile_id"] == c_id, f"HTTP {st}")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o['id']}", cj, {"status": "abgeliefert"}, "return=representation")
        t.check("Lieferant liefert ab", st == 200 and r[0]["status"] == "abgeliefert", f"HTTP {st}")

        print("\n4) Bewerten nur durch den Besteller")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o['id']}", bj, {"rating": 1, "rating_comment": "schlecht"}, "return=representation")
        t.check("Papa kann Mamas Auftrag NICHT bewerten", st >= 400, f"HTTP {st}")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o['id']}", cj, {"rating": 5}, "return=representation")
        t.check("Lieferant kann sich nicht selbst bewerten", st >= 400, f"HTTP {st}")
        st, r = t.http("PATCH", f"/rest/v1/orders?id=eq.{o['id']}", aj, {"rating": 5, "rating_comment": "super"}, "return=representation")
        t.check("Mama bewertet ihren eigenen Auftrag", st == 200 and r[0]["rating"] == 5, f"HTTP {st}")

        print("\n5) Trinkgeld, Chat, Wiederholung, direkte Tabellen")
        st, r = t.rpc(bj, "tip_add", p_token=b_tok, p_order_id=o["id"], p_amount_cents=50)
        t.check("Trinkgeld von Papa läuft immer als Papa", st == 200 and r["from_name"] == "Test-Papa", f"from={r.get('from_name') if isinstance(r, dict) else r}")
        st, r = t.rpc(bj, "chat_send", p_token=b_tok, p_order_id=None, p_body="Hallo")
        t.check("Chat von Papa läuft immer als Papa", st == 200 and r["author"] == "Test-Papa", f"author={r.get('author') if isinstance(r, dict) else r}")
        tpl = {"category": "kaffee", "title": "Kaffee", "icon": "☕"}
        st, r = t.rpc(aj, "recurring_save", p_token=a_tok, p_id=None, p_orderer="Test-Papa", p_template=tpl, p_kind="taeglich", p_weekdays=None, p_time="07:00")
        t.check("Wiederkehrender Auftrag 'für Papa' wird Mamas eigener", st == 200 and r["orderer"] == "Test-Mama", f"orderer={r.get('orderer') if isinstance(r, dict) else r}")
        st, _ = t.rpc(bj, "recurring_delete", p_token=b_tok, p_id=r["id"])
        t.check("Papa kann Mamas Wiederholung nicht löschen", st >= 400, f"HTTP {st}")
        for tbl, body in [("chat_messages", {"author": "Test-Mama", "body": "fake"}), ("tips", {"from_name": "Test-Mama", "amount_cents": 1}),
                          ("vouchers", {"code": "X", "title": "X"}), ("points_ledger", {"delta": 999}), ("profiles", {"name": "X", "role": "auftraggeber"})]:
            st, _ = t.http("POST", f"/rest/v1/{tbl}", bj, body)
            t.check(f"Direkt in {tbl} schreiben verboten", st in (401, 403), f"HTTP {st}")
        st, r = t.http("PATCH", f"/rest/v1/profiles?id=eq.{b_id}", bj, {"role": "lieferant", "name": "Test-Mama"}, "return=representation")
        t.check("Eigenes Profil umbenennen/Rolle wechseln per API verboten", st in (401, 403) or r == [], f"HTTP {st}")
    finally:
        print("\n6) Aufräumen")
        if a_tok:
            st, r = t.rpc(None, "family_delete", p_token=a_tok, p_confirm=FAM)
            print("  Testfamilie gelöscht:", st, r)
        if users:
            ids = ",".join(f"'{u}'" for u in users)
            q(f"delete from public.link_attempts where auth_uid in ({ids})")
            q(f"delete from auth.users where id in ({ids})")
            print(f"  {len(users)} Test-Logins entfernt")
        print("  Testfamilie noch vorhanden:", q(f"select count(*) n from public.families where name = '{FAM}'")[0]["n"])
    bad = [r for r in t.results if not r[1]]
    print(f"\nErgebnis: {len(t.results) - len(bad)}/{len(t.results)} Prüfungen bestanden")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
