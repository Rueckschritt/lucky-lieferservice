-- Lucky Industries – Version 6: Café-Karte, Rezepte, Pinnwaende, Ausweis, Siri-Kurzbefehle
-- Nur neue Tabellen/Spalten/Funktionen. Bestehende Zeilen werden nicht geloescht.
--   python tools/run_sql.py supabase/migration_011_v6.sql
begin;

-- ------------------------------------------------------------------ Neue Spalten
alter table public.orders add column if not exists wall boolean not null default false;        -- an der Bewertungs-Pinnwand
alter table public.orders add column if not exists wall_heart boolean not null default false;  -- Lieferant: ❤️
alter table public.orders add column if not exists wall_fav boolean not null default false;    -- Lieferant: angeheftet
alter table public.profiles add column if not exists photo_path text;
alter table public.profiles add column if not exists staff_no integer;
alter table public.profiles add column if not exists fav_badges text[] not null default '{}';

-- Mitarbeiternummern (nur Lieferanten, je Familie ab 1)
update public.profiles p set staff_no = x.n
from (select id, row_number() over (partition by family_id order by created_at)::int n from public.profiles where role = 'lieferant') x
where x.id = p.id and p.staff_no is null;

create or replace function public.profiles_staff_no()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'lieferant' and new.staff_no is null then
    perform pg_advisory_xact_lock(hashtext('staff' || new.family_id::text));
    select coalesce(max(staff_no), 0) + 1 into new.staff_no from public.profiles where family_id = new.family_id;
  end if;
  return new;
end $$;
drop trigger if exists profiles_staff_no on public.profiles;
create trigger profiles_staff_no before insert on public.profiles for each row execute function public.profiles_staff_no();

-- ------------------------------------------------------------------ Neue Tabellen
create table if not exists public.menu_items (
  id bigint generated always as identity primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  section text not null check (section in ('heiss', 'kalt', 'snack', 'service')),
  category text not null,
  title text not null check (char_length(title) between 1 and 50),
  emoji text not null default '☕',
  description text not null default '' check (char_length(description) <= 160),
  details jsonb not null default '{}'::jsonb,
  photo_path text,
  off_day date,                          -- "heute nicht verfuegbar" (morgen automatisch wieder da)
  hidden boolean not null default false, -- dauerhaft ausgeblendet
  sort integer not null default 100,
  created_at timestamptz not null default now()
);
create index if not exists menu_items_family_idx on public.menu_items (family_id);

