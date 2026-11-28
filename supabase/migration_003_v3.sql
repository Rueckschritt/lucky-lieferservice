-- Lucky Industries – Erweiterung 3: Wiederkehrende Auftraege, Fotos, Punkte, Shop, Gutscheine,
-- Wochenberichte, Geburtstage. Nicht-destruktiv und mehrfach ausfuehrbar.
-- Platzhalter {{SUPABASE_URL}} / {{SUPABASE_KEY}} werden von tools/run_sql.py ersetzt.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ============================================================ Spalten
alter table public.orders   add column if not exists photo_required boolean not null default false;
alter table public.orders   add column if not exists photo_path text;
alter table public.orders   add column if not exists recurring_id bigint;
alter table public.profiles add column if not exists birthday date;
alter table public.devices  add column if not exists report_push boolean not null default true;

-- Interner Helfer: Profil zu einem Geraete-Token (fuer Edge Functions)
create or replace function public.token_profile(p_token text)
returns json language plpgsql stable security definer set search_path = public as $$
declare d public.devices; p public.profiles;
begin
  select * into d from public.devices where token_hash = public._hash(p_token);
  if not found then return null; end if;
  select * into p from public.profiles where id = d.profile_id;
  return json_build_object('device_id', d.id, 'profile_id', p.id, 'name', p.name, 'role', p.role);
end $$;
revoke all on function public.token_profile(text) from public, anon, authenticated;
grant execute on function public.token_profile(text) to service_role;

-- Pruefen, dass das Geraet zu einem Auftraggeber gehoert
create or replace function public._parent(p_token text) returns public.profiles
language plpgsql stable security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles;
begin
  select * into p from public.profiles where id = d.profile_id;
  if p.role <> 'auftraggeber' then raise exception 'Nur für Auftraggeber.' using errcode = '28000'; end if;
  return p;
end $$;
revoke all on function public._parent(text) from public, anon, authenticated;

create or replace function public._courier(p_token text) returns public.profiles
language plpgsql stable security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles;
begin
  select * into p from public.profiles where id = d.profile_id;
  if p.role <> 'lieferant' then raise exception 'Nur für den Lieferanten.' using errcode = '28000'; end if;
  return p;
end $$;
revoke all on function public._courier(text) from public, anon, authenticated;

-- Push ueber die Edge Function ausloesen (vom Server aus, z. B. per Cron)
create or replace function public._push(p_body jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := '{{SUPABASE_URL}}/functions/v1/send-push',
    body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', '{{SUPABASE_KEY}}')
  );
end $$;
revoke all on function public._push(jsonb) from public, anon, authenticated;

-- ============================================================ Geburtstag & Wochenbericht-Push
create or replace function public.profile_set_birthday(p_token text, p_birthday date)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  update public.profiles set birthday = p_birthday where id = d.profile_id;
end $$;

