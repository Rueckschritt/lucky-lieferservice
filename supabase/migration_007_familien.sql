-- Lucky Industries – Version 5: Mehrere Familien (Teil A)
-- Nur Ergaenzungen und Daten-Zuordnung. Es wird KEINE Tabelle geloescht oder neu angelegt,
-- bestehende Zeilen bleiben unveraendert – sie bekommen nur die Familie #1 "Lucky Industries".
-- Alles in EINER Transaktion: bei einem Fehler wird nichts geaendert.
--   python tools/run_sql.py supabase/migration_007_familien.sql
begin;

-- ------------------------------------------------------------------ Familien
create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  order_seq integer not null default 0,
  created_by_auth uuid
);
alter table public.families enable row level security;

-- Familie #1: Lucky Industries (alle bisherigen Daten). Zaehler = hoechste bisherige Auftragsnummer.
insert into public.families (id, name, created_at, order_seq)
select 'f0000000-0000-4000-a000-000000000001', 'Lucky Industries',
       coalesce((select min(created_at) from public.profiles), now()),
       coalesce((select max(id) from public.orders), 0)
where not exists (select 1 from public.families where id = 'f0000000-0000-4000-a000-000000000001');

-- Unsichtbare Anmeldung: welches Supabase-Auth-Konto gehoert zu welchem Geraet
alter table public.devices add column if not exists auth_uid uuid;
create index if not exists devices_auth_uid_idx on public.devices (auth_uid);

-- family_id in allen Datentabellen (bestehende Zeilen -> Lucky Industries)
set local session_replication_role = replica;  -- Trigger beim Zuordnen nicht ausloesen
do $$
declare t text;
begin
  foreach t in array array['profiles', 'devices', 'orders', 'app_settings', 'chat_messages', 'chat_reads', 'points_ledger',
                           'recurring_orders', 'rewards', 'tips', 'tip_payouts', 'vouchers', 'weekly_reports',
                           'push_subscriptions', 'link_codes'] loop
    execute format('alter table public.%I add column if not exists family_id uuid references public.families(id) on delete cascade', t);
    execute format('update public.%I set family_id = %L where family_id is null', t, 'f0000000-0000-4000-a000-000000000001');
    execute format('create index if not exists %I on public.%I (family_id)', t || '_family_idx', t);
  end loop;
end $$;

-- Auftragsnummer pro Familie: bisherige Auftraege behalten ihre Nummer (#LI-0001 = id 1 usw.)
alter table public.orders add column if not exists number integer;
update public.orders set number = id where number is null;
set local session_replication_role = origin;
create unique index if not exists orders_family_number_uniq on public.orders (family_id, number);

-- Eindeutigkeiten jetzt pro Familie statt global
alter table public.app_settings drop constraint if exists app_settings_pkey;
alter table public.app_settings add constraint app_settings_pkey primary key (family_id, key);
alter table public.weekly_reports drop constraint if exists weekly_reports_week_start_key;
create unique index if not exists weekly_reports_family_week_uniq on public.weekly_reports (family_id, week_start);
drop index if exists public.profiles_name_uniq;
create unique index if not exists profiles_family_name_uniq on public.profiles (family_id, lower(btrim(name)));

-- Fehlversuche (Code-Raten): pro Anmeldung zaehlen
alter table public.link_attempts add column if not exists auth_uid uuid;
alter table public.link_attempts add column if not exists kind text not null default 'link';
create index if not exists link_attempts_at_idx on public.link_attempts (at);

-- ------------------------------------------------------------------ neue Tabellen (alle gesperrt, nur ueber Server-Funktionen)
create table if not exists public.family_invites (
  code text primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  uses integer not null default 0
);
create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  family_id uuid references public.families(id) on delete set null,
  profile_id uuid references public.profiles(id) on delete set null,
  role text,
  mood text,
  body text not null,
  app_version text
);
create table if not exists public.app_admins (
  profile_id uuid primary key references public.profiles(id) on delete cascade
);
create table if not exists public.photo_uploads (
  path text primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.photo_trash (
  path text primary key,
  added_at timestamptz not null default now()
);
alter table public.family_invites enable row level security;
alter table public.feedback enable row level security;
alter table public.app_admins enable row level security;
alter table public.photo_uploads enable row level security;
alter table public.photo_trash enable row level security;
revoke all on public.family_invites, public.feedback, public.app_admins, public.photo_uploads, public.photo_trash from anon, authenticated;
revoke all on public.families from anon, authenticated;
grant select on public.families to authenticated;

-- Admin-Statistik nur fuer Oskar
insert into public.app_admins (profile_id) values ('9ee334c2-44c2-4233-baa0-9ebbf21cddf2') on conflict do nothing;

-- Vorhandene Fotos gehoeren Lucky Industries
insert into public.photo_uploads (path, family_id)
select name, 'f0000000-0000-4000-a000-000000000001' from storage.objects where bucket_id = 'delivery-photos'
on conflict do nothing;

-- ------------------------------------------------------------------ Familie des Aufrufers
-- my_family(): Familie des angemeldeten (anonymen) Auth-Kontos – Grundlage aller Lese-Regeln (RLS)
create or replace function public.my_family()
returns uuid language sql stable security definer set search_path = public as $$
  select family_id from public.devices where auth.uid() is not null and auth_uid = auth.uid() order by last_seen desc limit 1
$$;

-- _fam(): Familie fuer neue Zeilen. In Server-Funktionen setzt _me() die Familie des Geraete-Tokens,
-- sonst gilt die Familie des angemeldeten Geraets.
-- UEBERGANG bis Teil B: Geraete mit der alten App (noch ohne Anmeldung) schreiben weiter in Lucky Industries.
create or replace function public._fam()
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(nullif(current_setting('lucky.family', true), '')::uuid, public.my_family(),
                  'f0000000-0000-4000-a000-000000000001'::uuid)
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'devices', 'orders', 'app_settings', 'chat_messages', 'chat_reads', 'points_ledger',
                           'recurring_orders', 'rewards', 'tips', 'tip_payouts', 'vouchers', 'weekly_reports',
                           'push_subscriptions', 'link_codes'] loop
    execute format('alter table public.%I alter column family_id set default public._fam()', t);
    execute format('alter table public.%I alter column family_id set not null', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ Geraet / Sitzung
create or replace function public._me(p_token text)
returns public.devices language plpgsql security definer set search_path = public as $$
declare d public.devices;
begin
  select * into d from public.devices where token_hash = public._hash(p_token);
  if not found then raise exception 'Dieses Gerät ist nicht (mehr) verknüpft.' using errcode = '28000'; end if;
  perform set_config('lucky.family', d.family_id::text, true);
  -- unsichtbare Anmeldung mit diesem Geraet verbinden (ohne Zutun, ohne neuen Code)
  if auth.uid() is not null and d.auth_uid is distinct from auth.uid() then
    update public.devices set auth_uid = null where auth_uid = auth.uid() and id <> d.id;
    update public.devices set auth_uid = auth.uid() where id = d.id;
    d.auth_uid := auth.uid();
  end if;
  return d;
end $$;

create or replace function public._courier(p_token text)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles;
begin
  select * into p from public.profiles where id = d.profile_id;
  if p.role <> 'lieferant' then raise exception 'Nur für den Lieferanten.' using errcode = '28000'; end if;
  return p;
end $$;

create or replace function public._parent(p_token text)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles;
begin
  select * into p from public.profiles where id = d.profile_id;
  if p.role <> 'auftraggeber' then raise exception 'Nur für Auftraggeber.' using errcode = '28000'; end if;
  return p;
end $$;

create or replace function public._session(d public.devices, p_token text default null)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'token', p_token,
    'device', json_build_object('id', d.id, 'name', d.name, 'kind', d.kind, 'push_enabled', d.push_enabled),
    'profile', (select json_build_object('id', p.id, 'name', p.name, 'role', p.role,
                       'is_admin', exists (select 1 from public.app_admins a where a.profile_id = p.id))
                from public.profiles p where p.id = d.profile_id),
    'family', (select json_build_object('id', f.id, 'name', f.name) from public.families f where f.id = d.family_id)
  );
