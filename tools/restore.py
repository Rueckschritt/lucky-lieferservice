"""Stellt fehlende Zeilen aus einem Backup wieder her (fuegt nur ein, ueberschreibt nichts).

  python tools/restore.py backups/2026-11-29_140500            -> alle Tabellen
  python tools/restore.py backups/2026-11-29_140500 orders tips -> nur diese Tabellen

Nutzt json_populate_recordset, damit Typen (jsonb, Arrays, Zeitstempel) korrekt sind.
Bereits vorhandene Zeilen (gleicher Primaerschluessel) bleiben unveraendert.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import setup_supabase as s  # noqa: E402
from backup import q  # noqa: E402

# Reihenfolge wegen Fremdschluesseln
ORDER = ["profiles", "devices", "app_settings", "orders", "push_subscriptions", "link_codes", "link_attempts", "tips", "tip_payouts",
         "points_ledger", "rewards", "vouchers", "recurring_orders", "weekly_reports", "chat_messages", "chat_reads"]


def main():
    s.load_env()
    folder = sys.argv[1]
    only = sys.argv[2:]
    files = {f[:-5] for f in os.listdir(os.path.join(folder, "tables")) if f.endswith(".json")}
    tables = [t for t in ORDER if t in files] + sorted(files - set(ORDER))
    for t in tables:
        if only and t not in only:
            continue
        rows = json.load(open(os.path.join(folder, "tables", f"{t}.json"), encoding="utf-8"))
        if not rows:
            continue
        data = json.dumps(rows, ensure_ascii=False).replace("'", "''")
        res = q(f"""set session_replication_role = replica;
          with ins as (insert into public."{t}" select * from json_populate_recordset(null::public."{t}", '{data}'::json) on conflict do nothing returning 1)
          select count(*) as n from ins;""")
        print(f"  {t:22} {res[0]['n'] if res else 0} Zeilen wiederhergestellt")
    q("set session_replication_role = origin;")


if __name__ == "__main__":
    main()