create or replace function public.device_set_report_push(p_token text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  update public.devices set report_push = p_on where id = d.id;
end $$;

-- ============================================================ Foto-Pflicht
create or replace function public.orders_photo_check() returns trigger
language plpgsql as $$
begin
  if new.status = 'abgeliefert' and old.status is distinct from 'abgeliefert'
     and new.photo_required and coalesce(new.photo_path, '') = '' then
    raise exception 'Für diesen Auftrag ist ein Foto beim Abliefern nötig.' using errcode = '23514';
  end if;
  if new.photo_path is distinct from old.photo_path and new.photo_path is not null
     and new.photo_path !~ ('^orders/' || new.id || '/[a-f0-9-]+\.jpg$') then
    raise exception 'Ungültiger Foto-Pfad.';
  end if;
  return new;
end $$;
drop trigger if exists orders_photo_check on public.orders;
create trigger orders_photo_check before update on public.orders
  for each row execute function public.orders_photo_check();

-- Privater Speicher fuer Fotos (kein oeffentlicher Zugriff; nur ueber signierte Links der Edge Function)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('delivery-photos', 'delivery-photos', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg'];

-- ============================================================ Punkte
create table if not exists public.points_ledger (
  id          bigint generated by default as identity primary key,
  created_at  timestamptz not null default now(),
  profile_id  uuid references public.profiles(id) on delete cascade,
  delta       integer not null,
  reason      text not null,
  order_id    bigint references public.orders(id) on delete set null,
  voucher_id  bigint
);
create index if not exists points_profile_idx on public.points_ledger (profile_id, created_at);
alter table public.points_ledger enable row level security;
drop policy if exists "punkte lesen" on public.points_ledger;
create policy "punkte lesen" on public.points_ledger for select to anon, authenticated using (true);
revoke all on public.points_ledger from anon, authenticated;
grant select on public.points_ledger to anon, authenticated;
grant all on public.points_ledger to service_role;

create or replace function public.points_balance(p_profile uuid) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(sum(delta), 0)::int from public.points_ledger where profile_id = p_profile;
$$;
grant execute on function public.points_balance(uuid) to anon, authenticated;

-- Punkte automatisch bei Lieferung und 5-Sterne-Bewertung
create or replace function public.orders_award_points() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_to uuid;
  v_dur double precision;
  v_best double precision;
begin
  v_to := coalesce(new.courier_profile_id, (select id from public.profiles where role = 'lieferant' order by created_at limit 1));
  if v_to is null then return new; end if;
  if new.status = 'abgeliefert' and old.status is distinct from 'abgeliefert' then
    insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 10, 'Lieferung', new.id);
    if new.delivered_at <= new.deadline then
      insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 5, 'Pünktlich', new.id);
    end if;
    if new.priority = 'sofort' then
      insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 10, 'SOFORT!-Auftrag', new.id);
    end if;
    v_dur := extract(epoch from new.delivered_at - new.created_at);
    select min(extract(epoch from delivered_at - created_at)) into v_best from public.orders
      where category = new.category and status = 'abgeliefert' and id <> new.id and delivered_at is not null;
    if v_best is not null and v_dur < v_best then
      insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 15, 'Neuer Rekord', new.id);
    end if;
  end if;
  if new.rating = 5 and old.rating is distinct from 5 then
    insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 5, '5 Sterne', new.id);
  end if;
  return new;
end $$;
drop trigger if exists orders_award_points on public.orders;
create trigger orders_award_points after update on public.orders
  for each row execute function public.orders_award_points();

-- ============================================================ Shop & Gutscheine
create table if not exists public.rewards (
  id          bigint generated by default as identity primary key,
  created_at  timestamptz not null default now(),
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  emoji       text not null default '🎁' check (char_length(emoji) <= 16),
  price       integer not null check (price between 1 and 100000),
  stock       integer check (stock is null or stock >= 0),
  active      boolean not null default true,
  created_by  text
);

create table if not exists public.vouchers (
  id            bigint generated by default as identity primary key,
  code          text not null unique,
  created_at    timestamptz not null default now(),
  profile_id    uuid references public.profiles(id) on delete cascade,
  owner_name    text not null,
  title         text not null,
  emoji         text not null default '🎁',
  note          text,
  source        text not null check (source in ('shop', 'geschenk')),
  reward_id     bigint references public.rewards(id) on delete set null,
  price_paid    integer not null default 0,
  given_by      text,
  status        text not null default 'aktiv' check (status in ('aktiv', 'angefragt', 'eingeloest', 'abgelehnt')),
  expires_at    timestamptz,
  requested_at  timestamptz,
  decided_at    timestamptz,
  decided_by    text,
  notified      text[] not null default '{}'
);

alter table public.rewards  enable row level security;
alter table public.vouchers enable row level security;
drop policy if exists "rewards lesen" on public.rewards;
drop policy if exists "vouchers lesen" on public.vouchers;
create policy "rewards lesen"  on public.rewards  for select to anon, authenticated using (true);
create policy "vouchers lesen" on public.vouchers for select to anon, authenticated using (true);
revoke all on public.rewards, public.vouchers from anon, authenticated;
grant select on public.rewards, public.vouchers to anon, authenticated;
grant all on public.rewards, public.vouchers to service_role;

create or replace function public._voucher_code() returns text language sql volatile as $$
  select 'LI-' || upper(substr(md5(gen_random_uuid()::text), 1, 4)) || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 4));
