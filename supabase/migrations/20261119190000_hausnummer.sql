-- Hausnummer als eigenes Feld
alter table public.boxes
  add column house_number text check (house_number is null or length(house_number) <= 20);

-- Bestehende Einträge aufteilen: „Hohe Straße 12a“ → „Hohe Straße“ + „12a“
update public.boxes
set
  house_number = substring(street from '^.*\S\s+(\d+\s?[a-zA-Z]?(?:\s?[-/]\s?\d+\s?[a-zA-Z]?)?)$'),
  street = substring(street from '^(.*\S)\s+\d+\s?[a-zA-Z]?(?:\s?[-/]\s?\d+\s?[a-zA-Z]?)?$')
where house_number is null
  and street ~ '^.*\S\s+\d+\s?[a-zA-Z]?(\s?[-/]\s?\d+\s?[a-zA-Z]?)?$';

-- View neu anlegen, damit sie die neue Spalte enthält (b.* wird beim Anlegen festgelegt)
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
