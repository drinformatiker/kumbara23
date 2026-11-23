-- Benutzerrechte: Der Admin legt pro Vorstandsmitglied fest, was es sehen darf.
-- Standard = an (so wie bisher). Admins sehen immer alles.
--   darf_alle_boxen  aus → nur Boxen, für die die Person zuständig ist (mit Leerungen und Notizen)
--   darf_akquise     aus → keine Akquise (nicht sehen, nicht vorschlagen, keine Kontakte in der Mail)
--   darf_bericht     aus → kein Bericht (Menü und Seite)

alter table public.profiles
  add column darf_alle_boxen boolean not null default true,
  add column darf_akquise boolean not null default true,
  add column darf_bericht boolean not null default true;

-- Hilfsfunktionen (security definer, nicht über die API aufrufbar)
create function private.sieht_alle_boxen()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and active and (role = 'admin' or darf_alle_boxen)
  );
$$;

create function private.darf_akquise()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and active and (role = 'admin' or darf_akquise)
  );
$$;

revoke all on function private.sieht_alle_boxen() from public, anon;
revoke all on function private.darf_akquise() from public, anon;
grant execute on function private.sieht_alle_boxen() to authenticated;
grant execute on function private.darf_akquise() to authenticated;

-- Eigene Rechte darf nur der Admin ändern
create or replace function private.profiles_guard()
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
    if new.darf_alle_boxen is distinct from old.darf_alle_boxen
       or new.darf_akquise is distinct from old.darf_akquise
       or new.darf_bericht is distinct from old.darf_bericht then
      raise exception 'Nur der Admin darf Rechte ändern'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Boxen, Leerungen, Notizen: alle oder nur eigene
drop policy "boxes_select" on public.boxes;
create policy "boxes_select" on public.boxes
  for select to authenticated
  using (
    (select private.sieht_alle_boxen())
    or ((select private.is_active_user()) and assigned_to = (select auth.uid()))
  );

drop policy "emptyings_select" on public.emptyings;
create policy "emptyings_select" on public.emptyings
  for select to authenticated
  using ((select private.sieht_alle_boxen()) or private.is_box_assignee(box_id));

drop policy "box_notes_select" on public.box_notes;
create policy "box_notes_select" on public.box_notes
  for select to authenticated
  using ((select private.sieht_alle_boxen()) or private.is_box_assignee(box_id));

-- Akquise nur mit Recht
drop policy "prospects_select" on public.prospects;
create policy "prospects_select" on public.prospects
  for select to authenticated
  using ((select private.darf_akquise()));

drop policy "prospects_insert" on public.prospects;
create policy "prospects_insert" on public.prospects
  for insert to authenticated
  with check (
    (select private.is_admin())
    or ((select private.darf_akquise()) and assigned_to = (select auth.uid()))
  );

drop policy "prospects_update" on public.prospects;
create policy "prospects_update" on public.prospects
  for update to authenticated
  using ((select private.is_admin()) or ((select private.darf_akquise()) and assigned_to = (select auth.uid())))
  with check ((select private.is_admin()) or assigned_to = (select auth.uid()));