$$;

create or replace function public.reward_save(p_token text, p_id bigint, p_name text, p_emoji text, p_price integer, p_stock integer, p_active boolean)
returns public.rewards language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); r public.rewards;
begin
  if p_id is null then
    insert into public.rewards (name, emoji, price, stock, active, created_by)
      values (btrim(p_name), coalesce(nullif(btrim(p_emoji), ''), '🎁'), p_price, p_stock, coalesce(p_active, true), p.name)
      returning * into r;
  else
    update public.rewards set name = btrim(p_name), emoji = coalesce(nullif(btrim(p_emoji), ''), '🎁'), price = p_price,
      stock = p_stock, active = coalesce(p_active, active) where id = p_id returning * into r;
    if not found then raise exception 'Belohnung nicht gefunden.'; end if;
  end if;
  return r;
end $$;

create or replace function public.reward_delete(p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  delete from public.rewards where id = p_id;
end $$;

-- Lieferant kauft eine Belohnung -> Gutschein
create or replace function public.reward_buy(p_token text, p_reward_id bigint)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare
  c public.profiles := public._courier(p_token);
  r public.rewards;
  v public.vouchers;
  bal integer;
begin
  perform pg_advisory_xact_lock(hashtext(c.id::text));
  select * into r from public.rewards where id = p_reward_id and active for update;
  if not found then raise exception 'Diese Belohnung gibt es nicht (mehr).'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'Leider ausverkauft.'; end if;
  bal := public.points_balance(c.id);
  if bal < r.price then raise exception 'Nicht genug Punkte: Du hast %, brauchst %.', bal, r.price; end if;
  if r.stock is not null then update public.rewards set stock = stock - 1 where id = r.id; end if;
  insert into public.vouchers (code, profile_id, owner_name, title, emoji, source, reward_id, price_paid)
    values (public._voucher_code(), c.id, c.name, r.name, r.emoji, 'shop', r.id, r.price) returning * into v;
  insert into public.points_ledger (profile_id, delta, reason, voucher_id) values (c.id, -r.price, 'Gekauft: ' || r.name, v.id);
  return v;
end $$;

-- Eltern verschenken einen Gutschein (ohne Punkte)
create or replace function public.voucher_gift(p_token text, p_title text, p_emoji text, p_note text, p_expires date, p_to uuid default null)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); c public.profiles; v public.vouchers;
begin
  select * into c from public.profiles where id = p_to and role = 'lieferant';
  if not found then select * into c from public.profiles where role = 'lieferant' order by created_at limit 1; end if;
  if not found then raise exception 'Es gibt noch kein Lieferanten-Profil.'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 60 then raise exception 'Bitte einen Titel (1–60 Zeichen).'; end if;
  insert into public.vouchers (code, profile_id, owner_name, title, emoji, note, source, given_by, expires_at)
    values (public._voucher_code(), c.id, c.name, btrim(p_title), coalesce(nullif(btrim(p_emoji), ''), '🎁'),
            nullif(left(btrim(coalesce(p_note, '')), 140), ''), 'geschenk', p.name,
            case when p_expires is null then null else ((p_expires + 1)::timestamp at time zone 'Europe/Berlin') end)
    returning * into v;
  return v;
end $$;

-- Lieferant moechte einloesen
create or replace function public.voucher_request(p_token text, p_id bigint)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v public.vouchers;
begin
  select * into v from public.vouchers where id = p_id and profile_id = d.profile_id for update;
  if not found then raise exception 'Dieser Gutschein gehört nicht zu deinem Profil.' using errcode = '28000'; end if;
  if v.status <> 'aktiv' then raise exception 'Gutschein ist nicht mehr aktiv.'; end if;
  if v.expires_at is not null and v.expires_at < now() then raise exception 'Gutschein ist abgelaufen.'; end if;
  update public.vouchers set status = 'angefragt', requested_at = now() where id = p_id returning * into v;
  return v;
end $$;

