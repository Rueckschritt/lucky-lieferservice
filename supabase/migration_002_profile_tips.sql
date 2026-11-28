-- Lucky Industries – Erweiterung 2: Profile, verknuepfte Geraete, Trinkgeld
-- Nicht-destruktiv und mehrfach ausfuehrbar. Bestehende Daten bleiben erhalten.

-- ============================================================ Profile & Geraete
create table if not exists public.profiles (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 30),
  role        text not null check (role in ('auftraggeber','lieferant')),
  created_at  timestamptz not null default now()
);
create unique index if not exists profiles_name_uniq on public.profiles (lower(btrim(name)));

create table if not exists public.devices (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  name          text not null default 'Gerät',
  kind          text not null default 'pc',
  token_hash    text not null unique,
  push_enabled  boolean not null default true,
  created_at    timestamptz not null default now(),
  last_seen     timestamptz not null default now()
);

create table if not exists public.link_codes (
  code        text primary key,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  created_by  uuid references public.devices(id) on delete set null,
  expires_at  timestamptz not null,
  used_at     timestamptz
);

create table if not exists public.link_attempts (
  id  bigint generated always as identity primary key,
  at  timestamptz not null default now(),
  ok  boolean not null
);

alter table public.push_subscriptions add column if not exists device_id  uuid references public.devices(id) on delete cascade;
alter table public.push_subscriptions add column if not exists profile_id uuid references public.profiles(id) on delete cascade;
alter table public.orders add column if not exists courier_profile_id uuid references public.profiles(id) on delete set null;

-- Profile (nur Name + Rolle) darf jeder lesen; Geraete, Codes und Token-Hashes niemand direkt
alter table public.profiles      enable row level security;
alter table public.devices       enable row level security;
alter table public.link_codes    enable row level security;
alter table public.link_attempts enable row level security;
drop policy if exists "profiles lesen" on public.profiles;
create policy "profiles lesen" on public.profiles for select to anon, authenticated using (true);
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to anon, authenticated;
revoke all on public.devices, public.link_codes, public.link_attempts from anon, authenticated;
grant all on public.profiles, public.devices, public.link_codes, public.link_attempts to service_role;

-- ------------------------------------------------------------ Hilfsfunktionen (intern)
create or replace function public._hash(p_token text) returns text
language sql immutable as $$ select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') $$;

create or replace function public._new_token() returns text
language sql volatile as $$ select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') $$;

-- Liefert das Geraet zum Token oder bricht ab
create or replace function public._me(p_token text) returns public.devices
language plpgsql stable security definer set search_path = public as $$
declare d public.devices;
begin
  select * into d from public.devices where token_hash = public._hash(p_token);
  if not found then raise exception 'Dieses Gerät ist nicht (mehr) verknüpft.' using errcode = '28000'; end if;
  return d;
end $$;
revoke all on function public._me(text) from public, anon, authenticated;
revoke all on function public._new_token() from public, anon, authenticated;

create or replace function public._session(d public.devices, p_token text default null) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'token', p_token,
    'device', json_build_object('id', d.id, 'name', d.name, 'kind', d.kind, 'push_enabled', d.push_enabled),
    'profile', (select json_build_object('id', p.id, 'name', p.name, 'role', p.role) from public.profiles p where p.id = d.profile_id)
  );
$$;
revoke all on function public._session(public.devices, text) from public, anon, authenticated;

