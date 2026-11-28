-- Lucky Industries – Erweiterung 4: Planen, Zeit-Arten, Erinnerungen, Kategorien, Checklisten,
-- Lern-Modus, Snooze, Anhaenge, Chat. Nicht-destruktiv und mehrfach ausfuehrbar.

-- ============================================================ Auftraege: neue Spalten
alter table public.orders add column if not exists starts_at        timestamptz;
alter table public.orders add column if not exists timer_kind       text not null default 'minuten';
alter table public.orders add column if not exists group_id         text not null default 'sonstiges';
alter table public.orders add column if not exists checklist        jsonb not null default '[]'::jsonb;
alter table public.orders add column if not exists study_minutes    integer;
alter table public.orders add column if not exists study_state      text;
alter table public.orders add column if not exists study_started_at timestamptz;
alter table public.orders add column if not exists study_elapsed_sec integer not null default 0;
alter table public.orders add column if not exists snooze_until     timestamptz;
alter table public.orders add column if not exists attachments      jsonb not null default '[]'::jsonb;

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('geplant', 'angefordert', 'angenommen', 'unterwegs', 'abgeliefert', 'storniert'));
alter table public.orders drop constraint if exists orders_time_limit_sec_check;
alter table public.orders add constraint orders_time_limit_sec_check check (time_limit_sec between 30 and 31622400);
alter table public.orders drop constraint if exists orders_timer_kind_check;
alter table public.orders add constraint orders_timer_kind_check check (timer_kind in ('minuten', 'frist', 'kein'));
alter table public.orders drop constraint if exists orders_group_check;
alter table public.orders add constraint orders_group_check check (group_id in ('haushalt', 'schule', 'essen', 'hund', 'einkaufen', 'sonstiges'));
alter table public.orders drop constraint if exists orders_study_check;
alter table public.orders add constraint orders_study_check check (study_minutes is null or study_minutes between 5 and 600);

-- bestehende Auftraege einer Kategorie zuordnen
update public.orders set group_id = case category
  when 'kaffee' then 'essen' when 'tee' then 'essen' when 'wasser' then 'essen' when 'snack' then 'essen'
  when 'aufraeumen' then 'haushalt' when 'muell' then 'haushalt' when 'einkaufen' then 'einkaufen'
  when 'lernen' then 'schule' when 'hund' then 'hund' else 'sonstiges' end
where group_id = 'sonstiges' and category <> 'sonstiges';
update public.orders set starts_at = created_at where starts_at is null;

-- Zeitstempel/Status kommen weiterhin vom Server
create or replace function public.orders_before_write() returns trigger
language plpgsql as $$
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
    new.created_at := old.created_at;
    new.starts_at  := old.starts_at;
    new.timer_kind := old.timer_kind;
    new.time_limit_sec := old.time_limit_sec;
    new.deadline   := old.deadline;
    new.notified   := case when current_user in ('anon', 'authenticated') then old.notified else new.notified end;
    if new.status is distinct from old.status then
      if old.status = 'geplant' and new.status = 'angefordert' then
        -- geplanter Auftrag wird aktiv: Minuten-Timer startet jetzt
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

-- Punkte: ohne Timer = nie zu spaet; Rekorde nur bei Minuten-Timern, ab Startzeit gemessen
create or replace function public.orders_award_points() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_to uuid; v_dur double precision; v_best double precision;
begin
  v_to := coalesce(new.courier_profile_id, (select id from public.profiles where role = 'lieferant' order by created_at limit 1));
  if v_to is null then return new; end if;
  if new.status = 'abgeliefert' and old.status is distinct from 'abgeliefert' then
    insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 10, 'Lieferung', new.id);
    if new.deadline is null or new.delivered_at <= new.deadline then
      insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 5, 'Pünktlich', new.id);
    end if;
    if new.priority = 'sofort' then
      insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 10, 'SOFORT!-Auftrag', new.id);
    end if;
    if new.timer_kind = 'minuten' then
      v_dur := extract(epoch from new.delivered_at - coalesce(new.starts_at, new.created_at));
      select min(extract(epoch from delivered_at - coalesce(starts_at, created_at))) into v_best from public.orders
        where category = new.category and status = 'abgeliefert' and id <> new.id and delivered_at is not null and timer_kind = 'minuten';
      if v_best is not null and v_dur < v_best then
        insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 15, 'Neuer Rekord', new.id);
      end if;
    end if;
  end if;
  if new.rating = 5 and old.rating is distinct from 5 then
    insert into public.points_ledger (profile_id, delta, reason, order_id) values (v_to, 5, '5 Sterne', new.id);
  end if;
  return new;