-- Eltern bestaetigen oder lehnen ab (dann Punkte zurueck)
create or replace function public.voucher_decide(p_token text, p_id bigint, p_accept boolean)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); v public.vouchers;
begin
  select * into v from public.vouchers where id = p_id for update;
  if not found then raise exception 'Gutschein nicht gefunden.'; end if;
  if v.status <> 'angefragt' then raise exception 'Gutschein wartet nicht auf Bestätigung.'; end if;
  if p_accept then
    update public.vouchers set status = 'eingeloest', decided_at = now(), decided_by = p.name where id = p_id returning * into v;
  else
    update public.vouchers set status = 'abgelehnt', decided_at = now(), decided_by = p.name where id = p_id returning * into v;
    if v.price_paid > 0 then
      insert into public.points_ledger (profile_id, delta, reason, voucher_id) values (v.profile_id, v.price_paid, 'Zurück: ' || v.title, v.id);
      if v.reward_id is not null then update public.rewards set stock = stock + 1 where id = v.reward_id and stock is not null; end if;
    end if;
  end if;
  return v;
end $$;

create or replace function public.claim_voucher(p_id bigint, p_kind text)
returns setof public.vouchers language sql security definer set search_path = public as $$
  update public.vouchers set notified = array_append(notified, p_kind) where id = p_id and not (p_kind = any(notified)) returning *;
$$;
revoke all on function public.claim_voucher(bigint, text) from public, anon, authenticated;
grant execute on function public.claim_voucher(bigint, text) to service_role;

-- ============================================================ Wiederkehrende Auftraege
create table if not exists public.recurring_orders (
  id            bigint generated by default as identity primary key,
  created_at    timestamptz not null default now(),
  created_by    text,
  orderer       text not null,
  template      jsonb not null,
  kind          text not null check (kind in ('taeglich', 'wochentage', 'woechentlich')),
  weekdays      int[] not null,
  time_of_day   time not null,
  paused        boolean not null default false,
  last_run_at   timestamptz,
  next_run_at   timestamptz
);
alter table public.recurring_orders enable row level security;
drop policy if exists "wiederkehrend lesen" on public.recurring_orders;
create policy "wiederkehrend lesen" on public.recurring_orders for select to anon, authenticated using (true);
revoke all on public.recurring_orders from anon, authenticated;
grant select on public.recurring_orders to anon, authenticated;
grant all on public.recurring_orders to service_role;

-- Naechster Termin (Zeitzone Europe/Berlin)
create or replace function public.recurring_next(p_weekdays int[], p_time time, p_after timestamptz)
returns timestamptz language plpgsql stable as $$
declare v_day date := (p_after at time zone 'Europe/Berlin')::date; v_c timestamptz; i int;
begin
  for i in 0..8 loop
    v_c := ((v_day + i) + p_time) at time zone 'Europe/Berlin';
    if v_c > p_after and extract(isodow from (v_day + i))::int = any(p_weekdays) then return v_c; end if;
  end loop;
  return null;
end $$;

create or replace function public.recurring_save(p_token text, p_id bigint, p_orderer text, p_template jsonb, p_kind text, p_weekdays int[], p_time text)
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
    insert into public.recurring_orders (created_by, orderer, template, kind, weekdays, time_of_day, next_run_at)
      values (p.name, btrim(p_orderer), p_template, p_kind, v_days, v_t, public.recurring_next(v_days, v_t, now()))
      returning * into r;
  else
    update public.recurring_orders set orderer = btrim(p_orderer), template = p_template, kind = p_kind, weekdays = v_days,
      time_of_day = v_t, next_run_at = public.recurring_next(v_days, v_t, now())
      where id = p_id returning * into r;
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
    where id = p_id;
end $$;

