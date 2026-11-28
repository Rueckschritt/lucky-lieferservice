-- Lucky Industries – Erweiterung 5: Gutscheine vom Lieferanten fuer die Eltern (Stempelkarten)
-- Nicht-destruktiv und mehrfach ausfuehrbar.

alter table public.vouchers add column if not exists direction      text not null default 'an_lieferant';
alter table public.vouchers add column if not exists to_profile_id  uuid references public.profiles(id) on delete set null;
alter table public.vouchers add column if not exists from_profile_id uuid references public.profiles(id) on delete set null;
alter table public.vouchers add column if not exists template       jsonb;
alter table public.vouchers add column if not exists special        text;
alter table public.vouchers add column if not exists uses_total     integer not null default 1;
alter table public.vouchers add column if not exists uses_done      integer not null default 0;
alter table public.vouchers add column if not exists uses_pending   integer not null default 0;
alter table public.vouchers add column if not exists design         text not null default 'gold';
alter table public.orders   add column if not exists voucher_id     bigint references public.vouchers(id) on delete set null;

alter table public.vouchers drop constraint if exists vouchers_status_check;
alter table public.vouchers add constraint vouchers_status_check check (status in ('aktiv', 'angefragt', 'eingeloest', 'abgelehnt', 'aufgebraucht'));
alter table public.vouchers drop constraint if exists vouchers_source_check;
alter table public.vouchers add constraint vouchers_source_check check (source in ('shop', 'geschenk', 'lieferant'));
alter table public.vouchers drop constraint if exists vouchers_direction_check;
alter table public.vouchers add constraint vouchers_direction_check check (direction in ('an_lieferant', 'an_eltern'));
alter table public.vouchers drop constraint if exists vouchers_uses_check;
alter table public.vouchers add constraint vouchers_uses_check check (uses_total between 1 and 50 and uses_done >= 0 and uses_pending >= 0 and uses_done + uses_pending <= uses_total);
alter table public.vouchers drop constraint if exists vouchers_design_check;
alter table public.vouchers add constraint vouchers_design_check check (design in ('gold', 'gruen', 'geburtstag', 'weihnachten', 'herz', 'nacht'));

-- Lieferant erstellt einen Gutschein fuer einen Auftraggeber (oder alle)
create or replace function public.courier_voucher_create(
  p_token text, p_to uuid, p_template jsonb, p_title text, p_emoji text, p_special text,
  p_uses integer, p_expires date, p_note text, p_design text)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token); t public.profiles; v public.vouchers;
begin
  if p_to is not null then
    select * into t from public.profiles where id = p_to and role = 'auftraggeber';
    if not found then raise exception 'Empfänger nicht gefunden.'; end if;
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 60 then raise exception 'Bitte einen Titel (1–60 Zeichen).'; end if;
  if p_uses is null or p_uses not between 1 and 50 then raise exception 'Anzahl zwischen 1 und 50.'; end if;
  if p_template is not null and (p_template->>'category') is null then raise exception 'Auftragsart fehlt.'; end if;
  insert into public.vouchers (code, profile_id, owner_name, title, emoji, note, source, given_by, expires_at,
                               direction, to_profile_id, from_profile_id, template, special, uses_total, design)
    values (public._voucher_code(), p_to, coalesce(t.name, 'Alle Auftraggeber'), btrim(p_title),
            coalesce(nullif(btrim(p_emoji), ''), '🎁'), nullif(left(btrim(coalesce(p_note, '')), 200), ''), 'lieferant', c.name,
            case when p_expires is null then null else ((p_expires + 1)::timestamp at time zone 'Europe/Berlin') end,
            'an_eltern', p_to, c.id, p_template, nullif(left(btrim(coalesce(p_special, '')), 120), ''), p_uses,
            coalesce(nullif(p_design, ''), 'gold'))
    returning * into v;
  return v;
end $$;

-- Auftraggeber loest einen Stempel ein -> es entsteht ein normaler Auftrag
create or replace function public.parent_voucher_redeem(p_token text, p_id bigint, p_starts_at timestamptz default null)
returns public.orders language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); v public.vouchers; o public.orders; t jsonb; v_note text;
begin
  select * into v from public.vouchers where id = p_id for update;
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
  insert into public.orders (category, title, icon, orderer, details, summary, note, time_limit_sec, priority,
                             timer_kind, group_id, voucher_id, starts_at, checklist, attachments)
  values (coalesce(t->>'category', 'sonstiges'), left(v.title, 60), coalesce(t->>'icon', v.emoji), p.name,
          coalesce(t->'details', '{}'::jsonb), coalesce(nullif(t->>'summary', ''), v.special, ''), v_note,
          coalesce((t->>'time_limit_sec')::int, 900), 'normal', 'minuten', coalesce(t->>'group_id', 'sonstiges'), v.id,
          p_starts_at, '[]'::jsonb, '[]'::jsonb)
  returning * into o;
  update public.vouchers set uses_pending = uses_pending + 1 where id = v.id;
  return o;
end $$;

-- Stempel nach dem Abliefern abziehen (bzw. bei Storno zurueckgeben)
create or replace function public.orders_voucher_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.voucher_id is null or new.status is not distinct from old.status then return new; end if;
  if new.status = 'abgeliefert' then
    update public.vouchers set uses_pending = greatest(uses_pending - 1, 0), uses_done = uses_done + 1,
      status = case when uses_done + 1 >= uses_total then 'aufgebraucht' else status end,
      decided_at = case when uses_done + 1 >= uses_total then now() else decided_at end
      where id = new.voucher_id;
  elsif new.status = 'storniert' then
    update public.vouchers set uses_pending = greatest(uses_pending - 1, 0) where id = new.voucher_id;
  end if;
  return new;
end $$;
drop trigger if exists orders_voucher_stamp on public.orders;
create trigger orders_voucher_stamp after update on public.orders
  for each row execute function public.orders_voucher_stamp();

-- Gutschein-Lieferungen geben keine Punkte (kein Selbst-Farmen)
create or replace function public.orders_award_points() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_to uuid; v_dur double precision; v_best double precision;
begin
  if new.voucher_id is not null then return new; end if;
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

-- Bisherige Gutschein-Funktionen nur fuer Gutscheine an den Lieferanten
create or replace function public.voucher_request(p_token text, p_id bigint)
returns public.vouchers language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v public.vouchers;
begin
  select * into v from public.vouchers where id = p_id and profile_id = d.profile_id and direction = 'an_lieferant' for update;
  if not found then raise exception 'Dieser Gutschein gehört nicht zu deinem Profil.' using errcode = '28000'; end if;
  if v.status <> 'aktiv' then raise exception 'Gutschein ist nicht mehr aktiv.'; end if;
  if v.expires_at is not null and v.expires_at < now() then raise exception 'Gutschein ist abgelaufen.'; end if;
  update public.vouchers set status = 'angefragt', requested_at = now() where id = p_id returning * into v;
  return v;
end $$;

grant execute on function public.courier_voucher_create(text, uuid, jsonb, text, text, text, integer, date, text, text) to anon, authenticated;
grant execute on function public.parent_voucher_redeem(text, bigint, timestamptz) to anon, authenticated;