end $$;

-- Wochenbericht: ohne Timer = puenktlich
create or replace function public._week_stats(p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  with d as (
    select * from public.orders where status = 'abgeliefert' and delivered_at >= p_from and delivered_at < p_to
  ), f as (
    select id, title, icon, extract(epoch from delivered_at - coalesce(starts_at, created_at))::int as sec from d where timer_kind = 'minuten' order by 4 limit 1
  ), top as (
    select title, max(icon) icon, count(*) n from public.orders
    where created_at >= p_from and created_at < p_to and status <> 'storniert' group by title order by 3 desc, 1 limit 1
  )
  select jsonb_build_object(
    'orders', (select count(*) from public.orders where created_at >= p_from and created_at < p_to),
    'delivered', (select count(*) from d),
    'cancelled', (select count(*) from public.orders where status = 'storniert' and created_at >= p_from and created_at < p_to),
    'on_time', (select count(*) from d where deadline is null or delivered_at <= deadline),
    'late', (select count(*) from d where deadline is not null and delivered_at > deadline),
    'avg_rating', (select round(avg(rating)::numeric, 2) from d where rating is not null),
    'ratings', (select count(*) from d where rating is not null),
    'avg_sec', (select round(avg(extract(epoch from delivered_at - coalesce(starts_at, created_at))))::int from d where timer_kind = 'minuten'),
    'fastest', (select to_jsonb(f) from f),
    'top', (select to_jsonb(top) from top),
    'tips_cents', (select coalesce(sum(amount_cents), 0) from public.tips where created_at >= p_from and created_at < p_to),
    'points', (select coalesce(sum(delta), 0) from public.points_ledger where delta > 0 and created_at >= p_from and created_at < p_to)
  );
$$;
revoke all on function public._week_stats(timestamptz, timestamptz) from public, anon, authenticated;

-- Checkliste atomar abhaken (nur verknuepfte Geraete)
create or replace function public.order_check_item(p_token text, p_order_id bigint, p_index int, p_done boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v jsonb;
begin
  update public.orders set checklist = jsonb_set(checklist, array[p_index::text, 'done'], to_jsonb(p_done))
    where id = p_order_id and p_index >= 0 and p_index < jsonb_array_length(checklist)
    returning checklist into v;
  if v is null then raise exception 'Punkt nicht gefunden.'; end if;
  return v;
end $$;

-- Lern-Timer (nur Lieferant)
create or replace function public.order_study(p_token text, p_order_id bigint, p_action text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token); o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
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

-- Spaeter erinnern (nur Lieferant, nur ohne festen Minuten-Timer)
create or replace function public.order_snooze(p_token text, p_order_id bigint, p_until timestamptz)
returns public.orders language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token); o public.orders;
begin
  if p_until <= now() or p_until > now() + interval '14 days' then raise exception 'Ungültige Zeit.'; end if;
  update public.orders set snooze_until = p_until
    where id = p_order_id and timer_kind in ('frist', 'kein') and status in ('angefordert', 'angenommen', 'unterwegs')
    returning * into o;
  if not found then raise exception 'Erinnern geht nur bei offenen Aufträgen ohne Minuten-Timer.'; end if;
  return o;
end $$;

-- ============================================================ Erinnerungen, geplante Starts, Ueberfaellig (Cron)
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
  -- 2) Erinnerungen vor Fristen (Minuten aus den Einstellungen, Standard 1 Tag + 1 Std)
  select coalesce(array(select jsonb_array_elements_text(value->'reminders')::int from public.app_settings where key = 'family'), array[1440, 60])
    into v_rem;
  if v_rem is null or array_length(v_rem, 1) is null then v_rem := array[1440, 60]; end if;
  v_rem := array(select x from unnest(v_rem) x order by x);  -- kleinster Abstand zuerst
  for o in select * from public.orders where timer_kind = 'frist' and status in ('angefordert', 'angenommen', 'unterwegs')
             and deadline > now() loop
    foreach m in array v_rem loop
      k := 'rem' || m;
      -- faellig? (nur wenn die Frist laenger ist als der Erinnerungs-Abstand)
      if now() >= o.deadline - make_interval(mins => m) and o.deadline - make_interval(mins => m) > o.starts_at then
        if not (k = any(o.notified)) then
          -- naechstliegende Erinnerung senden, groessere Abstaende als erledigt markieren (keine Doppel-Pushes)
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
revoke all on function public.run_order_jobs(boolean) from public, anon, authenticated;

