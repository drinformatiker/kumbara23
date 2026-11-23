-- Dankeschön an Gastgeber: wann zuletzt gedankt, jährliche Erinnerung an den Admin, Logo für den Dankesbrief.

-- ---------- Boxen: letzter Dank ----------
alter table public.boxes add column last_thanked_at date;

-- Nicht in der Zukunft (1 Tag Spielraum wegen Zeitzonen, wie bei der Einwilligung)
alter table public.boxes
  add constraint boxes_last_thanked_check
  check (last_thanked_at is null or last_thanked_at <= (now() at time zone 'Europe/Berlin')::date + 1);

-- Ändern dürfen Admin und Zuständiger (bestehende Policy boxes_update), Protokoll über audit_boxes.

-- ---------- Vereinsdaten: Datum der Erinnerung + Logo ----------
alter table public.verein
  add column dank_datum date,   -- nur Tag und Monat zählen, jedes Jahr
  add column logo text;         -- PNG/JPEG als data-URL, klein gehalten

alter table public.verein
  add constraint verein_logo_check
  check (logo is null or (logo ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$' and length(logo) <= 300000));

-- ---------- Sperre: höchstens eine Dank-Erinnerung pro Jahr ----------
create table public.dank_laeufe (
  jahr int primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result jsonb
);

alter table public.dank_laeufe enable row level security;

create policy "dank_laeufe_select" on public.dank_laeufe
  for select to authenticated
  using ((select private.is_admin()));

revoke all on public.dank_laeufe from anon;
revoke insert, update, delete, truncate on public.dank_laeufe from authenticated;

-- ---------- View neu anlegen: neue Spalte + dank_faellig ----------
-- Dank fällig: aktive Box, noch nie bedankt oder letzter Dank vor mehr als 10 Monaten
-- (10 statt 12, damit ein Dank kurz nach dem Stichtag im Vorjahr im nächsten Jahr wieder zählt).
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
  end as due_status,
  (status = 'aktiv' and (last_thanked_at is null or last_thanked_at <= (today - interval '10 months')::date)) as dank_faellig
from base;

revoke all on public.boxes_overview from anon;
revoke insert, update, delete, truncate on public.boxes_overview from authenticated;
grant select on public.boxes_overview to authenticated;
