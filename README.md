# 🍀 Lucky Industries Lieferservice

Familien-Lieferdienst als PWA: Eltern (Auftraggeber) bestellen, der Lieferant bekommt eine Push-Nachricht,
liefert ab und wird bewertet.

- **Frontend:** reines HTML/CSS/JS (kein Build), gehostet auf GitHub Pages
- **Backend:** Supabase (Postgres + Realtime + Edge Function `send-push`)
- **Push:** echter Web Push (RFC 8291 + VAPID), ohne externe Bibliotheken
- Ohne Server-Konfiguration läuft die App im **Demo-Modus** (nur lokal)

## Neu in Version 6
- **Café-Karte** (`menu_items`, `menu_specials`) und **Rezeptbuch** (`recipes`), **Familien-Pinnwand** (`family_notes`), **Bewertungs-Pinnwand** (`orders.wall*`): `js/v8.js`
- **Siri & Kurzbefehle**: Edge Function `shortcut-order`, Schlüssel nur als Hash (`shortcut_keys`), max. 3 Bestellungen pro Minute. Bestell-Link: `?bestellen=kaffee`
- **Lucky Wrapped, Lieferanten-Ausweis, Streak-Kalender**: `js/v9.js`; **Monatsabrechnung** als PDF ohne Fremdbibliothek: `js/pdf.js`
- Datenbank: `supabase/migration_011_v6.sql`. Test: `python tools/test_v6.py`

## Neu in Version 5.1: Jedes Gerät handelt nur als sein Profil
- Besteller ist immer das Profil des Geräts (keine Auswahl „Wer bestellt?“), oben steht „👤 Name“.
- Bewerten und Stornieren nur durch den Besteller selbst; Lieferant setzt Status und sich selbst als Lieferant.
- Abgesichert in der Datenbank (`orders_before_write` + `my_profile()`), auch gegen direkte API-Aufrufe:
  `supabase/migration_010_eigenes_profil.sql`. Test: `python tools/test_eigenes_profil.py`

## Neu in Version 5: Mehrere Familien
- Jedes Gerät meldet sich unsichtbar an (Supabase Auth, anonym). Die Datenbank trennt Familien per RLS:
  jede Familie sieht nur ihre eigenen Daten (`my_family()`), Server-Funktionen prüfen zusätzlich die Familie.
- Neue Besucher: „Neue Familie gründen“ oder „Familie beitreten“ (6-stelliger Code / QR, 24 Std. gültig).
- Auftragsnummern pro Familie (`orders.number`, neue Familien starten bei #LI-0001).
- Mehr → Familie: einladen, Mitglieder verwalten, verlassen, löschen (doppelte Abfrage + Name eintippen).
- Datenschutz-Seite, „Feedback geben 💬“ (Tabelle `feedback`, nur per SQL/Admin lesbar), Admin-Statistik (`app_admins`).
- Datenbank: `supabase/migration_007_familien.sql` (Daten zuordnen) und `supabase/migration_008_familien_rls.sql` (Trennung).
- Feedback lesen: `python tools/run_sql.py -q "select created_at, mood, body from feedback order by 1 desc"`

## Neu in Version 3
- Schnellbestellung mit automatischen Favoriten (große Kacheln, „⚙️ Anpassen“, 5 Sek. Rückgängig)
- Wiederkehrende Aufträge (pg_cron, jede Minute; Zeitzone Europe/Berlin)
- Foto beim Abliefern (privater Storage-Bucket, nur über signierte Links der Edge Function `family-photo`)
- Speed-Rekorde, kompakte Lieferverfolgung, Saison-Themes, Sounds je Priorität
- Wochenbericht (Sonntag 18 Uhr, pg_cron + pg_net), Punkte, Shop & Gutscheine
- Datenbank: `supabase/migration_003_v3.sql`

## Neu in Version 2
- **Profile & verknüpfte Geräte:** Jede Person hat ein Profil (z. B. „Oskar“, „Mama“). Weitere Geräte verbindet man
  unter Mehr → „Gerät verknüpfen“ (6-stelliger Code + QR, 10 Min. gültig). Push geht an alle Geräte des Profils.
  Abgesichert über Geräte-Token (nur als Hash gespeichert) und Server-Funktionen; Tabellen sind per RLS gesperrt.
- **Trinkgeld:** Nur zum Mitschreiben – das Geld gibt es in bar. Kassenbuch, Teilbeträge, Statistik, Abzeichen.
- Datenbank-Änderungen: `supabase/migration_002_profile_tips.sql` (`python tools/run_sql.py <datei>`).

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