$$;

create or replace function public._device_new(p_profile uuid, p_family uuid, p_name text, p_kind text, p_token text)
returns public.devices language plpgsql security definer set search_path = public as $$
declare v public.devices;
begin
  if auth.uid() is not null then update public.devices set auth_uid = null where auth_uid = auth.uid(); end if;
  insert into public.devices (profile_id, family_id, name, kind, token_hash, auth_uid)
    values (p_profile, p_family, left(coalesce(nullif(btrim(p_name), ''), 'Gerät'), 40), left(coalesce(p_kind, 'pc'), 20),
            public._hash(p_token), auth.uid())
    returning * into v;
  perform set_config('lucky.family', p_family::text, true);
  return v;
end $$;

-- Schutz gegen Code-Raten: max. 8 Fehlversuche pro Geraet und 60 insgesamt in 15 Minuten
create or replace function public._attempt_guard(p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare n_me int; n_all int;
begin
  select count(*) filter (where auth.uid() is not null and auth_uid = auth.uid()), count(*) into n_me, n_all
    from public.link_attempts where not ok and kind = p_kind and at > now() - interval '15 minutes';
  if n_me >= 8 or n_all >= 60 then
    raise exception 'Zu viele falsche Versuche. Bitte in 15 Minuten nochmal.' using errcode = '54000';
  end if;
end $$;

create or replace function public.device_hello(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  update public.devices set last_seen = now() where id = d.id;
  return public._session(d);
end $$;

create or replace function public.token_profile(p_token text)
returns json language plpgsql stable security definer set search_path = public as $$
declare d public.devices; p public.profiles;
begin
  select * into d from public.devices where token_hash = public._hash(p_token);
  if not found then return null; end if;
  select * into p from public.profiles where id = d.profile_id;
  return json_build_object('device_id', d.id, 'profile_id', p.id, 'name', p.name, 'role', p.role, 'family_id', d.family_id);
end $$;

-- ------------------------------------------------------------------ Geraete verknuepfen (innerhalb eines Profils)
create or replace function public.link_create(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v_code text; v_exp timestamptz := now() + interval '10 minutes';
begin
  delete from public.link_codes where expires_at < now() - interval '1 day';
  update public.link_codes set expires_at = now() where profile_id = d.profile_id and used_at is null and expires_at > now();
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.link_codes where code = v_code);
  end loop;
  insert into public.link_codes (code, profile_id, created_by, expires_at, family_id) values (v_code, d.profile_id, d.id, v_exp, d.family_id);
  return json_build_object('code', v_code, 'expires_at', v_exp);
end $$;

-- Fehler werden als {error} zurueckgegeben (nicht geworfen), damit der Fehlversuch gespeichert bleibt
create or replace function public.link_redeem(p_code text, p_device_name text, p_kind text)
returns json language plpgsql security definer set search_path = public as $$
declare v_lc public.link_codes; v_token text := public._new_token(); v_dev public.devices;
begin
  perform public._attempt_guard('link');
  select * into v_lc from public.link_codes
    where code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') and used_at is null and expires_at > now()
    for update;
  if not found then
    insert into public.link_attempts (ok, kind, auth_uid) values (false, 'link', auth.uid());
    return json_build_object('error', 'Code ungültig oder abgelaufen.');
  end if;
  update public.link_codes set used_at = now() where code = v_lc.code;
  insert into public.link_attempts (ok, kind, auth_uid) values (true, 'link', auth.uid());
  v_dev := public._device_new(v_lc.profile_id, v_lc.family_id, p_device_name, p_kind, v_token);
  return public._session(v_dev, v_token);
end $$;

-- ------------------------------------------------------------------ Familie gruenden / beitreten
create or replace function public.family_create(p_family_name text, p_name text, p_role text, p_device_name text, p_kind text)
returns json language plpgsql security definer set search_path = public as $$
declare v_fam public.families; v_profile public.profiles; v_token text := public._new_token(); v_dev public.devices;
begin
  p_name := btrim(coalesce(p_name, ''));
  p_family_name := btrim(coalesce(p_family_name, ''));
  if auth.uid() is null then raise exception 'Anmeldung fehlgeschlagen – bitte die App neu laden.' using errcode = '28000'; end if;
  if p_role not in ('auftraggeber', 'lieferant') then raise exception 'Ungültige Rolle'; end if;
  if char_length(p_family_name) not between 1 and 40 then raise exception 'Bitte einen Familiennamen (1–40 Zeichen) eingeben.'; end if;
  if char_length(p_name) not between 1 and 30 then raise exception 'Bitte einen Namen (1–30 Zeichen) eingeben.'; end if;
  -- Spam-Schutz
  if (select count(*) from public.families where created_by_auth = auth.uid() and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Von diesem Gerät wurden heute schon genug Familien gegründet.' using errcode = '54000';
  end if;
  if (select count(*) from public.families where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Gerade werden sehr viele Familien gegründet. Bitte später nochmal.' using errcode = '54000';
  end if;
  insert into public.families (name, created_by_auth) values (p_family_name, auth.uid()) returning * into v_fam;
  perform set_config('lucky.family', v_fam.id::text, true);
  insert into public.app_settings (family_id, key, value)
    values (v_fam.id, 'family', jsonb_build_object(
      'names', case when p_role = 'auftraggeber' then jsonb_build_array(p_name) else '[]'::jsonb end,
      'pinHash', null, 'reminders', jsonb_build_array(1440, 60)));
  insert into public.profiles (name, role, family_id) values (p_name, p_role, v_fam.id) returning * into v_profile;
  v_dev := public._device_new(v_profile.id, v_fam.id, p_device_name, p_kind, v_token);
  return public._session(v_dev, v_token);
end $$;

-- Code pruefen (zeigt nur den Familiennamen)
create or replace function public.family_invite_check(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare v public.family_invites; v_name text;
begin
  if auth.uid() is null then raise exception 'Anmeldung fehlgeschlagen – bitte die App neu laden.' using errcode = '28000'; end if;
  perform public._attempt_guard('invite');
  select * into v from public.family_invites
    where code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') and expires_at > now() and uses < 20;
  if not found then
    insert into public.link_attempts (ok, kind, auth_uid) values (false, 'invite', auth.uid());
    return json_build_object('error', 'Einladungscode ungültig oder abgelaufen.');
  end if;
  select name into v_name from public.families where id = v.family_id;
  return json_build_object('family_name', v_name, 'expires_at', v.expires_at,
    'pin', (select (value->>'pinHash') is not null from public.app_settings where family_id = v.family_id and key = 'family'),
    'profiles', (select coalesce(json_agg(json_build_object('name', name, 'role', role) order by created_at), '[]'::json)
                 from public.profiles where family_id = v.family_id));
end $$;

drop function if exists public.profile_create(text, text, text, text, text);
create or replace function public.profile_create(p_name text, p_role text, p_device_name text, p_kind text,
                                                 p_pin_hash text default null, p_invite text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_inv public.family_invites; v_pin text; v_profile public.profiles; v_token text := public._new_token();
  v_dev public.devices; v_names jsonb;
begin
  p_name := btrim(coalesce(p_name, ''));
  if p_role not in ('auftraggeber', 'lieferant') then raise exception 'Ungültige Rolle'; end if;
  if char_length(p_name) < 1 or char_length(p_name) > 30 then raise exception 'Bitte einen Namen (1–30 Zeichen) eingeben.'; end if;
  if auth.uid() is null then raise exception 'Anmeldung fehlgeschlagen – bitte die App neu laden.' using errcode = '28000'; end if;
  if p_invite is null then raise exception 'Zum Beitreten brauchst du einen Einladungscode der Familie.' using errcode = '28000'; end if;
  perform public._attempt_guard('invite');
  select * into v_inv from public.family_invites
    where code = regexp_replace(p_invite, '\D', '', 'g') and expires_at > now() and uses < 20 for update;
  if not found then
    insert into public.link_attempts (ok, kind, auth_uid) values (false, 'invite', auth.uid());
    return json_build_object('error', 'Einladungscode ungültig oder abgelaufen.');
  end if;
  perform set_config('lucky.family', v_inv.family_id::text, true);
  if p_role = 'auftraggeber' then
    select value->>'pinHash' into v_pin from public.app_settings where family_id = v_inv.family_id and key = 'family';
    if v_pin is not null and v_pin <> coalesce(p_pin_hash, '') then raise exception 'Falsche Eltern-PIN.' using errcode = '28000'; end if;
  end if;
  if exists (select 1 from public.profiles where family_id = v_inv.family_id and lower(btrim(name)) = lower(p_name)) then
    raise exception 'Das Profil „%“ gibt es in dieser Familie schon. Bitte auf dem Gerät von „%“ unter Mehr → „Gerät verknüpfen“ einen Code holen.', p_name, p_name using errcode = '23505';
  end if;
  insert into public.link_attempts (ok, kind, auth_uid) values (true, 'invite', auth.uid());
  update public.family_invites set uses = uses + 1 where code = v_inv.code;
  insert into public.profiles (name, role, family_id) values (p_name, p_role, v_inv.family_id) returning * into v_profile;
  v_dev := public._device_new(v_profile.id, v_inv.family_id, p_device_name, p_kind, v_token);
  if p_role = 'auftraggeber' then
    select coalesce(value->'names', '[]'::jsonb) into v_names from public.app_settings where family_id = v_inv.family_id and key = 'family';
    if not v_names ? p_name then
      update public.app_settings set value = jsonb_set(value, '{names}', v_names || to_jsonb(p_name)), updated_at = now()
        where family_id = v_inv.family_id and key = 'family';
    end if;
  end if;
  -- Alle in der Familie sehen, wer neu dazugekommen ist
  insert into public.chat_messages (family_id, profile_id, author, body, notified)
    values (v_inv.family_id, null, '🍀 Lucky Industries', '👋 ' || p_name || ' ist der Familie beigetreten (' ||
            case when p_role = 'lieferant' then '🛵 Lieferant' else '👑 Auftraggeber' end || ').', true);
  return public._session(v_dev, v_token);
end $$;

-- Wer darf einladen/verwalten? Auftraggeber – oder alle, wenn es (noch) keinen Auftraggeber gibt.
create or replace function public._can_manage(p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select p.role = 'auftraggeber'
      or not exists (select 1 from public.profiles x where x.family_id = p.family_id and x.role = 'auftraggeber');
$$;

create or replace function public.family_invite_create(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles; v_code text; v_exp timestamptz := now() + interval '24 hours';
begin
  select * into p from public.profiles where id = d.profile_id;
  if not public._can_manage(p) then raise exception 'Einladen können die Auftraggeber der Familie.' using errcode = '28000'; end if;
  delete from public.family_invites where expires_at < now() - interval '1 day';
  delete from public.family_invites where family_id = d.family_id;
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.family_invites where code = v_code);
  end loop;
  insert into public.family_invites (code, family_id, created_by, expires_at) values (v_code, d.family_id, p.id, v_exp);
  return json_build_object('code', v_code, 'expires_at', v_exp);
end $$;

create or replace function public.family_invite_stop(p_token text)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles;
begin
  select * into p from public.profiles where id = d.profile_id;
  if not public._can_manage(p) then raise exception 'Nur für Auftraggeber.' using errcode = '28000'; end if;
  delete from public.family_invites where family_id = d.family_id;
end $$;

create or replace function public.family_info(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles; v_manage boolean;
begin
  select * into p from public.profiles where id = d.profile_id;
  v_manage := public._can_manage(p);
  return json_build_object(
    'family', (select json_build_object('id', f.id, 'name', f.name, 'created_at', f.created_at) from public.families f where f.id = d.family_id),
    'me', p.id,
    'can_manage', v_manage,
    'members', (select coalesce(json_agg(json_build_object(
        'id', x.id, 'name', x.name, 'role', x.role, 'created_at', x.created_at, 'is_me', x.id = p.id,
        'devices', (select count(*) from public.devices dv where dv.profile_id = x.id),
        'last_seen', (select max(last_seen) from public.devices dv where dv.profile_id = x.id)
      ) order by x.role, x.created_at), '[]'::json) from public.profiles x where x.family_id = d.family_id),
    'invite', case when v_manage then (select json_build_object('code', i.code, 'expires_at', i.expires_at, 'uses', i.uses)
                 from public.family_invites i where i.family_id = d.family_id and i.expires_at > now() order by i.created_at desc limit 1) end
  );
end $$;

create or replace function public.family_rename(p_token text, p_name text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles;
begin
  select * into p from public.profiles where id = d.profile_id;
  if not public._can_manage(p) then raise exception 'Nur für Auftraggeber.' using errcode = '28000'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'Bitte einen Namen (1–40 Zeichen).'; end if;
  update public.families set name = btrim(p_name) where id = d.family_id;
  return json_build_object('id', d.family_id, 'name', btrim(p_name));
end $$;

-- Profil aus der Familie entfernen (inkl. Geraete, Push, Punkte) – Auftraege bleiben mit Namen erhalten
create or replace function public._profile_drop(p_profile uuid)
returns void language plpgsql security definer set search_path = public as $$
declare x public.profiles; v_names jsonb;
begin
  select * into x from public.profiles where id = p_profile;
  if not found then return; end if;
  if x.role = 'auftraggeber' then
    select coalesce(value->'names', '[]'::jsonb) into v_names from public.app_settings where family_id = x.family_id and key = 'family';
    update public.app_settings set value = jsonb_set(value, '{names}',
        (select coalesce(jsonb_agg(n), '[]'::jsonb) from jsonb_array_elements(v_names) n where n <> to_jsonb(x.name))), updated_at = now()
      where family_id = x.family_id and key = 'family';
  end if;
  delete from public.profiles where id = x.id;
end $$;

create or replace function public._family_drop(p_family uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.photo_trash (path) select path from public.photo_uploads where family_id = p_family on conflict do nothing;
  get diagnostics n = row_count;
  delete from public.families where id = p_family;
  return n;
end $$;

create or replace function public.member_remove(p_token text, p_profile uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles;
begin
  select * into p from public.profiles where id = d.profile_id;
  if not public._can_manage(p) then raise exception 'Nur Auftraggeber können Mitglieder entfernen.' using errcode = '28000'; end if;
  if p_profile = p.id then raise exception 'Dich selbst entfernst du mit „Familie verlassen“.'; end if;
  if not exists (select 1 from public.profiles where id = p_profile and family_id = d.family_id) then
    raise exception 'Mitglied nicht gefunden.';
  end if;
  perform public._profile_drop(p_profile);
end $$;

create or replace function public.family_leave(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v_photos int := 0; v_gone boolean := false;
begin
  perform public._profile_drop(d.profile_id);
  if not exists (select 1 from public.profiles where family_id = d.family_id) then
    v_photos := public._family_drop(d.family_id);
    v_gone := true;
  end if;
  return json_build_object('family_deleted', v_gone, 'photos', v_photos);
end $$;

-- Familie komplett loeschen: nur Auftraggeber, zur Sicherheit muss der Familienname eingetippt werden
create or replace function public.family_delete(p_token text, p_confirm text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles; f public.families; v_photos int;
begin
  select * into p from public.profiles where id = d.profile_id;
  select * into f from public.families where id = d.family_id;
  if not public._can_manage(p) then raise exception 'Nur Auftraggeber können die Familie löschen.' using errcode = '28000'; end if;
  if lower(btrim(coalesce(p_confirm, ''))) <> lower(btrim(f.name)) then
    raise exception 'Der eingetippte Name passt nicht zu „%“.', f.name;
  end if;
  v_photos := public._family_drop(f.id);
  return json_build_object('family_deleted', true, 'photos', v_photos);
end $$;

-- ------------------------------------------------------------------ Feedback & Admin-Statistik
create or replace function public.feedback_send(p_token text, p_body text, p_mood text default null, p_version text default null)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles;
begin
  select * into p from public.profiles where id = d.profile_id;
  if char_length(btrim(coalesce(p_body, ''))) not between 3 and 2000 then raise exception 'Bitte 3 bis 2000 Zeichen schreiben.'; end if;
  if (select count(*) from public.feedback where profile_id = p.id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Danke! Du hast gerade schon viel Feedback geschickt – bitte später wieder.' using errcode = '54000';
  end if;
  insert into public.feedback (family_id, profile_id, role, mood, body, app_version)
    values (d.family_id, p.id, p.role, left(nullif(btrim(coalesce(p_mood, '')), ''), 8), btrim(left(p_body, 2000)), left(p_version, 20));
end $$;

-- Nur Zahlen, keine Inhalte anderer Familien (Feedback ist an dich gerichtet)
create or replace function public.admin_stats(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  if not exists (select 1 from public.app_admins where profile_id = d.profile_id) then
    raise exception 'Nur für den Admin.' using errcode = '28000';
  end if;
  return json_build_object(
    'families', (select count(*) from public.families),
    'families_active_7d', (select count(distinct family_id) from public.orders where created_at > now() - interval '7 days'),
    'families_new_7d', (select count(*) from public.families where created_at > now() - interval '7 days'),
    'members', (select count(*) from public.profiles),
    'devices', (select count(*) from public.devices),
    'orders_total', (select count(*) from public.orders),
    'per_day', (select coalesce(json_agg(json_build_object('day', g.day, 'orders', coalesce(o.n, 0), 'families', coalesce(o.f, 0)) order by g.day), '[]'::json)
                from (select generate_series((now() at time zone 'Europe/Berlin')::date - 29, (now() at time zone 'Europe/Berlin')::date, interval '1 day')::date as day) g
                left join (select (created_at at time zone 'Europe/Berlin')::date as day, count(*) n, count(distinct family_id) f
                           from public.orders where created_at > now() - interval '31 days' group by 1) o on o.day = g.day),
    'feedback', (select coalesce(json_agg(json_build_object('id', id, 'created_at', created_at, 'role', role, 'mood', mood, 'body', body, 'version', app_version) order by created_at desc), '[]'::json)
                 from (select * from public.feedback order by created_at desc limit 100) x)
  );
end $$;

-- ------------------------------------------------------------------ Fotos (nur fuer die Edge Function)
create or replace function public.photo_register(p_family uuid, p_path text)
returns void language sql security definer set search_path = public as $$
  insert into public.photo_uploads (path, family_id) values (p_path, p_family) on conflict do nothing;
$$;
create or replace function public.photo_allowed(p_family uuid, p_paths text[])
returns setof text language sql stable security definer set search_path = public as $$
  select path from public.photo_uploads where family_id = p_family and path = any(p_paths);
$$;
create or replace function public.photo_trash_list()
returns setof text language sql stable security definer set search_path = public as $$
  select path from public.photo_trash order by added_at limit 500;
$$;
create or replace function public.photo_trash_done(p_paths text[])
returns void language sql security definer set search_path = public as $$
  delete from public.photo_trash where path = any(p_paths);
$$;

-- ------------------------------------------------------------------ Auftraege
-- Nummer pro Familie (laeuft vor orders_before_write, weil alphabetisch frueher)
create or replace function public.orders_assign_number()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.families set order_seq = order_seq + 1 where id = new.family_id returning order_seq into new.number;
  if new.number is null then raise exception 'Familie nicht gefunden.' using errcode = '28000'; end if;
  return new;
end $$;
drop trigger if exists orders_assign_number on public.orders;
create trigger orders_assign_number before insert on public.orders for each row execute function public.orders_assign_number();

create or replace function public.orders_before_write()
returns trigger language plpgsql as $$
declare v_start timestamptz;
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    if new.starts_at is not null and new.starts_at > now() + interval '30 seconds' then
      v_start := new.starts_at;
      new.status := 'geplant';
    else
      v_start := now();
      new.status := 'angefordert';
    end if;
    new.starts_at := v_start;
    new.deadline := case when new.timer_kind = 'kein' then null
                         else v_start + make_interval(secs => new.time_limit_sec::double precision) end;
    new.notified := '{}';
    new.accepted_at := null; new.en_route_at := null; new.delivered_at := null; new.cancelled_at := null;
    new.rating := null; new.rating_comment := null; new.rated_at := null;
    new.study_state := null; new.study_started_at := null; new.study_elapsed_sec := 0; new.snooze_until := null;
  else
    new.family_id  := old.family_id;
    new.number     := old.number;
    new.created_at := old.created_at;
    new.starts_at  := old.starts_at;
    new.timer_kind := old.timer_kind;
    new.time_limit_sec := old.time_limit_sec;
    new.deadline   := old.deadline;
    new.notified   := case when current_user in ('anon', 'authenticated') then old.notified else new.notified end;
    if new.status is distinct from old.status then
      if old.status = 'geplant' and new.status = 'angefordert' then
        new.starts_at := now();
        if old.timer_kind = 'minuten' then new.deadline := now() + make_interval(secs => old.time_limit_sec::double precision); end if;
      end if;
      if new.status = 'angenommen' then new.accepted_at := now(); end if;
      if new.status = 'unterwegs' then
        new.en_route_at := now();
        new.accepted_at := coalesce(old.accepted_at, now());
      end if;
      if new.status = 'abgeliefert' then
        new.delivered_at := now();
        new.accepted_at  := coalesce(old.accepted_at, now());
        new.en_route_at  := coalesce(old.en_route_at, now());
        if new.study_state = 'laeuft' then
          new.study_elapsed_sec := new.study_elapsed_sec + extract(epoch from now() - coalesce(new.study_started_at, now()))::int;
        end if;
        new.study_state := case when new.study_state is null then null else 'fertig' end;
        new.snooze_until := null;
      end if;
      if new.status = 'storniert' then new.cancelled_at := now(); end if;
    else
      new.accepted_at := old.accepted_at; new.en_route_at := old.en_route_at;
      new.delivered_at := old.delivered_at; new.cancelled_at := old.cancelled_at;
    end if;
    if new.rating is distinct from old.rating and new.rating is not null then
      new.rated_at := now();
    end if;
  end if;
  return new;
end $$;

create or replace function public.orders_award_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_to uuid; v_dur double precision; v_best double precision;
begin
  if new.voucher_id is not null then return new; end if;
  v_to := coalesce(new.courier_profile_id,
                   (select id from public.profiles where role = 'lieferant' and family_id = new.family_id order by created_at limit 1));
  if v_to is null then return new; end if;
  if new.status = 'abgeliefert' and old.status is distinct from 'abgeliefert' then
    insert into public.points_ledger (family_id, profile_id, delta, reason, order_id) values (new.family_id, v_to, 10, 'Lieferung', new.id);
    if new.deadline is null or new.delivered_at <= new.deadline then
      insert into public.points_ledger (family_id, profile_id, delta, reason, order_id) values (new.family_id, v_to, 5, 'Pünktlich', new.id);
    end if;
    if new.priority = 'sofort' then
      insert into public.points_ledger (family_id, profile_id, delta, reason, order_id) values (new.family_id, v_to, 10, 'SOFORT!-Auftrag', new.id);
    end if;
    if new.timer_kind = 'minuten' then
      v_dur := extract(epoch from new.delivered_at - coalesce(new.starts_at, new.created_at));
      select min(extract(epoch from delivered_at - coalesce(starts_at, created_at))) into v_best from public.orders
        where family_id = new.family_id and category = new.category and status = 'abgeliefert' and id <> new.id
          and delivered_at is not null and timer_kind = 'minuten';
      if v_best is not null and v_dur < v_best then
        insert into public.points_ledger (family_id, profile_id, delta, reason, order_id) values (new.family_id, v_to, 15, 'Neuer Rekord', new.id);
      end if;
    end if;
  end if;
  if new.rating = 5 and old.rating is distinct from 5 then
    insert into public.points_ledger (family_id, profile_id, delta, reason, order_id) values (new.family_id, v_to, 5, '5 Sterne', new.id);
  end if;
  return new;
end $$;

create or replace function public.order_check_item(p_token text, p_order_id bigint, p_index integer, p_done boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v jsonb;
begin
  update public.orders set checklist = jsonb_set(checklist, array[p_index::text, 'done'], to_jsonb(p_done))
    where id = p_order_id and family_id = d.family_id and p_index >= 0 and p_index < jsonb_array_length(checklist)
    returning checklist into v;
  if v is null then raise exception 'Punkt nicht gefunden.'; end if;
  return v;
end $$;

create or replace function public.order_snooze(p_token text, p_order_id bigint, p_until timestamptz)
returns public.orders language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token); o public.orders;
begin
  if p_until <= now() or p_until > now() + interval '14 days' then raise exception 'Ungültige Zeit.'; end if;
  update public.orders set snooze_until = p_until
    where id = p_order_id and family_id = c.family_id and timer_kind in ('frist', 'kein') and status in ('angefordert', 'angenommen', 'unterwegs')
    returning * into o;
  if not found then raise exception 'Erinnern geht nur bei offenen Aufträgen ohne Minuten-Timer.'; end if;
  return o;
end $$;

create or replace function public.order_study(p_token text, p_order_id bigint, p_action text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token); o public.orders;
begin
  select * into o from public.orders where id = p_order_id and family_id = c.family_id for update;
  if not found or o.study_minutes is null then raise exception 'Kein Lern-Auftrag.'; end if;
  if p_action = 'start' and coalesce(o.study_state, '') <> 'laeuft' then
    update public.orders set study_state = 'laeuft', study_started_at = now(),
      status = case when status = 'angefordert' then 'angenommen' else status end,
      courier_profile_id = coalesce(courier_profile_id, c.id)
      where id = o.id returning * into o;
  elsif p_action = 'pause' and o.study_state = 'laeuft' then
    update public.orders set study_state = 'pause',
      study_elapsed_sec = study_elapsed_sec + extract(epoch from now() - study_started_at)::int, study_started_at = null
      where id = o.id returning * into o;
  end if;
  return o;
end $$;

-- ------------------------------------------------------------------ Chat
create or replace function public.chat_react(p_token text, p_message_id bigint, p_emoji text)
returns public.chat_messages language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); n text; m public.chat_messages; arr jsonb;
begin
  if p_emoji not in ('❤️', '😂', '👍', '😮', '🙏') then raise exception 'Reaktion nicht erlaubt.'; end if;
  select name into n from public.profiles where id = d.profile_id;
  select * into m from public.chat_messages where id = p_message_id and family_id = d.family_id for update;
  if not found then raise exception 'Nachricht nicht gefunden.'; end if;
  arr := coalesce(m.reactions->p_emoji, '[]'::jsonb);
  if arr ? n then
    arr := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements_text(arr) x where x <> n);
  else
    arr := arr || to_jsonb(n);
  end if;
  update public.chat_messages set reactions = case when jsonb_array_length(arr) = 0 then reactions - p_emoji else jsonb_set(reactions, array[p_emoji], arr) end
    where id = m.id returning * into m;
  return m;
end $$;

create or replace function public.chat_read(p_token text, p_thread text, p_last_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  if p_thread !~ '^(family|o\d+)$' then raise exception 'Ungültiger Chat.'; end if;
  insert into public.chat_reads (family_id, profile_id, thread, last_read_id) values (d.family_id, d.profile_id, p_thread, p_last_id)
    on conflict (profile_id, thread) do update set last_read_id = greatest(chat_reads.last_read_id, excluded.last_read_id), updated_at = now();
end $$;

create or replace function public.chat_send(p_token text, p_order_id bigint, p_body text, p_photo_path text default null)
returns public.chat_messages language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles; m public.chat_messages;
begin
  select * into p from public.profiles where id = d.profile_id;
  if p_photo_path is not null and p_photo_path !~ '^chat/[a-f0-9-]+\.jpg$' then raise exception 'Ungültiges Foto.'; end if;
  if p_order_id is not null and not exists (select 1 from public.orders where id = p_order_id and family_id = d.family_id) then
    raise exception 'Auftrag nicht gefunden.';
  end if;
  insert into public.chat_messages (family_id, profile_id, author, order_id, body, photo_path)
    values (d.family_id, p.id, p.name, p_order_id, nullif(btrim(left(coalesce(p_body, ''), 1000)), ''), p_photo_path)
    returning * into m;
  insert into public.chat_reads (family_id, profile_id, thread, last_read_id) values (d.family_id, p.id, coalesce('o' || p_order_id, 'family'), m.id)
    on conflict (profile_id, thread) do update set last_read_id = greatest(chat_reads.last_read_id, excluded.last_read_id), updated_at = now();
  return m;
end $$;

-- ------------------------------------------------------------------ Push-Ziele (nur Edge Function) – immer nur innerhalb einer Familie
drop function if exists public.push_targets(text, uuid[]);
create or replace function public.push_targets(p_role text, p_profiles uuid[] default null, p_family uuid default null)
returns setof public.push_subscriptions language sql stable security definer set search_path = public as $$
  select s.* from public.push_subscriptions s
  join public.devices d on d.id = s.device_id
  where d.push_enabled
    and s.family_id = coalesce(p_family, (select p.family_id from public.profiles p where p.id = p_profiles[1]))
    and (case when p_profiles is null then s.role = p_role else s.profile_id = any(p_profiles) end);
$$;

drop function if exists public.chat_targets(uuid);
create or replace function public.chat_targets(p_exclude uuid, p_family uuid default null)
returns setof public.push_subscriptions language sql stable security definer set search_path = public as $$
  select s.* from public.push_subscriptions s join public.devices d on d.id = s.device_id
  where d.push_enabled and d.chat_push and s.profile_id is distinct from p_exclude
    and s.family_id = coalesce(p_family, (select family_id from public.profiles where id = p_exclude));
$$;

drop function if exists public.report_targets();
create or replace function public.report_targets(p_family uuid)
returns setof public.push_subscriptions language sql stable security definer set search_path = public as $$
  select s.* from public.push_subscriptions s join public.devices d on d.id = s.device_id
  where s.role = 'auftraggeber' and d.push_enabled and d.report_push and s.family_id = p_family;
$$;

create or replace function public.push_devices()
returns table(role text, device text, updated_at timestamptz) language sql security definer set search_path = public as $$
  select role, device, updated_at from public.push_subscriptions where family_id = (select public.my_family()) order by updated_at desc;
$$;

-- Alte Anmeldung ohne Profil gibt es nicht mehr (alle Geraete haben ein Profil)
create or replace function public.register_push(p_endpoint text, p_p256dh text, p_auth text, p_role text, p_device text)
returns void language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Bitte die App neu laden und das Gerät mit einem Profil verbinden.' using errcode = '28000';
end $$;

create or replace function public.register_push_device(p_token text, p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v_role text;
begin
  if p_endpoint !~ '^https://' then raise exception 'ungueltiger Endpoint'; end if;
  select role into v_role from public.profiles where id = d.profile_id;
  insert into public.push_subscriptions (endpoint, role, device, p256dh, auth, device_id, profile_id, family_id)
  values (p_endpoint, v_role, d.name, p_p256dh, p_auth, d.id, d.profile_id, d.family_id)
  on conflict (endpoint) do update
    set role = excluded.role, device = excluded.device, p256dh = excluded.p256dh, auth = excluded.auth,
        device_id = excluded.device_id, profile_id = excluded.profile_id, family_id = excluded.family_id, updated_at = now();
  update public.devices set last_seen = now() where id = d.id;
end $$;

-- ------------------------------------------------------------------ Punkte, Shop, Gutscheine
create or replace function public.points_balance(p_profile uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(delta), 0)::int from public.points_ledger where profile_id = p_profile and family_id = public._fam();
$$;

create or replace function public.reward_buy(p_token text, p_reward_id bigint)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token); r public.rewards; v public.vouchers; bal integer;
begin
  perform pg_advisory_xact_lock(hashtext(c.id::text));
  select * into r from public.rewards where id = p_reward_id and family_id = c.family_id and active for update;
  if not found then raise exception 'Diese Belohnung gibt es nicht (mehr).'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'Leider ausverkauft.'; end if;
  bal := public.points_balance(c.id);
  if bal < r.price then raise exception 'Nicht genug Punkte: Du hast %, brauchst %.', bal, r.price; end if;
  if r.stock is not null then update public.rewards set stock = stock - 1 where id = r.id; end if;
  insert into public.vouchers (family_id, code, profile_id, owner_name, title, emoji, source, reward_id, price_paid)
    values (c.family_id, public._voucher_code(), c.id, c.name, r.name, r.emoji, 'shop', r.id, r.price) returning * into v;
  insert into public.points_ledger (family_id, profile_id, delta, reason, voucher_id) values (c.family_id, c.id, -r.price, 'Gekauft: ' || r.name, v.id);
  return v;
end $$;

create or replace function public.reward_delete(p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  delete from public.rewards where id = p_id and family_id = p.family_id;
end $$;

create or replace function public.reward_save(p_token text, p_id bigint, p_name text, p_emoji text, p_price integer, p_stock integer, p_active boolean)
returns public.rewards language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); r public.rewards;
begin
  if p_id is null then
    insert into public.rewards (family_id, name, emoji, price, stock, active, created_by)
      values (p.family_id, btrim(p_name), coalesce(nullif(btrim(p_emoji), ''), '🎁'), p_price, p_stock, coalesce(p_active, true), p.name)
      returning * into r;
  else
    update public.rewards set name = btrim(p_name), emoji = coalesce(nullif(btrim(p_emoji), ''), '🎁'), price = p_price,
      stock = p_stock, active = coalesce(p_active, active) where id = p_id and family_id = p.family_id returning * into r;
    if not found then raise exception 'Belohnung nicht gefunden.'; end if;
  end if;
  return r;
end $$;

create or replace function public.voucher_decide(p_token text, p_id bigint, p_accept boolean)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); v public.vouchers;
begin
  select * into v from public.vouchers where id = p_id and family_id = p.family_id for update;
  if not found then raise exception 'Gutschein nicht gefunden.'; end if;
  if v.status <> 'angefragt' then raise exception 'Gutschein wartet nicht auf Bestätigung.'; end if;
  if p_accept then
    update public.vouchers set status = 'eingeloest', decided_at = now(), decided_by = p.name where id = p_id returning * into v;
  else
    update public.vouchers set status = 'abgelehnt', decided_at = now(), decided_by = p.name where id = p_id returning * into v;
    if v.price_paid > 0 then
      insert into public.points_ledger (family_id, profile_id, delta, reason, voucher_id) values (v.family_id, v.profile_id, v.price_paid, 'Zurück: ' || v.title, v.id);
      if v.reward_id is not null then update public.rewards set stock = stock + 1 where id = v.reward_id and stock is not null; end if;
    end if;
  end if;
  return v;
end $$;

create or replace function public.voucher_gift(p_token text, p_title text, p_emoji text, p_note text, p_expires date, p_to uuid default null)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); c public.profiles; v public.vouchers;
begin
  select * into c from public.profiles where id = p_to and role = 'lieferant' and family_id = p.family_id;
  if not found then select * into c from public.profiles where role = 'lieferant' and family_id = p.family_id order by created_at limit 1; end if;
  if not found then raise exception 'Es gibt noch kein Lieferanten-Profil.'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 60 then raise exception 'Bitte einen Titel (1–60 Zeichen).'; end if;
  insert into public.vouchers (family_id, code, profile_id, owner_name, title, emoji, note, source, given_by, expires_at)
    values (p.family_id, public._voucher_code(), c.id, c.name, btrim(p_title), coalesce(nullif(btrim(p_emoji), ''), '🎁'),
            nullif(left(btrim(coalesce(p_note, '')), 140), ''), 'geschenk', p.name,
            case when p_expires is null then null else ((p_expires + 1)::timestamp at time zone 'Europe/Berlin') end)
    returning * into v;
  return v;
end $$;

create or replace function public.courier_voucher_create(p_token text, p_to uuid, p_template jsonb, p_title text, p_emoji text, p_special text,
                                                         p_uses integer, p_expires date, p_note text, p_design text)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token); t public.profiles; v public.vouchers;
begin
  if p_to is not null then
    select * into t from public.profiles where id = p_to and role = 'auftraggeber' and family_id = c.family_id;
    if not found then raise exception 'Empfänger nicht gefunden.'; end if;
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 60 then raise exception 'Bitte einen Titel (1–60 Zeichen).'; end if;
  if p_uses is null or p_uses not between 1 and 50 then raise exception 'Anzahl zwischen 1 und 50.'; end if;
  if p_template is not null and (p_template->>'category') is null then raise exception 'Auftragsart fehlt.'; end if;
  insert into public.vouchers (family_id, code, profile_id, owner_name, title, emoji, note, source, given_by, expires_at,
                               direction, to_profile_id, from_profile_id, template, special, uses_total, design)
    values (c.family_id, public._voucher_code(), p_to, coalesce(t.name, 'Alle Auftraggeber'), btrim(p_title),
            coalesce(nullif(btrim(p_emoji), ''), '🎁'), nullif(left(btrim(coalesce(p_note, '')), 200), ''), 'lieferant', c.name,
            case when p_expires is null then null else ((p_expires + 1)::timestamp at time zone 'Europe/Berlin') end,
            'an_eltern', p_to, c.id, p_template, nullif(left(btrim(coalesce(p_special, '')), 120), ''), p_uses,
            coalesce(nullif(p_design, ''), 'gold'))
    returning * into v;
  return v;
end $$;

create or replace function public.parent_voucher_redeem(p_token text, p_id bigint, p_starts_at timestamptz default null)
returns public.orders language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); v public.vouchers; o public.orders; t jsonb; v_note text;
begin
  select * into v from public.vouchers where id = p_id and family_id = p.family_id for update;
  if not found or v.direction <> 'an_eltern' then raise exception 'Gutschein nicht gefunden.'; end if;
  if v.to_profile_id is not null and v.to_profile_id <> p.id then raise exception 'Dieser Gutschein ist für jemand anderen.' using errcode = '28000'; end if;
  if v.status <> 'aktiv' then raise exception 'Gutschein ist nicht mehr aktiv.'; end if;
  if v.expires_at is not null and v.expires_at < now() then raise exception 'Gutschein ist abgelaufen.'; end if;
  if v.uses_done + v.uses_pending >= v.uses_total then raise exception 'Alle Stempel sind schon eingelöst.'; end if;
  if p_starts_at is not null and (p_starts_at < now() - interval '1 minute' or p_starts_at > now() + interval '60 days') then
    raise exception 'Ungültige Zeit.';
  end if;
  t := coalesce(v.template, '{}'::jsonb);
  v_note := 'Gutschein #G-' || lpad(v.id::text, 4, '0') || coalesce(': ' || v.special, '');
  insert into public.orders (family_id, category, title, icon, orderer, details, summary, note, time_limit_sec, priority,
                             timer_kind, group_id, voucher_id, starts_at, checklist, attachments)
  values (p.family_id, coalesce(t->>'category', 'sonstiges'), left(v.title, 60), coalesce(t->>'icon', v.emoji), p.name,
          coalesce(t->'details', '{}'::jsonb), coalesce(nullif(t->>'summary', ''), v.special, ''), v_note,
          coalesce((t->>'time_limit_sec')::int, 900), 'normal', 'minuten', coalesce(t->>'group_id', 'sonstiges'), v.id,
          p_starts_at, '[]'::jsonb, '[]'::jsonb)
  returning * into o;
  update public.vouchers set uses_pending = uses_pending + 1 where id = v.id;
  return o;
end $$;

-- ------------------------------------------------------------------ Trinkgeld
create or replace function public.tip_add(p_token text, p_order_id bigint, p_amount_cents integer, p_note text default null)
returns public.tips language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v_from public.profiles; v_order public.orders; v_to public.profiles; v_tip public.tips;
begin
  select * into v_from from public.profiles where id = d.profile_id;
  if v_from.role <> 'auftraggeber' then raise exception 'Nur Auftraggeber können Trinkgeld geben.' using errcode = '28000'; end if;
  if p_amount_cents is null or p_amount_cents < 1 or p_amount_cents > 100000 then raise exception 'Betrag zwischen 0,01 € und 1.000 €.'; end if;
  select * into v_order from public.orders where id = p_order_id and family_id = d.family_id;
  if not found then raise exception 'Auftrag nicht gefunden.'; end if;
  if v_order.status <> 'abgeliefert' then raise exception 'Trinkgeld gibt es erst nach dem Abliefern.'; end if;
  select * into v_to from public.profiles where id = v_order.courier_profile_id and family_id = d.family_id;
  if not found then
    select * into v_to from public.profiles where role = 'lieferant' and family_id = d.family_id order by created_at limit 1;
  end if;
  if not found then raise exception 'Es gibt noch kein Lieferanten-Profil.'; end if;
  insert into public.tips (family_id, order_id, from_profile_id, from_name, to_profile_id, to_name, amount_cents, note)
    values (d.family_id, v_order.id, v_from.id, v_from.name, v_to.id, v_to.name, p_amount_cents, nullif(left(btrim(coalesce(p_note, '')), 120), ''))
    returning * into v_tip;
  return v_tip;
end $$;

create or replace function public.tip_cash(p_token text, p_amount_cents integer default null, p_from_name text default null)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v_open bigint; v_left integer; v_take integer; v_count int := 0; r public.tips;
begin
  select coalesce(sum(amount_cents - paid_cents), 0) into v_open from public.tips
    where to_profile_id = d.profile_id and paid_cents < amount_cents and (p_from_name is null or from_name = p_from_name);
  if v_open = 0 then raise exception 'Es ist nichts mehr offen.'; end if;
  if p_amount_cents is not null and (p_amount_cents < 1 or p_amount_cents > v_open) then
    raise exception 'Betrag muss zwischen 0,01 € und % € liegen (so viel ist offen).', replace(to_char(v_open / 100.0, 'FM999990.00'), '.', ',');
  end if;
  v_left := coalesce(p_amount_cents, v_open);
  insert into public.tip_payouts (family_id, to_profile_id, from_name, amount_cents, kind)
    values (d.family_id, d.profile_id, p_from_name, v_left, case when p_amount_cents is null then 'alle' else 'teilbetrag' end);
  for r in select * from public.tips
      where to_profile_id = d.profile_id and paid_cents < amount_cents and (p_from_name is null or from_name = p_from_name)
      order by created_at, id for update loop
    exit when v_left <= 0;
    v_take := least(v_left, r.amount_cents - r.paid_cents);
    update public.tips set paid_cents = paid_cents + v_take,
      paid_at = case when paid_cents + v_take = amount_cents then now() else paid_at end
      where id = r.id;
    v_left := v_left - v_take;
    v_count := v_count + 1;
  end loop;
  return json_build_object('tips', v_count, 'amount_cents', coalesce(p_amount_cents, v_open));
end $$;

create or replace function public.tip_receive(p_token text, p_tip_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v_tip public.tips;
begin
  select * into v_tip from public.tips where id = p_tip_id and to_profile_id = d.profile_id for update;
  if not found then raise exception 'Dieses Trinkgeld gehört nicht zu deinem Profil.' using errcode = '28000'; end if;
  if v_tip.paid_cents < v_tip.amount_cents then
    insert into public.tip_payouts (family_id, to_profile_id, from_name, amount_cents, kind)
      values (d.family_id, d.profile_id, v_tip.from_name, v_tip.amount_cents - v_tip.paid_cents, 'einzeln');
    update public.tips set paid_cents = amount_cents, paid_at = now() where id = v_tip.id;
  end if;
end $$;

-- ------------------------------------------------------------------ Wiederkehrende Auftraege
create or replace function public.recurring_delete(p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  delete from public.recurring_orders where id = p_id and family_id = p.family_id;
end $$;

create or replace function public.recurring_save(p_token text, p_id bigint, p_orderer text, p_template jsonb, p_kind text, p_weekdays integer[], p_time text)
returns public.recurring_orders language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); r public.recurring_orders; v_days int[]; v_t time;
begin
  v_t := p_time::time;
  v_days := case p_kind when 'taeglich' then array[1,2,3,4,5,6,7] else p_weekdays end;
  if v_days is null or array_length(v_days, 1) is null or exists (select 1 from unnest(v_days) x where x not between 1 and 7) then
    raise exception 'Bitte mindestens einen Wochentag wählen.';
  end if;
  if p_kind = 'woechentlich' and array_length(v_days, 1) <> 1 then raise exception 'Wöchentlich = genau ein Wochentag.'; end if;
  if (p_template->>'category') is null or (p_template->>'title') is null then raise exception 'Auftrag unvollständig.'; end if;
  if p_id is null then
    insert into public.recurring_orders (family_id, created_by, orderer, template, kind, weekdays, time_of_day, next_run_at)
      values (p.family_id, p.name, btrim(p_orderer), p_template, p_kind, v_days, v_t, public.recurring_next(v_days, v_t, now()))
      returning * into r;
  else
    update public.recurring_orders set orderer = btrim(p_orderer), template = p_template, kind = p_kind, weekdays = v_days,
      time_of_day = v_t, next_run_at = public.recurring_next(v_days, v_t, now())
      where id = p_id and family_id = p.family_id returning * into r;
    if not found then raise exception 'Nicht gefunden.'; end if;
  end if;
  return r;
end $$;

create or replace function public.recurring_set_paused(p_token text, p_id bigint, p_paused boolean)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  update public.recurring_orders set paused = p_paused,
    next_run_at = case when p_paused then next_run_at else public.recurring_next(weekdays, time_of_day, now()) end
    where id = p_id and family_id = p.family_id;
end $$;

create or replace function public.run_recurring(p_send boolean default true)
returns integer language plpgsql security definer set search_path = public as $$
declare r public.recurring_orders; o public.orders; n int := 0; t jsonb;
begin
  for r in select * from public.recurring_orders where not paused and next_run_at <= now() for update skip locked loop
    t := r.template;
    if r.next_run_at > now() - interval '30 minutes' then
      insert into public.orders (family_id, category, title, icon, orderer, details, summary, note, time_limit_sec, priority, photo_required,
                                 recurring_id, timer_kind, group_id, checklist, study_minutes, attachments)
      values (r.family_id, t->>'category', t->>'title', coalesce(t->>'icon', '📦'), r.orderer, coalesce(t->'details', '{}'::jsonb),
              coalesce(t->>'summary', ''), nullif(t->>'note', ''), coalesce((t->>'time_limit_sec')::int, 600),
              coalesce(t->>'priority', 'normal'), coalesce((t->>'photo_required')::boolean, false), r.id,
              coalesce(t->>'timer_kind', 'minuten'), coalesce(t->>'group_id', 'sonstiges'),
              coalesce(t->'checklist', '[]'::jsonb), nullif(t->>'study_minutes', '')::int, coalesce(t->'attachments', '[]'::jsonb))
      returning * into o;
      n := n + 1;
      if p_send then perform public._push(jsonb_build_object('type', 'new', 'orderId', o.id)); end if;
    end if;
    update public.recurring_orders set last_run_at = now(), next_run_at = public.recurring_next(weekdays, time_of_day, now()) where id = r.id;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------------ Fristen & Erinnerungen (Einstellungen pro Familie)
create or replace function public.run_order_jobs(p_send boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders; n_start int := 0; n_rem int := 0; n_over int := 0; n_snz int := 0;
  v_rem int[]; m int; k text;
begin
  -- 1) geplante Auftraege starten
  for o in update public.orders set status = 'angefordert' where status = 'geplant' and starts_at <= now() returning * loop
    n_start := n_start + 1;
    if p_send then perform public._push(jsonb_build_object('type', 'new', 'orderId', o.id)); end if;
  end loop;
  -- 2) Erinnerungen vor Fristen (Minuten aus den Einstellungen der Familie, Standard 1 Tag + 1 Std)
  for o in select * from public.orders where timer_kind = 'frist' and status in ('angefordert', 'angenommen', 'unterwegs')
             and deadline > now() loop
    v_rem := array(select jsonb_array_elements_text(value->'reminders')::int from public.app_settings
                   where key = 'family' and family_id = o.family_id);
    if v_rem is null or array_length(v_rem, 1) is null then v_rem := array[1440, 60]; end if;
    v_rem := array(select x from unnest(v_rem) x order by x);
    foreach m in array v_rem loop
      k := 'rem' || m;
      if now() >= o.deadline - make_interval(mins => m) and o.deadline - make_interval(mins => m) > o.starts_at then
        if not (k = any(o.notified)) then
          update public.orders set notified = notified || array(
              select 'rem' || x from unnest(v_rem) x where x >= m and not (('rem' || x) = any(o.notified)))
            where id = o.id;
          n_rem := n_rem + 1;
          if p_send then perform public._push(jsonb_build_object('type', 'reminder', 'orderId', o.id, 'kind', k)); end if;
        end if;
        exit;
      end if;
    end loop;
  end loop;
  -- 3) Fristen abgelaufen
  for o in select * from public.orders where timer_kind = 'frist' and status in ('angefordert', 'angenommen', 'unterwegs')
             and deadline <= now() and not ('overdue' = any(notified)) loop
    update public.orders set notified = array_append(notified, 'overdue') where id = o.id;
    n_over := n_over + 1;
    if p_send then perform public._push(jsonb_build_object('type', 'reminder', 'orderId', o.id, 'kind', 'overdue')); end if;
  end loop;
  -- 4) "Spaeter erinnern"
  for o in update public.orders set snooze_until = null,
             notified = array_append(notified, 'snz' || extract(epoch from snooze_until)::bigint)
           where snooze_until <= now() and status in ('angefordert', 'angenommen', 'unterwegs')
           returning * loop
    n_snz := n_snz + 1;
    if p_send then perform public._push(jsonb_build_object('type', 'reminder', 'orderId', o.id, 'kind', o.notified[array_length(o.notified, 1)])); end if;
  end loop;
  return jsonb_build_object('gestartet', n_start, 'erinnert', n_rem, 'ueberfaellig', n_over, 'snooze', n_snz);
end $$;

-- ------------------------------------------------------------------ Wochenbericht pro Familie
drop function if exists public._week_stats(timestamptz, timestamptz);
create or replace function public._week_stats(p_family uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  with d as (
    select * from public.orders where family_id = p_family and status = 'abgeliefert' and delivered_at >= p_from and delivered_at < p_to
  ), f as (
    select id, number, title, icon, extract(epoch from delivered_at - coalesce(starts_at, created_at))::int as sec from d where timer_kind = 'minuten' order by 5 limit 1
  ), top as (
    select title, max(icon) icon, count(*) n from public.orders
    where family_id = p_family and created_at >= p_from and created_at < p_to and status <> 'storniert' group by title order by 3 desc, 1 limit 1
  )
  select jsonb_build_object(
    'orders', (select count(*) from public.orders where family_id = p_family and created_at >= p_from and created_at < p_to),
    'delivered', (select count(*) from d),
    'cancelled', (select count(*) from public.orders where family_id = p_family and status = 'storniert' and created_at >= p_from and created_at < p_to),
    'on_time', (select count(*) from d where deadline is null or delivered_at <= deadline),
    'late', (select count(*) from d where deadline is not null and delivered_at > deadline),
    'avg_rating', (select round(avg(rating)::numeric, 2) from d where rating is not null),
    'ratings', (select count(*) from d where rating is not null),
    'avg_sec', (select round(avg(extract(epoch from delivered_at - coalesce(starts_at, created_at))))::int from d where timer_kind = 'minuten'),
    'fastest', (select to_jsonb(f) from f),
    'top', (select to_jsonb(top) from top),
    'tips_cents', (select coalesce(sum(amount_cents), 0) from public.tips where family_id = p_family and created_at >= p_from and created_at < p_to),
    'points', (select coalesce(sum(delta), 0) from public.points_ledger where family_id = p_family and delta > 0 and created_at >= p_from and created_at < p_to)
  );
$$;

drop function if exists public.make_weekly_report(date);
create or replace function public.make_weekly_report(p_family uuid, p_week_start date)
returns public.weekly_reports language plpgsql security definer set search_path = public as $$
declare
  s timestamptz := (p_week_start::timestamp) at time zone 'Europe/Berlin';
  e timestamptz := ((p_week_start + 7)::timestamp) at time zone 'Europe/Berlin';
  ps timestamptz := ((p_week_start - 7)::timestamp) at time zone 'Europe/Berlin';
  r public.weekly_reports;
begin
  insert into public.weekly_reports (family_id, week_start, data)
    values (p_family, p_week_start, jsonb_build_object('week', public._week_stats(p_family, s, e), 'prev', public._week_stats(p_family, ps, s)))
  on conflict (family_id, week_start) do update set data = excluded.data, created_at = now()
  returning * into r;
  return r;
end $$;

create or replace function public.run_weekly_report(p_force boolean default false, p_send boolean default true)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_now timestamp := now() at time zone 'Europe/Berlin'; v_week date; r public.weekly_reports; f record; n bigint := 0;
begin
  if not p_force and not (extract(isodow from v_now) = 7 and extract(hour from v_now) = 18) then return null; end if;
  v_week := v_now::date - (extract(isodow from v_now)::int - 1);
  for f in select fam.id from public.families fam where exists (select 1 from public.orders o where o.family_id = fam.id) loop
    if not p_force and exists (select 1 from public.weekly_reports where family_id = f.id and week_start = v_week and notified) then continue; end if;
    r := public.make_weekly_report(f.id, v_week);
    if p_send then perform public._push(jsonb_build_object('type', 'report', 'reportId', r.id)); end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------------ Rechte
-- nur fuer Server/Edge Function
revoke execute on function public._device_new(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public._attempt_guard(text) from public, anon, authenticated;
revoke execute on function public._profile_drop(uuid) from public, anon, authenticated;
revoke execute on function public._family_drop(uuid) from public, anon, authenticated;
revoke execute on function public._can_manage(public.profiles) from public, anon, authenticated;
revoke execute on function public._me(text) from public, anon, authenticated;
revoke execute on function public._courier(text) from public, anon, authenticated;
revoke execute on function public._parent(text) from public, anon, authenticated;
revoke execute on function public._session(public.devices, text) from public, anon, authenticated;
revoke execute on function public.token_profile(text) from public, anon, authenticated;
revoke execute on function public.photo_register(uuid, text) from public, anon, authenticated;
revoke execute on function public.photo_allowed(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.photo_trash_list() from public, anon, authenticated;
revoke execute on function public.photo_trash_done(text[]) from public, anon, authenticated;
revoke execute on function public.push_targets(text, uuid[], uuid) from public, anon, authenticated;
revoke execute on function public.chat_targets(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.report_targets(uuid) from public, anon, authenticated;
revoke execute on function public._week_stats(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.make_weekly_report(uuid, date) from public, anon, authenticated;
revoke execute on function public.run_weekly_report(boolean, boolean) from public, anon, authenticated;
revoke execute on function public.run_order_jobs(boolean) from public, anon, authenticated;
revoke execute on function public.run_recurring(boolean) from public, anon, authenticated;
revoke execute on function public.orders_assign_number() from public, anon, authenticated;
-- fuer die App
grant execute on function public.my_family() to anon, authenticated;
grant execute on function public._fam() to anon, authenticated;
grant execute on function public.family_create(text, text, text, text, text) to anon, authenticated;
grant execute on function public.family_invite_check(text) to anon, authenticated;
grant execute on function public.profile_create(text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.family_invite_create(text) to anon, authenticated;
grant execute on function public.family_invite_stop(text) to anon, authenticated;
grant execute on function public.family_info(text) to anon, authenticated;
grant execute on function public.family_rename(text, text) to anon, authenticated;
grant execute on function public.member_remove(text, uuid) to anon, authenticated;
grant execute on function public.family_leave(text) to anon, authenticated;
grant execute on function public.family_delete(text, text) to anon, authenticated;
grant execute on function public.feedback_send(text, text, text, text) to anon, authenticated;
grant execute on function public.admin_stats(text) to anon, authenticated;

-- Lese-Regel fuer die eigene Familie (Name anzeigen)
drop policy if exists "eigene familie lesen" on public.families;
create policy "eigene familie lesen" on public.families for select to authenticated using (id = (select public.my_family()));

commit;
