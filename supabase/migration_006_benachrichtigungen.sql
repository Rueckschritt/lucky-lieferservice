-- Lucky Industries – Erweiterung 6: Benachrichtigungs-Einstellungen pro Geraet.
-- Rein additiv: neue Spalte + neue Funktionen. Keine Daten werden geaendert oder geloescht.

alter table public.devices add column if not exists notify_prefs jsonb not null default '{}'::jsonb;

-- {"mode": "wichtig" | "alles", "events": {"chat": true, "accepted": false, ...}}
create or replace function public.device_set_notify_prefs(p_token text, p_prefs jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v jsonb;
begin
  if jsonb_typeof(p_prefs) <> 'object' or coalesce(p_prefs->>'mode', 'wichtig') not in ('wichtig', 'alles')
     or (p_prefs ? 'events' and jsonb_typeof(p_prefs->'events') <> 'object') then
    raise exception 'Ungültige Einstellungen.';
  end if;
  v := jsonb_build_object('mode', coalesce(p_prefs->>'mode', 'wichtig'), 'events', coalesce(p_prefs->'events', '{}'::jsonb));
  update public.devices set notify_prefs = v where id = d.id;
  return v;
end $$;

create or replace function public.device_get_notify_prefs(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  return d.notify_prefs;
end $$;

-- Fuer die Edge Function: Einstellungen der Empfaenger-Geraete
create or replace function public.device_prefs(p_ids uuid[])
returns table (id uuid, notify_prefs jsonb, chat_push boolean, report_push boolean)
language sql stable security definer set search_path = public as $$
  select id, notify_prefs, chat_push, report_push from public.devices where id = any(p_ids);
$$;
revoke all on function public.device_prefs(uuid[]) from public, anon, authenticated;
grant execute on function public.device_prefs(uuid[]) to service_role;

grant execute on function public.device_set_notify_prefs(text, jsonb) to anon, authenticated;
grant execute on function public.device_get_notify_prefs(text) to anon, authenticated;
