-- Lucky Industries – Version 5: Mehrere Familien (Teil B: Trennung per RLS)
-- Erst ausfuehren, wenn die neue App-Version (mit unsichtbarer Anmeldung) online ist.
-- Danach sieht jedes Geraet nur noch die Daten der eigenen Familie.
-- Es werden nur Lese-/Schreib-REGELN ersetzt – keine Tabelle und keine Zeile wird geloescht.
--   python tools/run_sql.py supabase/migration_008_familien_rls.sql
begin;

-- Uebergang beenden: neue Zeilen gehoeren nur noch der Familie des Geraets (kein Rueckfall auf Lucky Industries)
create or replace function public._fam()
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(nullif(current_setting('lucky.family', true), '')::uuid, public.my_family())
$$;

-- alte Regeln "alle duerfen alles lesen" entfernen
drop policy if exists "settings aendern" on public.app_settings;
drop policy if exists "settings lesen" on public.app_settings;
drop policy if exists "chat lesen" on public.chat_messages;
drop policy if exists "chat gelesen lesen" on public.chat_reads;
drop policy if exists "orders aendern" on public.orders;
drop policy if exists "orders anlegen" on public.orders;
drop policy if exists "orders lesen" on public.orders;
drop policy if exists "punkte lesen" on public.points_ledger;
drop policy if exists "profiles lesen" on public.profiles;
drop policy if exists "wiederkehrend lesen" on public.recurring_orders;
drop policy if exists "rewards lesen" on public.rewards;
drop policy if exists "payouts lesen" on public.tip_payouts;
drop policy if exists "tips lesen" on public.tips;
drop policy if exists "vouchers lesen" on public.vouchers;
drop policy if exists "berichte lesen" on public.weekly_reports;

-- neue Regel: nur die eigene Familie (my_family() = Familie des angemeldeten Geraets)
do $$
declare t text;
begin
  foreach t in array array['app_settings', 'chat_messages', 'chat_reads', 'orders', 'points_ledger', 'profiles', 'recurring_orders',
                           'rewards', 'tip_payouts', 'tips', 'vouchers', 'weekly_reports'] loop
    execute format('drop policy if exists "familie lesen" on public.%I', t);
    execute format('create policy "familie lesen" on public.%I for select to authenticated using (family_id = (select public.my_family()))', t);
  end loop;
end $$;

drop policy if exists "familie bestellt" on public.orders;
create policy "familie bestellt" on public.orders for insert to authenticated
  with check (family_id = (select public.my_family()));
drop policy if exists "familie aendert auftraege" on public.orders;
create policy "familie aendert auftraege" on public.orders for update to authenticated
  using (family_id = (select public.my_family())) with check (family_id = (select public.my_family()));
drop policy if exists "familie aendert einstellungen" on public.app_settings;
create policy "familie aendert einstellungen" on public.app_settings for update to authenticated
  using (family_id = (select public.my_family())) with check (family_id = (select public.my_family()));

-- Tabellenrechte: ohne Anmeldung gar nichts; mit Anmeldung nur Lesen (+ Auftraege/Einstellungen schreiben)
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger, delete on all tables in schema public from authenticated;
revoke insert, update on all tables in schema public from authenticated;
grant insert, update on public.orders to authenticated;
grant update on public.app_settings to authenticated;
grant usage on sequence public.orders_id_seq to authenticated;

commit;
