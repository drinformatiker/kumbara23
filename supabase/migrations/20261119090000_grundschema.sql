-- Spendenboxen: Grundschema, Rechte (RLS), Änderungsprotokoll
-- Hilfsfunktionen liegen im Schema "private", das nicht über die API erreichbar ist.

create schema if not exists private;
grant usage on schema private to authenticated;

-- =====================================================================
-- Tabellen
-- =====================================================================

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text,
  phone text,
  role text not null default 'vorstand' check (role in ('admin', 'vorstand')),
  notify_email boolean not null default true,
  whatsapp_phone text,
  active boolean not null default true,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.boxes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  location_type text not null default 'privat'
    check (location_type in ('privat', 'laden', 'sonstiges')),
  host_name text not null,
  host_phone text,
  street text not null,
  zip text not null,
  city text not null,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  placed_at date not null default current_date,
  interval_months integer not null default 3 check (interval_months between 1 and 24),
  assigned_to uuid references public.profiles (id) on delete set null,
  status text not null default 'aktiv' check (status in ('aktiv', 'eingezogen')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.emptyings (
  id uuid primary key default gen_random_uuid(),
  box_id uuid not null references public.boxes (id) on delete cascade,
  emptied_at date not null default current_date,
  emptied_by uuid default auth.uid() references public.profiles (id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create table public.box_notes (
  id uuid primary key default gen_random_uuid(),
  box_id uuid not null references public.boxes (id) on delete cascade,
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  text text not null check (length(trim(text)) > 0),
  is_problem boolean not null default false,
  resolved boolean not null default false,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Änderungsprotokoll: wird nur von Triggern beschrieben.
-- changed_by bewusst ohne Fremdschlüssel, damit Einträge nie nachträglich verändert werden.
create table public.audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id uuid,
  action text not null check (action in ('insert', 'update', 'delete')),
  changed_by uuid,
  changed_at timestamptz not null default now(),
  old_data jsonb,
  new_data jsonb
);

create index boxes_assigned_to_idx on public.boxes (assigned_to);
create index boxes_status_idx on public.boxes (status);
create index emptyings_box_id_idx on public.emptyings (box_id, emptied_at desc);
create index emptyings_emptied_by_idx on public.emptyings (emptied_by);
create index box_notes_box_id_idx on public.box_notes (box_id);
create index box_notes_author_id_idx on public.box_notes (author_id);
create index box_notes_resolved_by_idx on public.box_notes (resolved_by);
create index box_notes_open_problems_idx on public.box_notes (box_id) where is_problem and not resolved;
create index audit_log_record_idx on public.audit_log (table_name, record_id);
create index audit_log_changed_at_idx on public.audit_log (changed_at desc);
create index audit_log_changed_by_idx on public.audit_log (changed_by);

-- =====================================================================
-- Hilfsfunktionen für Rechte
-- =====================================================================

create function private.is_active_user()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and active
  );
$$;

create function private.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin' and active
  );
$$;

create function private.is_box_assignee(p_box_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.boxes b
    join public.profiles p on p.id = b.assigned_to
    where b.id = p_box_id
      and b.assigned_to = (select auth.uid())
      and p.active
  );
$$;

-- =====================================================================
-- Trigger-Funktionen
-- =====================================================================

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Neuer Auth-Benutzer → Profil anlegen. Die Rolle kommt aus app_metadata
-- (nur serverseitig setzbar), nie aus user_metadata.
create function private.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, phone, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    new.raw_user_meta_data ->> 'phone',
    case when new.raw_app_meta_data ->> 'role' = 'admin' then 'admin' else 'vorstand' end
  );
  return new;
end;
$$;

-- Nicht-Admins dürfen am eigenen Profil Rolle, Status und E-Mail nicht ändern.
-- auth.uid() ist null bei Server (service_role) und SQL-Editor → dort erlaubt.
create function private.profiles_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() then
    if new.id is distinct from old.id
       or new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.email is distinct from old.email then
      raise exception 'Keine Berechtigung, Rolle, Status oder E-Mail zu ändern'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Vorstand darf eigene Boxen bearbeiten, aber nicht Code, Zuständigkeit oder Status.
create function private.boxes_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() then
    if new.id is distinct from old.id
       or new.code is distinct from old.code
       or new.assigned_to is distinct from old.assigned_to
       or new.status is distinct from old.status then
      raise exception 'Nur der Admin darf Code, Zuständigkeit oder Status ändern'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Notizen: Nicht-Admins dürfen nur „erledigt“ umschalten. Wer/wann wird automatisch gesetzt.
