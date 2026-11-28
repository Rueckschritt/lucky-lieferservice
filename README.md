# 🍀 Lucky Industries Lieferservice

Familien-Lieferdienst als PWA: Eltern (Auftraggeber) bestellen, der Lieferant bekommt eine Push-Nachricht,
liefert ab und wird bewertet.

- **Frontend:** reines HTML/CSS/JS (kein Build), gehostet auf GitHub Pages
- **Backend:** Supabase (Postgres + Realtime + Edge Function `send-push`)
- **Push:** echter Web Push (RFC 8291 + VAPID), ohne externe Bibliotheken
- Ohne Server-Konfiguration läuft die App im **Demo-Modus** (nur lokal)

## Server einrichten (einmalig, ca. 5 Minuten)

1. Auf https://supabase.com kostenlos registrieren → **New project** (Region z. B. Frankfurt).
2. Projekt-Referenz kopieren: steht in der Adresse `https://supabase.com/dashboard/project/<REFERENZ>`.
3. Access Token erstellen: https://supabase.com/dashboard/account/tokens → **Generate new token**.
4. Im Projektordner ausführen:

   ```
   python tools/setup_supabase.py
   ```

   Das Skript legt die Datenbank an, erzeugt die Push-Schlüssel, lädt die Edge Function hoch und füllt `config.js`.
5. `config.js` committen und pushen → GitHub Pages aktualisiert sich nach ~1 Minute.

### Manuell statt Skript
- **SQL Editor** → Inhalt von `supabase/schema.sql` einfügen → Run
- **Edge Functions** → Deploy new function → Name `send-push` → Inhalt von `supabase/functions/send-push/index.ts`,
  „Verify JWT“ ausschalten
- **Edge Functions → Secrets**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (aus `python tools/vapid.py`)
- `config.js`: Projekt-URL, Publishable/anon Key und `VAPID_PUBLIC_KEY` eintragen

## Lokal testen
```
python tools/devserver.py
```
→ http://localhost:8642 · Push-Kryptografie-Selbsttest: http://localhost:8642/tools/test-push.html

## Dateien
| Datei | Inhalt |
|---|---|
| `index.html`, `styles.css`, `js/` | App |
| `sw.js` | Service Worker (Offline + Push) |
| `supabase/schema.sql` | Tabellen, Regeln, Echtzeit |
| `supabase/functions/send-push/index.ts` | Push-Versand |
| `tools/` | Setup, Dev-Server, Icon-Generator, Tests |