create table if not exists public.menu_specials (
  family_id uuid primary key references public.families(id) on delete cascade,
  day date not null,
  item_id bigint not null references public.menu_items(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  emoji text not null default '✨',
  note text not null default '' check (char_length(note) <= 160),
  created_by text
);

create table if not exists public.recipes (
  id bigint generated always as identity primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  item_id bigint not null references public.menu_items(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,  -- null = gilt fuer alle
  steps jsonb not null default '[]'::jsonb,
  photo_path text,
  updated_by text,
  updated_at timestamptz not null default now()
);
create unique index if not exists recipes_item_person_uniq
  on public.recipes (item_id, coalesce(profile_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists recipes_family_idx on public.recipes (family_id);

create table if not exists public.family_notes (
  id bigint generated always as identity primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete set null,
  author text not null,
  body text not null check (char_length(body) between 1 and 280),
  color text not null default 'gelb' check (color in ('gelb', 'rosa', 'blau', 'gruen', 'lila', 'orange')),
  pinned boolean not null default false,
  reactions jsonb not null default '{}'::jsonb,
  expires_at timestamptz,
  notified boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists family_notes_family_idx on public.family_notes (family_id);

-- Siri & Kurzbefehle: nur der Hash des Schluessels wird gespeichert
create table if not exists public.shortcut_keys (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  key_hash text not null unique,
  hint text not null,
  template jsonb not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  uses integer not null default 0
);
create table if not exists public.shortcut_log (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists shortcut_log_idx on public.shortcut_log (profile_id, at);

-- ------------------------------------------------------------------ Familien-Trennung (RLS)
do $$
declare t text;
begin
  foreach t in array array['menu_items', 'menu_specials', 'recipes', 'family_notes', 'shortcut_keys', 'shortcut_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['menu_items', 'menu_specials', 'recipes'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "familie lesen" on public.%I', t);
    execute format('create policy "familie lesen" on public.%I for select to authenticated using (family_id = (select public.my_family()))', t);
  end loop;
end $$;
grant select on public.family_notes to authenticated;
drop policy if exists "familie lesen" on public.family_notes;
create policy "familie lesen" on public.family_notes for select to authenticated
  using (family_id = (select public.my_family()) and (expires_at is null or expires_at > now()));

do $$
declare t text;
begin
  foreach t in array array['menu_items', 'menu_specials', 'recipes', 'family_notes'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ Helfer
create or replace function public._emoji(p text, p_default text)
returns text language sql immutable as $$
  select coalesce(nullif(left(regexp_replace(coalesce(p, ''), '[<>&"''`[:space:]A-Za-z0-9]', '', 'g'), 12), ''), p_default)
$$;

-- Foto muss zu dieser Familie gehoeren und vom richtigen Typ sein
create or replace function public._photo_check(p_family uuid, p_path text, p_kind text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_path is null then return; end if;
  if p_path !~ ('^' || p_kind || '/[a-f0-9-]+\.jpg$')
     or not exists (select 1 from public.photo_uploads where path = p_path and family_id = p_family) then
    raise exception 'Ungültiges Foto.';
  end if;
end $$;

create or replace function public._today() returns date language sql stable as $$ select (now() at time zone 'Europe/Berlin')::date $$;

-- Startkarte fuer jede Familie
create or replace function public._menu_seed(p_family uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.menu_items (family_id, section, category, title, emoji, description, details, sort)
  select p_family, v.* from (values
    ('heiss', 'kaffee', 'Kaffee', '☕', 'Der Klassiker. Frisch gebrüht, genau nach deinem Geschmack.', '{}'::jsonb, 10),
    ('heiss', 'kaffee', 'Espresso', '🤎', 'Klein, stark, hellwach.', '{"groesse":"Espresso","staerke":5,"milch":"Ohne"}'::jsonb, 20),
    ('heiss', 'kaffee', 'Milchkaffee', '🥛', 'Viel Milch, viel Gemütlichkeit.', '{"groesse":"Groß","milch":"Viel"}'::jsonb, 30),
    ('heiss', 'tee', 'Schwarztee', '🫖', 'Kräftig gezogen, mit oder ohne Zitrone.', '{"sorte":"Schwarz"}'::jsonb, 40),
    ('heiss', 'tee', 'Früchtetee', '🍓', 'Fruchtig und ohne Koffein.', '{"sorte":"Früchte"}'::jsonb, 50),
    ('heiss', 'tee', 'Pfefferminztee', '🌿', 'Frisch und beruhigend.', '{"sorte":"Pfefferminz"}'::jsonb, 60),
    ('kalt', 'wasser', 'Sprudelwasser', '🫧', 'Prickelnd kalt serviert.', '{"art":"Sprudel"}'::jsonb, 10),
    ('kalt', 'wasser', 'Stilles Wasser', '💧', 'Pur und ehrlich.', '{"art":"Still"}'::jsonb, 20),
    ('kalt', 'wasser', 'Zitronenwasser auf Eis', '🍋', 'Mit Eiswürfeln und einer Scheibe Zitrone.', '{"art":"Still","eis":true,"zitrone":true}'::jsonb, 30),
    ('snack', 'snack', 'Obstteller', '🍎', 'Frisch geschnitten, voller Vitamine.', '{"art":"Obst"}'::jsonb, 10),
    ('snack', 'snack', 'Süße Pause', '🍪', 'Für kleine Krisen und große Siege.', '{"art":"Süßes"}'::jsonb, 20),
    ('snack', 'snack', 'Belegtes Brot', '🥪', 'Macht satt und glücklich.', '{"art":"Brot"}'::jsonb, 30),
    ('service', 'aufraeumen', 'Aufräum-Service', '🧹', 'Ordnung auf Bestellung.', '{}'::jsonb, 10),
    ('service', 'muell', 'Müll-Service', '🗑️', 'Ab zur Tonne, inklusive neuer Tüte.', '{}'::jsonb, 20),
    ('service', 'hund', 'Gassi-Runde', '🐕', 'Eine Runde Glück für den Hund.', '{"aufgabe":"Gassi gehen"}'::jsonb, 30),
    ('service', 'einkaufen', 'Einkaufs-Service', '🛒', 'Liste schreiben, zurücklehnen.', '{}'::jsonb, 40)
  ) v;
$$;
do $$
declare f record;
begin
  for f in select id from public.families x where not exists (select 1 from public.menu_items m where m.family_id = x.id) loop
    perform public._menu_seed(f.id);
  end loop;
end $$;
create or replace function public.families_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public._menu_seed(new.id); return new; end $$;
drop trigger if exists families_after_insert on public.families;
create trigger families_after_insert after insert on public.families for each row execute function public.families_after_insert();

-- ------------------------------------------------------------------ Café-Karte (Lieferant pflegt)
create or replace function public.menu_save(p_token text, p_id bigint, p_section text, p_category text, p_title text, p_emoji text,
                                            p_description text, p_details jsonb, p_photo text, p_hidden boolean, p_off_today boolean)
returns public.menu_items language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token); m public.menu_items; v_photo text := nullif(p_photo, '');
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 50 then raise exception 'Bitte einen Namen (1–50 Zeichen).'; end if;
  if p_category not in ('kaffee', 'tee', 'wasser', 'snack', 'aufraeumen', 'muell', 'einkaufen', 'lernen', 'hund', 'sonstiges') then raise exception 'Ungültige Auftragsart.'; end if;
  if jsonb_typeof(coalesce(p_details, '{}'::jsonb)) <> 'object' or pg_column_size(p_details) > 4000 then raise exception 'Ungültige Optionen.'; end if;
  if p_id is null then
    if (select count(*) from public.menu_items where family_id = c.family_id) >= 80 then raise exception 'Die Karte ist voll (max. 80 Einträge).'; end if;
    perform public._photo_check(c.family_id, v_photo, 'menu');
    insert into public.menu_items (family_id, section, category, title, emoji, description, details, photo_path, hidden, off_day)
      values (c.family_id, p_section, p_category, btrim(p_title), public._emoji(p_emoji, '✨'), left(btrim(coalesce(p_description, '')), 160),
              coalesce(p_details, '{}'::jsonb), v_photo, coalesce(p_hidden, false), case when p_off_today then public._today() end)
      returning * into m;
  else
    select * into m from public.menu_items where id = p_id and family_id = c.family_id for update;
    if not found then raise exception 'Eintrag nicht gefunden.'; end if;
    if v_photo is distinct from m.photo_path then perform public._photo_check(c.family_id, v_photo, 'menu'); end if;
    update public.menu_items set section = p_section, category = p_category, title = btrim(p_title), emoji = public._emoji(p_emoji, '✨'),
      description = left(btrim(coalesce(p_description, '')), 160), details = coalesce(p_details, '{}'::jsonb), photo_path = v_photo,
      hidden = coalesce(p_hidden, false), off_day = case when p_off_today then public._today() end
      where id = m.id returning * into m;
  end if;
  return m;
end $$;

create or replace function public.menu_delete(p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token);
begin
  delete from public.menu_items where id = p_id and family_id = c.family_id;
  if not found then raise exception 'Eintrag nicht gefunden.'; end if;
end $$;

create or replace function public.menu_special_set(p_token text, p_item bigint, p_title text, p_emoji text, p_note text)
returns public.menu_specials language plpgsql security definer set search_path = public as $$
declare c public.profiles := public._courier(p_token); s public.menu_specials;
begin
  if p_item is null then delete from public.menu_specials where family_id = c.family_id; return null; end if;
  if not exists (select 1 from public.menu_items where id = p_item and family_id = c.family_id) then raise exception 'Eintrag nicht gefunden.'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 60 then raise exception 'Bitte einen Titel (1–60 Zeichen).'; end if;
  insert into public.menu_specials (family_id, day, item_id, title, emoji, note, created_by)
    values (c.family_id, public._today(), p_item, btrim(p_title), public._emoji(p_emoji, '✨'), left(btrim(coalesce(p_note, '')), 160), c.name)
    on conflict (family_id) do update set day = excluded.day, item_id = excluded.item_id, title = excluded.title, emoji = excluded.emoji,
      note = excluded.note, created_by = excluded.created_by
    returning * into s;
  return s;
end $$;

-- ------------------------------------------------------------------ Rezeptbuch
-- Auftraggeber: nur das eigene Rezept. Lieferant: Rezepte fuer jede Person der Familie oder fuer alle (p_profile = null).
create or replace function public.recipe_save(p_token text, p_item bigint, p_profile uuid, p_steps jsonb, p_photo text default null)
returns public.recipes language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles; r public.recipes; v_steps jsonb; v_photo text := nullif(p_photo, '');
begin
  select * into p from public.profiles where id = d.profile_id;
  if p.role = 'auftraggeber' and p_profile is distinct from p.id then raise exception 'Du kannst nur dein eigenes Rezept bearbeiten.' using errcode = '28000'; end if;
  if p_profile is not null and not exists (select 1 from public.profiles where id = p_profile and family_id = d.family_id) then raise exception 'Person nicht gefunden.'; end if;
  if not exists (select 1 from public.menu_items where id = p_item and family_id = d.family_id) then raise exception 'Eintrag nicht gefunden.'; end if;
  if jsonb_typeof(p_steps) <> 'array' then raise exception 'Ungültige Schritte.'; end if;
  select coalesce(jsonb_agg(to_jsonb(left(btrim(x), 200)) order by o), '[]'::jsonb) into v_steps
    from jsonb_array_elements_text(p_steps) with ordinality e(x, o) where btrim(x) <> '' and o <= 25;
  select * into r from public.recipes where item_id = p_item and profile_id is not distinct from p_profile for update;
  if jsonb_array_length(v_steps) = 0 and v_photo is null then
    delete from public.recipes where id = r.id;
    return null;
  end if;
  if v_photo is distinct from r.photo_path then perform public._photo_check(d.family_id, v_photo, 'recipe'); end if;
  if r.id is null then
    insert into public.recipes (family_id, item_id, profile_id, steps, photo_path, updated_by)
      values (d.family_id, p_item, p_profile, v_steps, v_photo, p.name) returning * into r;
  else
    update public.recipes set steps = v_steps, photo_path = v_photo, updated_by = p.name, updated_at = now() where id = r.id returning * into r;
  end if;
  return r;
end $$;

-- ------------------------------------------------------------------ Familien-Pinnwand
create or replace function public.note_add(p_token text, p_body text, p_color text, p_expires date default null)
returns public.family_notes language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles; n public.family_notes;
begin
  select * into p from public.profiles where id = d.profile_id;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 280 then raise exception 'Bitte 1 bis 280 Zeichen schreiben.'; end if;
  if p_expires is not null and p_expires < public._today() then raise exception 'Das Ablaufdatum liegt in der Vergangenheit.'; end if;
  delete from public.family_notes where family_id = d.family_id and expires_at < now();
  if (select count(*) from public.family_notes where profile_id = p.id and created_at > now() - interval '10 minutes') >= 15 then
    raise exception 'Das waren viele Notizen – kurz durchatmen 😉' using errcode = '54000';
  end if;
  insert into public.family_notes (family_id, profile_id, author, body, color, expires_at)
    values (d.family_id, p.id, p.name, btrim(p_body), p_color,
            case when p_expires is null then null else ((p_expires + 1)::timestamp at time zone 'Europe/Berlin') end)
    returning * into n;
  return n;
end $$;

create or replace function public.note_delete(p_token text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token);
begin
  -- nur der Ersteller (oder jeder, falls dessen Profil nicht mehr existiert)
  delete from public.family_notes where id = p_id and family_id = d.family_id and (profile_id = d.profile_id or profile_id is null);
  if not found then raise exception 'Löschen kann nur, wer die Notiz geschrieben hat.' using errcode = '28000'; end if;
end $$;

create or replace function public.note_pin(p_token text, p_id bigint, p_on boolean)
returns public.family_notes language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); n public.family_notes;
begin
  update public.family_notes set pinned = coalesce(p_on, false) where id = p_id and family_id = d.family_id returning * into n;
  if not found then raise exception 'Notiz nicht gefunden.'; end if;
  return n;
end $$;

create or replace function public.note_react(p_token text, p_id bigint, p_emoji text)
returns public.family_notes language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); v_name text; n public.family_notes; arr jsonb;
begin
  if p_emoji not in ('👍', '❤️', '😂') then raise exception 'Reaktion nicht erlaubt.'; end if;
  select name into v_name from public.profiles where id = d.profile_id;
  select * into n from public.family_notes where id = p_id and family_id = d.family_id for update;
  if not found then raise exception 'Notiz nicht gefunden.'; end if;
  arr := coalesce(n.reactions->p_emoji, '[]'::jsonb);
  if arr ? v_name then arr := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements_text(arr) x where x <> v_name);
  else arr := arr || to_jsonb(v_name); end if;
  update public.family_notes set reactions = case when jsonb_array_length(arr) = 0 then reactions - p_emoji else jsonb_set(reactions, array[p_emoji], arr) end
    where id = n.id returning * into n;
  return n;
end $$;

create or replace function public.claim_note(p_id bigint)
returns setof public.family_notes language sql security definer set search_path = public as $$
  update public.family_notes set notified = true where id = p_id and not notified returning *;
$$;
create or replace function public.note_targets(p_exclude uuid, p_family uuid)
returns setof public.push_subscriptions language sql stable security definer set search_path = public as $$
  select s.* from public.push_subscriptions s join public.devices d on d.id = s.device_id
  where d.push_enabled and s.family_id = p_family and s.profile_id is distinct from p_exclude;
$$;

-- ------------------------------------------------------------------ Bewertungs-Pinnwand (Regeln fuer die App)
create or replace function public.orders_wall_guard()
returns trigger language plpgsql as $$
declare me public.profiles;
begin
  if tg_op = 'INSERT' then
    new.wall := false; new.wall_heart := false; new.wall_fav := false;
    return new;
  end if;
  if current_user in ('anon', 'authenticated') then
    me := public.my_profile();
    if new.wall is distinct from old.wall and (me.role is distinct from 'auftraggeber' or lower(btrim(me.name)) <> lower(btrim(old.orderer))) then
      raise exception 'Nur % kann diese Bewertung anpinnen.', old.orderer using errcode = '28000';
    end if;
    if (new.wall_heart is distinct from old.wall_heart or new.wall_fav is distinct from old.wall_fav) and me.role is distinct from 'lieferant' then
      raise exception 'Nur der Lieferant kann auf der Bewertungs-Pinnwand reagieren.' using errcode = '28000';
    end if;
  end if;
  if new.rating is null or coalesce(btrim(new.rating_comment), '') = '' then new.wall := false; end if;
  if not new.wall then new.wall_heart := false; new.wall_fav := false; end if;
  return new;
end $$;
drop trigger if exists orders_wall_guard on public.orders;
create trigger orders_wall_guard before insert or update on public.orders for each row execute function public.orders_wall_guard();

-- ------------------------------------------------------------------ Ausweis
create or replace function public.profile_card_set(p_token text, p_photo text, p_badges text[])
returns public.profiles language plpgsql security definer set search_path = public as $$
declare d public.devices := public._me(p_token); p public.profiles; v_photo text := nullif(p_photo, '');
begin
  select * into p from public.profiles where id = d.profile_id for update;
  if v_photo is distinct from p.photo_path then perform public._photo_check(d.family_id, v_photo, 'avatar'); end if;
  update public.profiles set photo_path = v_photo,
    fav_badges = (select coalesce(array_agg(left(b, 20)), '{}') from (select b from unnest(coalesce(p_badges, '{}')) b where b ~ '^[a-z0-9_]+$' limit 3) x)
    where id = p.id returning * into p;
  return p;
end $$;

-- ------------------------------------------------------------------ Siri & Kurzbefehle
create or replace function public._shortcut_template(p jsonb)
returns jsonb language plpgsql immutable as $$
begin
  if jsonb_typeof(p) is distinct from 'object' or pg_column_size(p) > 6000 then raise exception 'Ungültige Bestellung.'; end if;
  if coalesce(btrim(p->>'category'), '') = '' or coalesce(btrim(p->>'title'), '') = '' then raise exception 'Bitte auswählen, was bestellt werden soll.'; end if;
  return jsonb_build_object(
    'category', left(p->>'category', 30), 'title', left(btrim(p->>'title'), 60), 'icon', public._emoji(p->>'icon', '📦'),
    'details', case when jsonb_typeof(p->'details') = 'object' then p->'details' else '{}'::jsonb end,
    'summary', left(coalesce(p->>'summary', ''), 200),
    'time_limit_sec', greatest(60, least(86400, coalesce((p->>'time_limit_sec')::int, 600))),
    'group_id', case when p->>'group_id' in ('haushalt', 'schule', 'essen', 'hund', 'einkaufen', 'sonstiges') then p->>'group_id' else 'sonstiges' end);
end $$;

-- Der komplette Schluessel wird NUR hier einmal zurueckgegeben, gespeichert wird nur der Hash
create or replace function public.shortcut_create(p_token text, p_name text, p_template jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token); v_key text := 'lucky_' || public._new_token(); k public.shortcut_keys;
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'Bitte einen Namen (1–40 Zeichen).'; end if;
  if (select count(*) from public.shortcut_keys where profile_id = p.id) >= 10 then raise exception 'Maximal 10 Kurzbefehle – bitte erst einen löschen.'; end if;
  insert into public.shortcut_keys (family_id, profile_id, name, key_hash, hint, template)
    values (p.family_id, p.id, btrim(p_name), public._hash(v_key), '…' || right(v_key, 4), public._shortcut_template(p_template)) returning * into k;
  return json_build_object('id', k.id, 'key', v_key, 'name', k.name);
end $$;

create or replace function public.shortcut_list(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  return (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'hint', hint, 'template', template, 'created_at', created_at,
            'last_used_at', last_used_at, 'uses', uses) order by created_at), '[]'::json) from public.shortcut_keys where profile_id = p.id);
end $$;

create or replace function public.shortcut_update(p_token text, p_id uuid, p_name text, p_template jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'Bitte einen Namen (1–40 Zeichen).'; end if;
  update public.shortcut_keys set name = btrim(p_name), template = public._shortcut_template(p_template) where id = p_id and profile_id = p.id;
  if not found then raise exception 'Kurzbefehl nicht gefunden.'; end if;
end $$;

create or replace function public.shortcut_revoke(p_token text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles := public._parent(p_token);
begin
  delete from public.shortcut_keys where id = p_id and profile_id = p.id;
  if not found then raise exception 'Kurzbefehl nicht gefunden.'; end if;
end $$;

-- Wird nur von der Edge Function "shortcut-order" aufgerufen. Bestellt IMMER als das Profil des Schluessels.
create or replace function public.shortcut_order(p_key text)
returns json language plpgsql security definer set search_path = public as $$
declare k public.shortcut_keys; p public.profiles; o public.orders; t jsonb;
begin
  select * into k from public.shortcut_keys where key_hash = public._hash(p_key);
  if not found then return json_build_object('status', 401, 'text', 'Der Schlüssel ist ungültig oder wurde gelöscht. Bitte in der App einen neuen erstellen.'); end if;
  select * into p from public.profiles where id = k.profile_id;
  if p.role <> 'auftraggeber' then return json_build_object('status', 403, 'text', 'Nur Auftraggeber können bestellen.'); end if;
  -- Schutz: hoechstens 3 Bestellungen pro Minute und Person, egal mit welchem Schluessel
  perform pg_advisory_xact_lock(hashtext('siri' || p.id::text));
  delete from public.shortcut_log where profile_id = p.id and at < now() - interval '1 hour';
  if (select count(*) from public.shortcut_log where profile_id = p.id and at > now() - interval '1 minute') >= 3 then
    return json_build_object('status', 429, 'text', 'Langsam! Höchstens drei Bestellungen pro Minute. Versuch es gleich nochmal.');
  end if;
  insert into public.shortcut_log (profile_id) values (p.id);
  t := k.template;
  insert into public.orders (family_id, category, title, icon, orderer, details, summary, note, time_limit_sec, priority, timer_kind, group_id, checklist, attachments)
    values (k.family_id, t->>'category', t->>'title', t->>'icon', p.name, t->'details', t->>'summary', '🗣️ per Kurzbefehl bestellt',
            (t->>'time_limit_sec')::int, 'normal', 'minuten', t->>'group_id', '[]'::jsonb, '[]'::jsonb)
    returning * into o;
  update public.shortcut_keys set last_used_at = now(), uses = uses + 1 where id = k.id;
  perform public._push(jsonb_build_object('type', 'new', 'orderId', o.id));
  return json_build_object('status', 200, 'orderId', o.id, 'number', o.number,
    'text', 'Alles klar, ' || p.name || '! ' || o.title || ' ist bestellt. Der Lieferant weiß Bescheid.');
end $$;

-- ------------------------------------------------------------------ Rechte
do $$
declare f text;
begin
  -- nur Server
  foreach f in array array['_menu_seed(uuid)', 'families_after_insert()', 'profiles_staff_no()', '_photo_check(uuid,text,text)',
      '_shortcut_template(jsonb)', 'shortcut_order(text)', 'claim_note(bigint)', 'note_targets(uuid,uuid)', '_emoji(text,text)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- App
  foreach f in array array['menu_save(text,bigint,text,text,text,text,text,jsonb,text,boolean,boolean)', 'menu_delete(text,bigint)',
      'menu_special_set(text,bigint,text,text,text)', 'recipe_save(text,bigint,uuid,jsonb,text)', 'note_add(text,text,text,date)',
      'note_delete(text,bigint)', 'note_pin(text,bigint,boolean)', 'note_react(text,bigint,text)', 'profile_card_set(text,text,text[])',
      'shortcut_create(text,text,jsonb)', 'shortcut_list(text)', 'shortcut_update(text,uuid,text,jsonb)', 'shortcut_revoke(text,uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

commit;
