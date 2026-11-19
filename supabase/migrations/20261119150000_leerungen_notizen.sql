-- Phase 5: Leerungen und Notizen
-- Ergänzt Prüfungen und das Rückgängigmachen eigener Einträge.

-- Längenbegrenzung für Freitext
alter table public.emptyings
  add constraint emptyings_note_laenge check (note is null or length(note) <= 500);
alter table public.box_notes
  add constraint box_notes_text_laenge check (length(text) <= 2000);

-- Pro Box höchstens eine Leerung pro Tag (verhindert Doppel-Tippen)
create unique index emptyings_box_tag_uidx on public.emptyings (box_id, emptied_at);

-- Leerungsdatum prüfen: nicht in der Zukunft, nicht vor dem Aufstellen,
-- Vorstand nur bei aktiven Boxen. emptied_by setzt bei Nicht-Admins immer die Datenbank.
create function private.emptyings_check()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_placed date;
  v_status text;
begin
  select placed_at, status into v_placed, v_status
  from public.boxes where id = new.box_id;

  if new.emptied_at > (now() at time zone 'Europe/Berlin')::date then
    raise exception 'Das Leerungsdatum darf nicht in der Zukunft liegen'
      using errcode = '23514';
  end if;
  if new.emptied_at < v_placed then
    raise exception 'Das Leerungsdatum liegt vor dem Aufstelldatum der Box'
      using errcode = '23514';
  end if;

  if (select auth.uid()) is not null and not private.is_admin() then
    if v_status is distinct from 'aktiv' then
      raise exception 'Diese Box ist eingezogen und kann nicht mehr geleert werden'
        using errcode = '42501';
    end if;
    if tg_op = 'INSERT' then
      new.emptied_by := (select auth.uid());
      new.created_at := now();
    end if;
  end if;
  return new;
end;
$$;

create trigger emptyings_check before insert or update on public.emptyings
  for each row execute function private.emptyings_check();

-- Eigene Leerung innerhalb von 24 Stunden zurücknehmen (Vertipper)
drop policy "emptyings_delete" on public.emptyings;
create policy "emptyings_delete" on public.emptyings
  for delete to authenticated
  using (
    (select private.is_admin())
    or (
      emptied_by = (select auth.uid())
      and private.is_box_assignee(box_id)
      and created_at > now() - interval '24 hours'
    )
  );

-- Eigene Notiz innerhalb von 24 Stunden löschen
drop policy "box_notes_delete" on public.box_notes;
create policy "box_notes_delete" on public.box_notes
  for delete to authenticated
  using (
    (select private.is_admin())
    or (
      author_id = (select auth.uid())
      and private.is_box_assignee(box_id)
      and created_at > now() - interval '24 hours'
    )
  );

-- Notizen: author_id und created_at beim Anlegen von Nicht-Admins immer von der Datenbank
create function private.box_notes_insert_defaults()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() then
    new.author_id := (select auth.uid());
    new.created_at := now();
    new.resolved := false;
    new.resolved_at := null;
    new.resolved_by := null;
  end if;
  return new;
end;
$$;

create trigger box_notes_insert_defaults before insert on public.box_notes
  for each row execute function private.box_notes_insert_defaults();

revoke all on function private.emptyings_check() from public, anon, authenticated;
revoke all on function private.box_notes_insert_defaults() from public, anon, authenticated;
