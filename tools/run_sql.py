"""Fuehrt eine SQL-Datei (oder -q "SQL") im Supabase-Projekt aus. Zugangsdaten aus .env.

  python tools/run_sql.py supabase/migration_002_profile_tips.sql
  python tools/run_sql.py -q "select count(*) from orders"
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
import setup_supabase as s  # noqa: E402


def fill_placeholders(sql):
    """{{SUPABASE_URL}} / {{SUPABASE_KEY}} aus config.js einsetzen (oeffentliche Werte)."""
    if "{{" not in sql:
        return sql
    cfg = open(os.path.join(s.ROOT, "config.js"), encoding="utf-8").read()
    url = re.search(r'supabaseUrl:\s*"([^"]+)"', cfg).group(1)
    key = re.search(r'supabaseKey:\s*"([^"]+)"', cfg).group(1)
    return sql.replace("{{SUPABASE_URL}}", url).replace("{{SUPABASE_KEY}}", key)


def run(sql):
    sql = fill_placeholders(sql)
    s.load_env()
    ref = re.search(r"([a-z0-9]{20})", os.environ["SUPABASE_PROJECT_REF"]).group(1)
    return s.call("POST", f"/projects/{ref}/database/query", os.environ["SUPABASE_ACCESS_TOKEN"], {"query": sql})


if __name__ == "__main__":
    sql = sys.argv[2] if sys.argv[1] == "-q" else open(sys.argv[1], encoding="utf-8").read()
    try:
        print(json.dumps(run(sql), ensure_ascii=False, indent=1, default=str))
    except RuntimeError as e:
        sys.exit(f"FEHLER: {e}")
