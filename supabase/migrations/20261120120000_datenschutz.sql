-- Datenschutz: Einwilligung der Gastgeber und automatische Anonymisierung
-- 12 Monate nach dem Einziehen einer Box.

alter table public.boxes
  add column consent_given boolean not null default false,
  add column consent_date date,
  add column consent_note text,
  add column anonymized_at timestamptz;

-- Datum der Einwilligung nicht in der Zukunft
alter table public.boxes
  add constraint boxes_consent_date_check
  check (consent_date is null or consent_date <= (now() at time zone 'Europe/Berlin')::date + 1);

-- anonymized_at setzt nur die Anonymisierung (läuft ohne angemeldeten Nutzer)
create or replace function private.boxes_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if new.anonymized_at is distinct from old.anonymized_at then
      raise exception 'Das Anonymisierungsdatum setzt nur das System'
        using errcode = '42501';
    end if;
    if not private.is_admin() then
      if new.id is distinct from old.id
         or new.code is distinct from old.code
         or new.assigned_to is distinct from old.assigned_to
         or new.status is distinct from old.status then
        raise exception 'Nur der Admin darf Code, Zuständigkeit oder Status ändern'
          using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Personenbezogene Felder einer Box (auch in alten Protokolleinträgen zu entfernen)
create function private.boxes_personenfelder(location_type text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select case
    when location_type = 'laden'
      then array['host_name', 'host_phone', 'notes', 'consent_note']
    else array['host_name', 'host_phone', 'notes', 'consent_note', 'title', 'street', 'house_number', 'lat', 'lng']
  end;
$$;

-- Anonymisiert alle Boxen, die seit mehr als 12 Monaten eingezogen sind.
-- Läden: Name und Adresse des Ladens bleiben, Ansprechpartner/Telefon/Notiz weg.
-- Privat/Sonstiges: zusätzlich Name der Box, Straße, Hausnummer; Position auf ca. 1 km gerundet.
-- Leerungen bleiben (ohne Gastgeberdaten), im Protokoll werden die Felder ebenfalls entfernt.
create function private.boxen_anonymisieren(stichtag date default null)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  grenze date := coalesce(stichtag, (now() at time zone 'Europe/Berlin')::date) - interval '12 months';
  b record;
  felder text[];
  anzahl integer := 0;
begin
  for b in
    select id, code, location_type from public.boxes
    where status = 'eingezogen' and anonymized_at is null and retired_at <= grenze
    for update
  loop
    felder := private.boxes_personenfelder(b.location_type);

    update public.boxes set
      host_name = null,
      host_phone = null,
      notes = null,
      consent_note = null,
      title = case when b.location_type = 'laden' then title else 'Anonymisiert (' || b.code || ')' end,
      street = case when b.location_type = 'laden' then street else '' end,
      house_number = case when b.location_type = 'laden' then house_number else null end,
      lat = case when b.location_type = 'laden' or lat is null then lat else round(lat::numeric, 2)::double precision end,
      lng = case when b.location_type = 'laden' or lng is null then lng else round(lng::numeric, 2)::double precision end,
      anonymized_at = now()
    where id = b.id;

    -- Alte Werte auch aus dem Änderungsprotokoll entfernen (einschließlich des gerade entstandenen Eintrags)
    update public.audit_log set
      old_data = case when old_data is null then null else old_data - felder end,
      new_data = case when new_data is null then null else new_data - felder end
    where table_name = 'boxes' and record_id = b.id;

    anzahl := anzahl + 1;
  end loop;
  return anzahl;
end;
$$;

revoke all on function private.boxes_personenfelder(text) from public, anon, authenticated;
revoke all on function private.boxen_anonymisieren(date) from public, anon, authenticated;

-- Täglich um 3:15 Uhr (UTC) ausführen
create extension if not exists pg_cron;
select cron.schedule('qutiyaxeri-anonymisieren', '15 3 * * *', $$select private.boxen_anonymisieren()$$);

-- View neu anlegen, damit sie die neuen Spalten enthält
drop view public.boxes_overview;
create view public.boxes_overview
with (security_invoker = true)
as
with last_emptying as (
  select box_id, max(emptied_at) as last_emptied_at
  from public.emptyings
  group by box_id
),
open_problems as (
  select box_id, count(*)::int as open_problems
  from public.box_notes
  where is_problem and not resolved
  group by box_id
),
base as (
  select
    b.*,
    le.last_emptied_at,
    coalesce(op.open_problems, 0) as open_problems,
    p.full_name as assigned_name,
    (coalesce(le.last_emptied_at, b.placed_at) + make_interval(months => b.interval_months))::date as next_due_at,
    (now() at time zone 'Europe/Berlin')::date as today
  from public.boxes b
  left join last_emptying le on le.box_id = b.id
  left join open_problems op on op.box_id = b.id
  left join public.profiles p on p.id = b.assigned_to
)
select
  base.*,
  case
    when status <> 'aktiv' then 'eingezogen'
    when next_due_at < today then 'ueberfaellig'
    when next_due_at <= date_trunc('week', today)::date + 6 then 'diese_woche'
    else 'spaeter'
  end as due_status
from base;

revoke all on public.boxes_overview from anon;
revoke insert, update, delete, truncate on public.boxes_overview from authenticated;
grant select on public.boxes_overview to authenticated;