create function private.box_notes_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() then
    if new.id is distinct from old.id
       or new.box_id is distinct from old.box_id
       or new.author_id is distinct from old.author_id
       or new.text is distinct from old.text
       or new.is_problem is distinct from old.is_problem
       or new.created_at is distinct from old.created_at then
      raise exception 'Nur der Admin darf Notizen inhaltlich ändern'
        using errcode = '42501';
    end if;
  end if;
  if new.resolved and not old.resolved then
    new.resolved_at := now();
    new.resolved_by := (select auth.uid());
  elsif not new.resolved then
    new.resolved_at := null;
    new.resolved_by := null;
  end if;
  return new;
end;
$$;

-- Änderungsprotokoll
create function private.audit_trigger()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then
    return new;
  end if;

  insert into public.audit_log (table_name, record_id, action, changed_by, old_data, new_data)
  values (
    tg_table_name,
    case when tg_op = 'DELETE' then old.id else new.id end,
    lower(tg_op),
    (select auth.uid()),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );

  return coalesce(new, old);
end;
$$;

revoke all on all functions in schema private from public, anon;
grant execute on function private.is_active_user() to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_box_assignee(uuid) to authenticated;

-- =====================================================================
-- Trigger
-- =====================================================================

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger boxes_updated_at before update on public.boxes
  for each row execute function private.set_updated_at();

create trigger profiles_guard before update on public.profiles
  for each row execute function private.profiles_guard();
create trigger boxes_guard before update on public.boxes
  for each row execute function private.boxes_guard();
create trigger box_notes_guard before update on public.box_notes
  for each row execute function private.box_notes_guard();

create trigger audit_profiles after insert or update or delete on public.profiles
  for each row execute function private.audit_trigger();
create trigger audit_boxes after insert or update or delete on public.boxes
  for each row execute function private.audit_trigger();
create trigger audit_emptyings after insert or update or delete on public.emptyings
  for each row execute function private.audit_trigger();
create trigger audit_box_notes after insert or update or delete on public.box_notes
  for each row execute function private.audit_trigger();

-- =====================================================================
-- Row Level Security
-- =====================================================================

alter table public.profiles enable row level security;
alter table public.boxes enable row level security;
alter table public.emptyings enable row level security;
alter table public.box_notes enable row level security;
alter table public.audit_log enable row level security;

-- profiles: Neuanlage nur über Trigger / Server (service_role), daher keine Insert-Policy.
create policy "profiles_select" on public.profiles
  for select to authenticated
  using ((select private.is_active_user()));
create policy "profiles_update" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));
create policy "profiles_delete" on public.profiles
  for delete to authenticated
  using ((select private.is_admin()));

-- boxes
create policy "boxes_select" on public.boxes
  for select to authenticated
  using ((select private.is_active_user()));
create policy "boxes_insert" on public.boxes
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "boxes_update" on public.boxes
  for update to authenticated
  using ((select private.is_admin()) or (assigned_to = (select auth.uid()) and (select private.is_active_user())))
  with check ((select private.is_admin()) or assigned_to = (select auth.uid()));
create policy "boxes_delete" on public.boxes
  for delete to authenticated
  using ((select private.is_admin()));

-- emptyings
create policy "emptyings_select" on public.emptyings
  for select to authenticated
  using ((select private.is_active_user()));
create policy "emptyings_insert" on public.emptyings
  for insert to authenticated
  with check (
    (select private.is_admin())
    or (private.is_box_assignee(box_id) and emptied_by = (select auth.uid()))
  );
create policy "emptyings_update" on public.emptyings
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "emptyings_delete" on public.emptyings
  for delete to authenticated
  using ((select private.is_admin()));

-- box_notes
create policy "box_notes_select" on public.box_notes
  for select to authenticated
  using ((select private.is_active_user()));
create policy "box_notes_insert" on public.box_notes
  for insert to authenticated
  with check (
    (select private.is_admin())
    or (private.is_box_assignee(box_id) and author_id = (select auth.uid()))
  );
create policy "box_notes_update" on public.box_notes
  for update to authenticated
  using ((select private.is_admin()) or private.is_box_assignee(box_id))
  with check ((select private.is_admin()) or private.is_box_assignee(box_id));
create policy "box_notes_delete" on public.box_notes
  for delete to authenticated
  using ((select private.is_admin()));

-- audit_log: nur Admin liest, niemand schreibt über die API
create policy "audit_log_select" on public.audit_log
  for select to authenticated
  using ((select private.is_admin()));

-- =====================================================================
-- Übersicht mit Fälligkeit (Rechte des aufrufenden Nutzers gelten)
-- =====================================================================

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

-- =====================================================================
-- Rechte auf Tabellenebene
-- =====================================================================

-- Nicht angemeldet: kein Zugriff auf irgendetwas
revoke all on all tables in schema public from anon;
-- TRUNCATE umgeht RLS → niemandem über die API erlauben
revoke truncate on all tables in schema public from authenticated;
-- Protokoll: nur lesen
revoke insert, update, delete on public.audit_log from authenticated;
-- Übersicht ist nur lesbar
revoke insert, update, delete on public.boxes_overview from authenticated;