-- ------------------------------------------------------------ Profil anlegen (erstes Geraet)
create or replace function public.profile_create(p_name text, p_role text, p_device_name text, p_kind text, p_pin_hash text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_pin text;
  v_profile public.profiles;
  v_token text := public._new_token();
  v_dev public.devices;
  v_names jsonb;
begin
  p_name := btrim(coalesce(p_name, ''));
  if p_role not in ('auftraggeber', 'lieferant') then raise exception 'Ungültige Rolle'; end if;
  if char_length(p_name) < 1 or char_length(p_name) > 30 then raise exception 'Bitte einen Namen (1–30 Zeichen) eingeben.'; end if;
  if p_role = 'auftraggeber' then
    select value->>'pinHash' into v_pin from public.app_settings where key = 'family';
    if v_pin is not null and v_pin <> coalesce(p_pin_hash, '') then raise exception 'Falsche Eltern-PIN.' using errcode = '28000'; end if;
  end if;
  if exists (select 1 from public.profiles where lower(name) = lower(p_name)) then
    raise exception 'Das Profil „%“ gibt es schon. Bitte mit „Mit bestehendem Profil verbinden“ und einem Code verknüpfen.', p_name using errcode = '23505';
  end if;
  insert into public.profiles (name, role) values (p_name, p_role) returning * into v_profile;
  insert into public.devices (profile_id, name, kind, token_hash)
    values (v_profile.id, left(coalesce(nullif(btrim(p_device_name), ''), 'Gerät'), 40), left(coalesce(p_kind, 'pc'), 20), public._hash(v_token))
    returning * into v_dev;
  -- Auftraggeber-Namen in die Familienliste aufnehmen
  if p_role = 'auftraggeber' then
    select coalesce(value->'names', '[]'::jsonb) into v_names from public.app_settings where key = 'family';
    if not v_names ? p_name then
      update public.app_settings set value = jsonb_set(value, '{names}', v_names || to_jsonb(p_name)), updated_at = now() where key = 'family';
    end if;
  end if;
  return public._session(v_dev, v_token);
end $$;

-- ------------------------------------------------------------ Geraet meldet sich (Start der App)
create or replace function public.device_hello(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  update public.devices set last_seen = now() where id = d.id;
  return public._session(d);
end $$;

-- ------------------------------------------------------------ Verknuepfungs-Code erzeugen (10 Min.)
create or replace function public.link_create(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare
  d public.devices := public._me(p_token);
  v_code text;
  v_exp timestamptz := now() + interval '10 minutes';
begin
  delete from public.link_codes where expires_at < now() - interval '1 day';
  update public.link_codes set expires_at = now() where profile_id = d.profile_id and used_at is null and expires_at > now();
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.link_codes where code = v_code);
  end loop;
  insert into public.link_codes (code, profile_id, created_by, expires_at) values (v_code, d.profile_id, d.id, v_exp);
  return json_build_object('code', v_code, 'expires_at', v_exp);
end $$;

-- ------------------------------------------------------------ Neues Geraet mit Code verbinden
create or replace function public.link_redeem(p_code text, p_device_name text, p_kind text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_lc public.link_codes;
  v_token text := public._new_token();
  v_dev public.devices;
  v_fails int;
begin
  select count(*) into v_fails from public.link_attempts where not ok and at > now() - interval '10 minutes';
  if v_fails >= 25 then raise exception 'Zu viele falsche Versuche. Bitte in 10 Minuten nochmal.' using errcode = '54000'; end if;
  select * into v_lc from public.link_codes
    where code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') and used_at is null and expires_at > now()
    for update;
  if not found then
    insert into public.link_attempts (ok) values (false);
    raise exception 'Code ungültig oder abgelaufen.' using errcode = '28000';
  end if;
  update public.link_codes set used_at = now() where code = v_lc.code;
  insert into public.link_attempts (ok) values (true);
  insert into public.devices (profile_id, name, kind, token_hash)
    values (v_lc.profile_id, left(coalesce(nullif(btrim(p_device_name), ''), 'Gerät'), 40), left(coalesce(p_kind, 'pc'), 20), public._hash(v_token))
    returning * into v_dev;
  return public._session(v_dev, v_token);
end $$;

-- ------------------------------------------------------------ Meine Geraete
create or replace function public.my_devices(p_token text)
returns table (id uuid, name text, kind text, push_enabled boolean, has_push boolean, last_seen timestamptz, created_at timestamptz, is_me boolean)
language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  return query
    select x.id, x.name, x.kind, x.push_enabled,
           exists (select 1 from public.push_subscriptions s where s.device_id = x.id),
           x.last_seen, x.created_at, x.id = d.id
    from public.devices x where x.profile_id = d.profile_id
    order by (x.id = d.id) desc, x.last_seen desc;
end $$;

create or replace function public.device_update(p_token text, p_device_id uuid, p_name text default null, p_push_enabled boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  update public.devices
    set name = coalesce(left(nullif(btrim(p_name), ''), 40), name),
        push_enabled = coalesce(p_push_enabled, push_enabled)
    where id = p_device_id and profile_id = d.profile_id;
  if not found then raise exception 'Gerät gehört nicht zu deinem Profil.' using errcode = '28000'; end if;
end $$;

create or replace function public.device_remove(p_token text, p_device_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  delete from public.devices where id = p_device_id and profile_id = d.profile_id;
  if not found then raise exception 'Gerät gehört nicht zu deinem Profil.' using errcode = '28000'; end if;
end $$;

-- Push-Abo an das Geraet (und damit ans Profil) binden
create or replace function public.register_push_device(p_token text, p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v_role text;
begin
  if p_endpoint !~ '^https://' then raise exception 'ungueltiger Endpoint'; end if;
  select role into v_role from public.profiles where id = d.profile_id;
  insert into public.push_subscriptions (endpoint, role, device, p256dh, auth, device_id, profile_id)
  values (p_endpoint, v_role, d.name, p_p256dh, p_auth, d.id, d.profile_id)
  on conflict (endpoint) do update
    set role = excluded.role, device = excluded.device, p256dh = excluded.p256dh, auth = excluded.auth,
        device_id = excluded.device_id, profile_id = excluded.profile_id, updated_at = now();
  update public.devices set last_seen = now() where id = d.id;
end $$;

-- Wer bekommt eine Push-Nachricht? (nur fuer die Edge Function)
-- p_profiles = null -> alle Profile der Rolle. Alte Abos ohne Geraet (vor dem Update) bekommen weiter alles ihrer Rolle.
create or replace function public.push_targets(p_role text, p_profiles uuid[] default null)
returns setof public.push_subscriptions
language sql stable security definer set search_path = public as $$
  select s.* from public.push_subscriptions s
  left join public.devices d on d.id = s.device_id
  where (s.device_id is null and s.role = p_role)
     or (s.device_id is not null and d.push_enabled
         and (case when p_profiles is null then s.role = p_role else s.profile_id = any(p_profiles) end));
$$;
revoke all on function public.push_targets(text, uuid[]) from public, anon, authenticated;
grant execute on function public.push_targets(text, uuid[]) to service_role;

-- ============================================================ Trinkgeld
create table if not exists public.tips (
  id             bigint generated by default as identity primary key,
  created_at     timestamptz not null default now(),
  order_id       bigint references public.orders(id) on delete set null,
  from_profile_id uuid references public.profiles(id) on delete set null,
  from_name      text not null,
  to_profile_id  uuid references public.profiles(id) on delete set null,
  to_name        text not null,
  amount_cents   integer not null check (amount_cents between 1 and 100000),
  paid_cents     integer not null default 0,
  note           text check (char_length(note) <= 120),
  paid_at        timestamptz,
  notified       boolean not null default false,
  check (paid_cents between 0 and amount_cents)
);
create index if not exists tips_to_idx on public.tips (to_profile_id, created_at);

create table if not exists public.tip_payouts (
  id             bigint generated by default as identity primary key,
  created_at     timestamptz not null default now(),
  to_profile_id  uuid references public.profiles(id) on delete set null,
  from_name      text,
  amount_cents   integer not null check (amount_cents > 0),
  kind           text not null default 'einzeln'
);

alter table public.tips        enable row level security;
alter table public.tip_payouts enable row level security;
drop policy if exists "tips lesen" on public.tips;
drop policy if exists "payouts lesen" on public.tip_payouts;
create policy "tips lesen"    on public.tips        for select to anon, authenticated using (true);
create policy "payouts lesen" on public.tip_payouts for select to anon, authenticated using (true);
revoke all on public.tips, public.tip_payouts from anon, authenticated;
grant select on public.tips, public.tip_payouts to anon, authenticated;
grant all on public.tips, public.tip_payouts to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Trinkgeld geben (nur Auftraggeber-Geraete)
create or replace function public.tip_add(p_token text, p_order_id bigint, p_amount_cents integer, p_note text default null)
returns public.tips language plpgsql security definer set search_path = public as $$
declare
  d public.devices := public._me(p_token);
  v_from public.profiles;
  v_order public.orders;
  v_to public.profiles;
  v_tip public.tips;
begin
  select * into v_from from public.profiles where id = d.profile_id;
  if v_from.role <> 'auftraggeber' then raise exception 'Nur Auftraggeber können Trinkgeld geben.' using errcode = '28000'; end if;
  if p_amount_cents is null or p_amount_cents < 1 or p_amount_cents > 100000 then raise exception 'Betrag zwischen 0,01 € und 1.000 €.'; end if;
  select * into v_order from public.orders where id = p_order_id;
  if not found then raise exception 'Auftrag nicht gefunden.'; end if;
  if v_order.status <> 'abgeliefert' then raise exception 'Trinkgeld gibt es erst nach dem Abliefern.'; end if;
  select * into v_to from public.profiles where id = v_order.courier_profile_id;
  if not found then
    select * into v_to from public.profiles where role = 'lieferant' order by created_at limit 1;
  end if;
  if not found then raise exception 'Es gibt noch kein Lieferanten-Profil.'; end if;
  insert into public.tips (order_id, from_profile_id, from_name, to_profile_id, to_name, amount_cents, note)
    values (v_order.id, v_from.id, v_from.name, v_to.id, v_to.name, p_amount_cents, nullif(left(btrim(coalesce(p_note, '')), 120), ''))
    returning * into v_tip;
  return v_tip;
end $$;

-- Einzelnes Trinkgeld als bar erhalten markieren (nur der Lieferant selbst)
create or replace function public.tip_receive(p_token text, p_tip_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v_tip public.tips;
begin
  select * into v_tip from public.tips where id = p_tip_id and to_profile_id = d.profile_id for update;
  if not found then raise exception 'Dieses Trinkgeld gehört nicht zu deinem Profil.' using errcode = '28000'; end if;
  if v_tip.paid_cents < v_tip.amount_cents then
    insert into public.tip_payouts (to_profile_id, from_name, amount_cents, kind)
      values (d.profile_id, v_tip.from_name, v_tip.amount_cents - v_tip.paid_cents, 'einzeln');
    update public.tips set paid_cents = amount_cents, paid_at = now() where id = v_tip.id;
  end if;
end $$;

-- Bar-Betrag eintragen: wird von den offenen Trinkgeldern abgezogen, aelteste zuerst
-- p_amount_cents = null -> alle offenen. p_from_name = null -> von allen.
create or replace function public.tip_cash(p_token text, p_amount_cents integer default null, p_from_name text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  d public.devices := public._me(p_token);
  v_open bigint;
  v_left integer;
  v_take integer;
  v_count int := 0;
  r public.tips;
begin
  select coalesce(sum(amount_cents - paid_cents), 0) into v_open from public.tips
    where to_profile_id = d.profile_id and paid_cents < amount_cents and (p_from_name is null or from_name = p_from_name);
  if v_open = 0 then raise exception 'Es ist nichts mehr offen.'; end if;
  if p_amount_cents is not null and (p_amount_cents < 1 or p_amount_cents > v_open) then
    raise exception 'Betrag muss zwischen 0,01 € und % € liegen (so viel ist offen).', replace(to_char(v_open / 100.0, 'FM999990.00'), '.', ',');
  end if;
  v_left := coalesce(p_amount_cents, v_open);
  insert into public.tip_payouts (to_profile_id, from_name, amount_cents, kind)
    values (d.profile_id, p_from_name, v_left, case when p_amount_cents is null then 'alle' else 'teilbetrag' end);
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

-- Push-Duplikate bei Trinkgeld verhindern (nur Edge Function)
create or replace function public.claim_tip(p_tip_id bigint)
returns setof public.tips language sql security definer set search_path = public as $$
  update public.tips set notified = true where id = p_tip_id and not notified returning *;
$$;
revoke all on function public.claim_tip(bigint) from public, anon, authenticated;
grant execute on function public.claim_tip(bigint) to service_role;

-- Oeffentliche Funktionen freigeben
grant execute on function public.profile_create(text, text, text, text, text) to anon, authenticated;
grant execute on function public.device_hello(text) to anon, authenticated;
grant execute on function public.link_create(text) to anon, authenticated;
grant execute on function public.link_redeem(text, text, text) to anon, authenticated;
grant execute on function public.my_devices(text) to anon, authenticated;
grant execute on function public.device_update(text, uuid, text, boolean) to anon, authenticated;
grant execute on function public.device_remove(text, uuid) to anon, authenticated;
grant execute on function public.register_push_device(text, text, text, text) to anon, authenticated;
grant execute on function public.tip_add(text, bigint, integer, text) to anon, authenticated;
grant execute on function public.tip_receive(text, bigint) to anon, authenticated;
grant execute on function public.tip_cash(text, integer, text) to anon, authenticated;

-- Realtime fuer Trinkgeld und Profile
do $$ begin alter publication supabase_realtime add table public.tips;     exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.profiles; exception when duplicate_object then null; end $$;