-- wiederkehrende Auftraege: neue Felder aus der Vorlage uebernehmen
create or replace function public.run_recurring(p_send boolean default true)
returns integer language plpgsql security definer set search_path = public as $$
declare r public.recurring_orders; o public.orders; n int := 0; t jsonb;
begin
  for r in select * from public.recurring_orders where not paused and next_run_at <= now() for update skip locked loop
    t := r.template;
    if r.next_run_at > now() - interval '30 minutes' then
      insert into public.orders (category, title, icon, orderer, details, summary, note, time_limit_sec, priority, photo_required,
                                 recurring_id, timer_kind, group_id, checklist, study_minutes, attachments)
      values (t->>'category', t->>'title', coalesce(t->>'icon', '📦'), r.orderer, coalesce(t->'details', '{}'::jsonb),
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
revoke all on function public.run_recurring(boolean) from public, anon, authenticated;

create or replace function public.claim_order_kind(p_order_id bigint, p_kind text)
returns setof public.orders language sql security definer set search_path = public as $$
  update public.orders set notified = array_append(notified, p_kind)
  where id = p_order_id and not (p_kind = any(notified)) returning *;
$$;
revoke all on function public.claim_order_kind(bigint, text) from public, anon, authenticated;
grant execute on function public.claim_order_kind(bigint, text) to service_role;

-- ============================================================ Chat
alter table public.devices add column if not exists chat_push boolean not null default true;

create table if not exists public.chat_messages (
  id          bigint generated by default as identity primary key,
  created_at  timestamptz not null default now(),
  profile_id  uuid references public.profiles(id) on delete set null,
  author      text not null,
  order_id    bigint references public.orders(id) on delete cascade,
  body        text check (char_length(body) <= 1000),
  photo_path  text,
  reactions   jsonb not null default '{}'::jsonb,
  notified    boolean not null default false,
  check (coalesce(body, '') <> '' or photo_path is not null)
);
create index if not exists chat_order_idx on public.chat_messages (order_id, id);

create table if not exists public.chat_reads (
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  thread        text not null,
  last_read_id  bigint not null default 0,
  updated_at    timestamptz not null default now(),
  primary key (profile_id, thread)
);

alter table public.chat_messages enable row level security;
alter table public.chat_reads    enable row level security;
drop policy if exists "chat lesen" on public.chat_messages;
drop policy if exists "chat gelesen lesen" on public.chat_reads;
create policy "chat lesen"         on public.chat_messages for select to anon, authenticated using (true);
create policy "chat gelesen lesen" on public.chat_reads    for select to anon, authenticated using (true);
revoke all on public.chat_messages, public.chat_reads from anon, authenticated;
grant select on public.chat_messages, public.chat_reads to anon, authenticated;
grant all on public.chat_messages, public.chat_reads to service_role;

create or replace function public.chat_send(p_token text, p_order_id bigint, p_body text, p_photo_path text default null)
returns public.chat_messages language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles; m public.chat_messages;
begin
  select * into p from public.profiles where id = d.profile_id;
  if p_photo_path is not null and p_photo_path !~ '^chat/[a-f0-9-]+\.jpg$' then raise exception 'Ungültiges Foto.'; end if;
  if p_order_id is not null and not exists (select 1 from public.orders where id = p_order_id) then raise exception 'Auftrag nicht gefunden.'; end if;
  insert into public.chat_messages (profile_id, author, order_id, body, photo_path)
    values (p.id, p.name, p_order_id, nullif(btrim(left(coalesce(p_body, ''), 1000)), ''), p_photo_path)
    returning * into m;
  insert into public.chat_reads (profile_id, thread, last_read_id) values (p.id, coalesce('o' || p_order_id, 'family'), m.id)
    on conflict (profile_id, thread) do update set last_read_id = greatest(chat_reads.last_read_id, excluded.last_read_id), updated_at = now();
  return m;
end $$;

create or replace function public.chat_react(p_token text, p_message_id bigint, p_emoji text)
returns public.chat_messages language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); n text; m public.chat_messages; arr jsonb;
begin
  if p_emoji not in ('❤️', '😂', '👍', '😮', '🙏') then raise exception 'Reaktion nicht erlaubt.'; end if;
  select name into n from public.profiles where id = d.profile_id;
  select * into m from public.chat_messages where id = p_message_id for update;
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
  insert into public.chat_reads (profile_id, thread, last_read_id) values (d.profile_id, p_thread, p_last_id)
    on conflict (profile_id, thread) do update set last_read_id = greatest(chat_reads.last_read_id, excluded.last_read_id), updated_at = now();