create or replace function public.recurring_delete(p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  delete from public.recurring_orders where id = p_id;
end $$;

-- Laeuft jede Minute (pg_cron). Erstellt faellige Auftraege und loest Push aus.
create or replace function public.run_recurring(p_send boolean default true)
returns integer language plpgsql security definer set search_path = public as $$
declare r public.recurring_orders; o public.orders; n int := 0; t jsonb;
begin
  for r in select * from public.recurring_orders where not paused and next_run_at <= now() for update skip locked loop
    t := r.template;
    -- verpasste Termine (> 30 Min. alt) nicht nachholen, nur weiterschalten
    if r.next_run_at > now() - interval '30 minutes' then
      insert into public.orders (category, title, icon, orderer, details, summary, note, time_limit_sec, priority, photo_required, recurring_id)
      values (t->>'category', t->>'title', coalesce(t->>'icon', '📦'), r.orderer, coalesce(t->'details', '{}'::jsonb),
              coalesce(t->>'summary', ''), nullif(t->>'note', ''), coalesce((t->>'time_limit_sec')::int, 600),
              coalesce(t->>'priority', 'normal'), coalesce((t->>'photo_required')::boolean, false), r.id)
      returning * into o;
      n := n + 1;
      if p_send then perform public._push(jsonb_build_object('type', 'new', 'orderId', o.id)); end if;
    end if;
    update public.recurring_orders set last_run_at = now(), next_run_at = public.recurring_next(weekdays, time_of_day, now()) where id = r.id;
  end loop;
  return n;
end $$;
revoke all on function public.run_recurring(boolean) from public, anon, authenticated;

-- ============================================================ Wochenberichte
create table if not exists public.weekly_reports (
  id          bigint generated by default as identity primary key,
  week_start  date not null unique,
  created_at  timestamptz not null default now(),
  data        jsonb not null,
  notified    boolean not null default false
);
alter table public.weekly_reports enable row level security;
drop policy if exists "berichte lesen" on public.weekly_reports;
create policy "berichte lesen" on public.weekly_reports for select to anon, authenticated using (true);
revoke all on public.weekly_reports from anon, authenticated;
grant select on public.weekly_reports to anon, authenticated;
grant all on public.weekly_reports to service_role;

create or replace function public._week_stats(p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  with d as (
    select * from public.orders where status = 'abgeliefert' and delivered_at >= p_from and delivered_at < p_to
  ), f as (
    select id, title, icon, extract(epoch from delivered_at - created_at)::int as sec from d order by 4 limit 1
  ), top as (
    select title, max(icon) icon, count(*) n from public.orders
    where created_at >= p_from and created_at < p_to and status <> 'storniert' group by title order by 3 desc, 1 limit 1
  )
  select jsonb_build_object(
    'orders', (select count(*) from public.orders where created_at >= p_from and created_at < p_to),
    'delivered', (select count(*) from d),
    'cancelled', (select count(*) from public.orders where status = 'storniert' and created_at >= p_from and created_at < p_to),
    'on_time', (select count(*) from d where delivered_at <= deadline),
    'late', (select count(*) from d where delivered_at > deadline),
    'avg_rating', (select round(avg(rating)::numeric, 2) from d where rating is not null),
    'ratings', (select count(*) from d where rating is not null),
    'avg_sec', (select round(avg(extract(epoch from delivered_at - created_at)))::int from d),
    'fastest', (select to_jsonb(f) from f),
    'top', (select to_jsonb(top) from top),
    'tips_cents', (select coalesce(sum(amount_cents), 0) from public.tips where created_at >= p_from and created_at < p_to),
    'points', (select coalesce(sum(delta), 0) from public.points_ledger where delta > 0 and created_at >= p_from and created_at < p_to)
  );
$$;

create or replace function public.make_weekly_report(p_week_start date)
returns public.weekly_reports language plpgsql security definer set search_path = public as $$
declare
  s timestamptz := (p_week_start::timestamp) at time zone 'Europe/Berlin';
  e timestamptz := ((p_week_start + 7)::timestamp) at time zone 'Europe/Berlin';
  ps timestamptz := ((p_week_start - 7)::timestamp) at time zone 'Europe/Berlin';
  r public.weekly_reports;
begin
  insert into public.weekly_reports (week_start, data)
    values (p_week_start, jsonb_build_object('week', public._week_stats(s, e), 'prev', public._week_stats(ps, s)))
  on conflict (week_start) do update set data = excluded.data, created_at = now()
  returning * into r;
  return r;
end $$;
revoke all on function public.make_weekly_report(date) from public, anon, authenticated;

-- Laeuft stuendlich am Sonntag; erzeugt um 18 Uhr (Berlin) den Bericht der laufenden Woche
create or replace function public.run_weekly_report(p_force boolean default false, p_send boolean default true)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_now timestamp := now() at time zone 'Europe/Berlin'; v_week date; r public.weekly_reports;
begin
  if not p_force and not (extract(isodow from v_now) = 7 and extract(hour from v_now) = 18) then return null; end if;
  v_week := v_now::date - (extract(isodow from v_now)::int - 1);
  if not p_force and exists (select 1 from public.weekly_reports where week_start = v_week and notified) then return null; end if;
  r := public.make_weekly_report(v_week);
  if p_send then perform public._push(jsonb_build_object('type', 'report', 'reportId', r.id)); end if;
  return r.id;
end $$;
revoke all on function public.run_weekly_report(boolean, boolean) from public, anon, authenticated;

create or replace function public.claim_report(p_id bigint)
returns setof public.weekly_reports language sql security definer set search_path = public as $$
  update public.weekly_reports set notified = true where id = p_id and not notified returning *;
$$;
revoke all on function public.claim_report(bigint) from public, anon, authenticated;
grant execute on function public.claim_report(bigint) to service_role;

-- Empfaenger fuer Wochenbericht: Auftraggeber-Geraete mit Bericht-Push (+ alte Abos)
create or replace function public.report_targets()
returns setof public.push_subscriptions language sql stable security definer set search_path = public as $$
  select s.* from public.push_subscriptions s left join public.devices d on d.id = s.device_id
  where s.role = 'auftraggeber' and (s.device_id is null or (d.push_enabled and d.report_push));
$$;
revoke all on function public.report_targets() from public, anon, authenticated;
grant execute on function public.report_targets() to service_role;

-- ============================================================ Rechte
grant execute on function public.profile_set_birthday(text, date) to anon, authenticated;
grant execute on function public.device_set_report_push(text, boolean) to anon, authenticated;
grant execute on function public.reward_save(text, bigint, text, text, integer, integer, boolean) to anon, authenticated;
grant execute on function public.reward_delete(text, bigint) to anon, authenticated;
grant execute on function public.reward_buy(text, bigint) to anon, authenticated;
grant execute on function public.voucher_gift(text, text, text, text, date, uuid) to anon, authenticated;
grant execute on function public.voucher_request(text, bigint) to anon, authenticated;
grant execute on function public.voucher_decide(text, bigint, boolean) to anon, authenticated;
grant execute on function public.recurring_save(text, bigint, text, jsonb, text, int[], text) to anon, authenticated;
grant execute on function public.recurring_set_paused(text, bigint, boolean) to anon, authenticated;
grant execute on function public.recurring_delete(text, bigint) to anon, authenticated;
revoke all on function public._voucher_code() from public, anon, authenticated;
revoke all on function public._week_stats(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.recurring_next(int[], time, timestamptz) from anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

-- my_devices um Bericht-Push erweitern
drop function if exists public.my_devices(text);
create or replace function public.my_devices(p_token text)
returns table (id uuid, name text, kind text, push_enabled boolean, report_push boolean, has_push boolean, last_seen timestamptz, created_at timestamptz, is_me boolean)
language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  return query
    select x.id, x.name, x.kind, x.push_enabled, x.report_push,
           exists (select 1 from public.push_subscriptions s where s.device_id = x.id),
           x.last_seen, x.created_at, x.id = d.id
    from public.devices x where x.profile_id = d.profile_id
    order by (x.id = d.id) desc, x.last_seen desc;
end $$;
grant execute on function public.my_devices(text) to anon, authenticated;

-- ============================================================ Realtime
do $$ begin alter publication supabase_realtime add table public.points_ledger;    exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.rewards;          exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.vouchers;         exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.recurring_orders; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.weekly_reports;   exception when duplicate_object then null; end $$;

-- ============================================================ Cron-Jobs
select cron.schedule('lucky-recurring', '* * * * *', $c$select public.run_recurring()$c$);
select cron.schedule('lucky-weekly-report', '0 * * * 0', $c$select public.run_weekly_report()$c$);
