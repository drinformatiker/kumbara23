-- Akquise: mögliche neue Standorte (Läden, Personen), bis daraus eine Box wird.

create table public.prospects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  location_type text not null default 'laden' check (location_type in ('privat', 'laden', 'sonstiges')),
  contact_person text check (length(contact_person) <= 120),
  phone text check (length(phone) <= 40),
  street text check (length(street) <= 120),
  house_number text check (length(house_number) <= 20),
  zip text check (length(zip) <= 10),
  city text check (length(city) <= 80),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  status text not null default 'angefragt' check (status in ('angefragt', 'zugesagt', 'abgelehnt', 'spaeter')),
  assigned_to uuid references public.profiles (id) on delete set null,
  next_contact date,
  notes text check (length(notes) <= 2000),
  box_id uuid references public.boxes (id) on delete set null,      -- daraus entstandene Box
  anonymized_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index prospects_assigned_to_idx on public.prospects (assigned_to);
create index prospects_box_id_idx on public.prospects (box_id);
create index prospects_created_by_idx on public.prospects (created_by);
create index prospects_next_contact_idx on public.prospects (next_contact) where status in ('angefragt', 'spaeter');

-- Vorstand darf Standorte vorschlagen (wird selbst zuständig) und eigene bearbeiten,
-- aber Zuständigkeit, Box-Verknüpfung und Urheber nicht ändern.
create function private.prospects_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if tg_op = 'INSERT' then
      new.created_by := (select auth.uid());
      new.anonymized_at := null;
      if not private.is_admin() then
        new.box_id := null;
      end if;
    else
      if new.anonymized_at is distinct from old.anonymized_at then
        raise exception 'Das Anonymisierungsdatum setzt nur das System' using errcode = '42501';
      end if;
      if new.created_by is distinct from old.created_by then
        raise exception 'Der Urheber lässt sich nicht ändern' using errcode = '42501';
      end if;
      if not private.is_admin()
         and (new.assigned_to is distinct from old.assigned_to or new.box_id is distinct from old.box_id) then
        raise exception 'Nur der Admin darf Zuständigkeit oder Box-Verknüpfung ändern' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger prospects_guard before insert or update on public.prospects
  for each row execute function private.prospects_guard();
create trigger prospects_updated_at before update on public.prospects
  for each row execute function private.set_updated_at();
create trigger audit_prospects after insert or update or delete on public.prospects
  for each row execute function private.audit_trigger();

revoke all on function private.prospects_guard() from public, anon, authenticated;

alter table public.prospects enable row level security;
revoke all on public.prospects from anon;
revoke truncate on public.prospects from authenticated;

create policy "prospects_select" on public.prospects
  for select to authenticated
  using ((select private.is_active_user()));
create policy "prospects_insert" on public.prospects
  for insert to authenticated
  with check (
    (select private.is_admin())
    or ((select private.is_active_user()) and assigned_to = (select auth.uid()))
  );
create policy "prospects_update" on public.prospects
  for update to authenticated
  using ((select private.is_admin()) or (assigned_to = (select auth.uid()) and (select private.is_active_user())))
  with check ((select private.is_admin()) or assigned_to = (select auth.uid()));
create policy "prospects_delete" on public.prospects
  for delete to authenticated
  using ((select private.is_admin()));

-- Datenschutz: abgelehnte Anfragen nach 12 Monaten ohne Personendaten (Zählung für den Bericht bleibt)
create function private.akquise_anonymisieren(stichtag date default null)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  grenze timestamptz := (coalesce(stichtag, (now() at time zone 'Europe/Berlin')::date) - interval '12 months')::timestamptz;
  p record;
  felder text[];
  anzahl integer := 0;
begin
  for p in
    select id, location_type from public.prospects
    where status = 'abgelehnt' and anonymized_at is null and updated_at <= grenze
    for update
  loop
    felder := case when p.location_type = 'laden'
      then array['contact_person', 'phone', 'notes']
      else array['contact_person', 'phone', 'notes', 'name', 'street', 'house_number', 'lat', 'lng'] end;
    update public.prospects set
      contact_person = null, phone = null, notes = null,
      name = case when p.location_type = 'laden' then name else 'Anonymisiert' end,
      street = case when p.location_type = 'laden' then street else null end,
      house_number = case when p.location_type = 'laden' then house_number else null end,
      lat = case when p.location_type = 'laden' or lat is null then lat else round(lat::numeric, 2)::double precision end,
      lng = case when p.location_type = 'laden' or lng is null then lng else round(lng::numeric, 2)::double precision end,
      anonymized_at = now()
    where id = p.id;
    update public.audit_log set
      old_data = case when old_data is null then null else old_data - felder end,
      new_data = case when new_data is null then null else new_data - felder end
    where table_name = 'prospects' and record_id = p.id;
    anzahl := anzahl + 1;
  end loop;
  return anzahl;
end;
$$;

revoke all on function private.akquise_anonymisieren(date) from public, anon, authenticated;

-- Täglicher Datenschutz-Lauf: Boxen und Akquise
select cron.unschedule('qutiyaxeri-anonymisieren');
select cron.schedule('qutiyaxeri-anonymisieren', '15 3 * * *',
  $$select private.boxen_anonymisieren(); select private.akquise_anonymisieren();$$);