end $$;

create or replace function public.device_set_chat_push(p_token text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  update public.devices set chat_push = p_on where id = d.id;
end $$;

create or replace function public.claim_chat(p_id bigint)
returns setof public.chat_messages language sql security definer set search_path = public as $$
  update public.chat_messages set notified = true where id = p_id and not notified returning *;
$$;
revoke all on function public.claim_chat(bigint) from public, anon, authenticated;
grant execute on function public.claim_chat(bigint) to service_role;

-- Empfaenger fuer Chat: alle anderen Profile mit Chat-Push
create or replace function public.chat_targets(p_exclude uuid)
returns setof public.push_subscriptions language sql stable security definer set search_path = public as $$
  select s.* from public.push_subscriptions s join public.devices d on d.id = s.device_id
  where d.push_enabled and d.chat_push and s.profile_id is distinct from p_exclude;
$$;
revoke all on function public.chat_targets(uuid) from public, anon, authenticated;
grant execute on function public.chat_targets(uuid) to service_role;

-- my_devices um Chat-Push erweitern
drop function if exists public.my_devices(text);
create or replace function public.my_devices(p_token text)
returns table (id uuid, name text, kind text, push_enabled boolean, report_push boolean, chat_push boolean, has_push boolean, last_seen timestamptz, created_at timestamptz, is_me boolean)
language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  return query
    select x.id, x.name, x.kind, x.push_enabled, x.report_push, x.chat_push,
           exists (select 1 from public.push_subscriptions s where s.device_id = x.id),
           x.last_seen, x.created_at, x.id = d.id
    from public.devices x where x.profile_id = d.profile_id
    order by (x.id = d.id) desc, x.last_seen desc;
end $$;

grant execute on function public.my_devices(text) to anon, authenticated;
grant execute on function public.order_check_item(text, bigint, int, boolean) to anon, authenticated;
grant execute on function public.order_study(text, bigint, text) to anon, authenticated;
grant execute on function public.order_snooze(text, bigint, timestamptz) to anon, authenticated;
grant execute on function public.chat_send(text, bigint, text, text) to anon, authenticated;
grant execute on function public.chat_react(text, bigint, text) to anon, authenticated;
grant execute on function public.chat_read(text, text, bigint) to anon, authenticated;
grant execute on function public.device_set_chat_push(text, boolean) to anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

do $$ begin alter publication supabase_realtime add table public.chat_messages; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.chat_reads;    exception when duplicate_object then null; end $$;

-- Standard-Erinnerungszeiten
update public.app_settings set value = value || '{"reminders": [1440, 60]}'::jsonb where key = 'family' and not (value ? 'reminders');

-- ============================================================ Cron
select cron.schedule('lucky-order-jobs', '* * * * *', $c$select public.run_order_jobs()$c$);
