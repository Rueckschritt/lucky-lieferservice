-- Lucky Industries – Version 5.1: Jedes Geraet handelt nur im Namen SEINES Profils
-- Aendert keine Daten, nur Pruef-Regeln. Gilt fuer alles, was die App direkt in die Tabelle "orders" schreibt
-- (Server-Funktionen mit Geraete-Token pruefen das Profil ohnehin selbst).
--   python tools/run_sql.py supabase/migration_010_eigenes_profil.sql
begin;

-- Profil des angemeldeten Geraets (ueber die unsichtbare Anmeldung)
create or replace function public.my_profile()
returns public.profiles language sql stable security definer set search_path = public as $$
  select p.* from public.devices d join public.profiles p on p.id = d.profile_id
  where auth.uid() is not null and d.auth_uid = auth.uid()
  order by d.last_seen desc limit 1
$$;
grant execute on function public.my_profile() to authenticated, service_role;
revoke execute on function public.my_profile() from anon;

create or replace function public.orders_before_write()
returns trigger language plpgsql as $$
declare v_start timestamptz; me public.profiles; v_client boolean := current_user in ('anon', 'authenticated');
begin
  if v_client then
    me := public.my_profile();
    if me.id is null then raise exception 'Dieses Gerät ist mit keinem Profil verbunden.' using errcode = '28000'; end if;
  end if;

  if tg_op = 'INSERT' then
    if v_client then
      -- Besteller ist IMMER das eigene Profil – egal, was mitgeschickt wird
      if me.role <> 'auftraggeber' then raise exception 'Nur Auftraggeber können bestellen.' using errcode = '28000'; end if;
      new.orderer := me.name;
      new.courier_profile_id := null;
      new.voucher_id := null;      -- Gutscheine nur ueber parent_voucher_redeem
      new.recurring_id := null;
      new.photo_path := null;
    end if;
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
    new.notified   := case when v_client then old.notified else new.notified end;
    if v_client then
      -- Besteller, Gutschein und Wiederholung kann die App nie umschreiben
      new.orderer := old.orderer;
      new.voucher_id := old.voucher_id;
      new.recurring_id := old.recurring_id;
      -- Bewerten nur durch den Besteller selbst
      if new.rating is distinct from old.rating or new.rating_comment is distinct from old.rating_comment then
        if me.role <> 'auftraggeber' or lower(btrim(me.name)) <> lower(btrim(old.orderer)) then
          raise exception 'Nur % kann diesen Auftrag bewerten.', old.orderer using errcode = '28000';
        end if;
        if old.status <> 'abgeliefert' then raise exception 'Bewerten geht erst nach dem Abliefern.'; end if;
      end if;
      -- Lieferant ist immer das eigene Profil
      if new.courier_profile_id is distinct from old.courier_profile_id then
        if me.role <> 'lieferant' or new.courier_profile_id is distinct from me.id then
          raise exception 'Ein Auftrag kann nur dem eigenen Lieferanten-Profil zugeordnet werden.' using errcode = '28000';
        end if;
      end if;
      -- Status: Lieferant liefert, Besteller storniert
      if new.status is distinct from old.status then
        if new.status in ('angenommen', 'unterwegs', 'abgeliefert') then
          if me.role <> 'lieferant' then raise exception 'Nur der Lieferant kann den Status ändern.' using errcode = '28000'; end if;
        elsif new.status = 'storniert' then
          if me.role <> 'auftraggeber' or lower(btrim(me.name)) <> lower(btrim(old.orderer)) then
            raise exception 'Nur % kann diesen Auftrag stornieren.', old.orderer using errcode = '28000';
          end if;
        else
          raise exception 'Diese Status-Änderung ist nicht erlaubt.' using errcode = '28000';
        end if;
      end if;
      if new.photo_path is distinct from old.photo_path and me.role <> 'lieferant' then
        raise exception 'Nur der Lieferant lädt das Liefer-Foto hoch.' using errcode = '28000';
      end if;
    end if;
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

-- Wiederkehrende Auftraege: Besteller ist immer das eigene Profil (p_orderer wird ignoriert)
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
      values (p.family_id, p.name, p.name, p_template, p_kind, v_days, v_t, public.recurring_next(v_days, v_t, now()))
      returning * into r;
  else
    -- nur eigene wiederkehrende Auftraege bearbeiten
    update public.recurring_orders set template = p_template, kind = p_kind, weekdays = v_days,
      time_of_day = v_t, next_run_at = public.recurring_next(v_days, v_t, now())
      where id = p_id and family_id = p.family_id and lower(orderer) = lower(p.name) returning * into r;
    if not found then raise exception 'Nur eigene wiederkehrende Aufträge können bearbeitet werden.'; end if;
  end if;
  return r;
end $$;

create or replace function public.recurring_delete(p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  delete from public.recurring_orders where id = p_id and family_id = p.family_id and lower(orderer) = lower(p.name);
  if not found then raise exception 'Nur eigene wiederkehrende Aufträge können gelöscht werden.'; end if;
end $$;

create or replace function public.recurring_set_paused(p_token text, p_id bigint, p_paused boolean)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  update public.recurring_orders set paused = p_paused,
    next_run_at = case when p_paused then next_run_at else public.recurring_next(weekdays, time_of_day, now()) end
    where id = p_id and family_id = p.family_id and lower(orderer) = lower(p.name);
  if not found then raise exception 'Nur eigene wiederkehrende Aufträge können pausiert werden.'; end if;
end $$;

commit;
