"""Vollstaendiges Backup der Supabase-Daten in den Ordner backups/ (steht in .gitignore).

Sichert:
  - jede Tabelle im Schema public als JSON (alle Zeilen, alle Spalten) + als SQL-INSERTs
  - Cron-Jobs und Storage-Objektliste
  - alle Fotos aus dem privaten Bucket delivery-photos
  - counts.json mit der Zeilenzahl jeder Tabelle

Aufruf:  python tools/backup.py            -> backups/2026-11-29_1405/
"""
import datetime
import json
import os
import re
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
import setup_supabase as s  # noqa: E402

ROOT = s.ROOT


def q(sql):
    ref = re.search(r"([a-z0-9]{20})", os.environ["SUPABASE_PROJECT_REF"]).group(1)
    return s.call("POST", f"/projects/{ref}/database/query", os.environ["SUPABASE_ACCESS_TOKEN"], {"query": sql})


def sql_literal(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, (dict, list)):
        v = json.dumps(v, ensure_ascii=False)
    return "'" + str(v).replace("'", "''") + "'"


def main():
    s.load_env()
    stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
    out = os.path.join(ROOT, "backups", stamp)
    os.makedirs(os.path.join(out, "tables"), exist_ok=True)
    tables = [r["table_name"] for r in q("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")]
    counts = {}
    with open(os.path.join(out, "all_tables.sql"), "w", encoding="utf-8") as sqlf:
        sqlf.write(f"-- Lucky Industries Backup {stamp}\n-- Wiederherstellen: python tools/restore.py backups/{stamp}\n\n")
        for t in tables:
            rows = q(f'select coalesce(json_agg(x order by 1), \'[]\'::json) as rows from (select * from public."{t}") x')[0]["rows"]
            counts[t] = len(rows)
            json.dump(rows, open(os.path.join(out, "tables", f"{t}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1, default=str)
            for r in rows:
                cols = ", ".join(f'"{c}"' for c in r)
                vals = ", ".join(sql_literal(v) for v in r.values())
                sqlf.write(f'INSERT INTO public."{t}" ({cols}) VALUES ({vals}) ON CONFLICT DO NOTHING;\n')
            print(f"  {t:22} {len(rows):5} Zeilen")
    json.dump(q("select jobname, schedule, command, active from cron.job order by 1"), open(os.path.join(out, "cron_jobs.json"), "w"), indent=1)
    objs = q("select name, created_at, metadata->>'size' as size from storage.objects where bucket_id='delivery-photos' order by name")
    json.dump(objs, open(os.path.join(out, "storage_objects.json"), "w"), indent=1, default=str)
    # Fotos herunterladen (mit Service-Schluessel, nur lokal)
    if objs:
        ref = re.search(r"([a-z0-9]{20})", os.environ["SUPABASE_PROJECT_REF"]).group(1)
        keys = s.call("GET", f"/projects/{ref}/api-keys?reveal=true", os.environ["SUPABASE_ACCESS_TOKEN"])
        svc = next((k["api_key"] for k in keys if k.get("type") == "secret" and k.get("api_key")), None) or next(k["api_key"] for k in keys if k.get("name") == "service_role")
        h = {"apikey": svc}
        if svc.startswith("eyJ"):
            h["Authorization"] = "Bearer " + svc
        for o in objs:
            dest = os.path.join(out, "photos", o["name"])
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            req = urllib.request.Request(f"https://{ref}.supabase.co/storage/v1/object/delivery-photos/{o['name']}", headers=h)
            open(dest, "wb").write(urllib.request.urlopen(req).read())
    counts["_fotos"] = len(objs)
    json.dump(counts, open(os.path.join(out, "counts.json"), "w"), indent=1)
    print(f"\nBackup fertig: {out}")
    return out


if __name__ == "__main__":
    main()
