-- Einwilligung per Finger-Unterschrift am Handy.
-- Eigene Tabelle, weil die Unterschrift nur Admin und Zuständige sehen sollen (Boxen sieht jeder Vorstand).

create table public.consent_signatures (
  box_id uuid primary key references public.boxes (id) on delete cascade,
  signer_name text not null check (length(btrim(signer_name)) between 1 and 120),
  signature text not null check (signature like 'data:image/png;base64,%' and length(signature) <= 300000),
  text_html text check (length(text_html) <= 30000),          -- Text, der beim Unterschreiben angezeigt wurde
  text_language text not null default 'de' check (text_language in ('de', 'tr')),
  place text check (length(place) <= 120),
  signed_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);

create index consent_signatures_created_by_idx on public.consent_signatures (created_by);

-- Wer und wann setzt immer die Datenbank
create function private.consent_signatures_setzen()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    new.created_by := (select auth.uid());
  end if;
  new.signed_at := now();
  return new;
end;
$$;

create trigger consent_signatures_setzen before insert or update on public.consent_signatures
  for each row execute function private.consent_signatures_setzen();

-- Protokoll ohne Bild und Text (sonst stünde die Unterschrift dauerhaft im Protokoll)
create function private.audit_consent_signatures()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (table_name, record_id, action, changed_by, old_data, new_data)
  values (
    tg_table_name,
    case when tg_op = 'DELETE' then old.box_id else new.box_id end,
    lower(tg_op),
    (select auth.uid()),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'signature' - 'text_html' end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - 'signature' - 'text_html' end
  );
  return coalesce(new, old);
end;
$$;

create trigger audit_consent_signatures after insert or update or delete on public.consent_signatures
  for each row execute function private.audit_consent_signatures();

revoke all on function private.consent_signatures_setzen() from public, anon, authenticated;
revoke all on function private.audit_consent_signatures() from public, anon, authenticated;

alter table public.consent_signatures enable row level security;
revoke all on public.consent_signatures from anon;
revoke truncate on public.consent_signatures from authenticated;

create policy "consent_signatures_select" on public.consent_signatures
  for select to authenticated
  using ((select private.is_admin()) or (private.is_box_assignee(box_id) and (select private.is_active_user())));
create policy "consent_signatures_insert" on public.consent_signatures
  for insert to authenticated
  with check (
    (select private.is_admin())
    or (private.is_box_assignee(box_id) and exists (select 1 from public.boxes b where b.id = box_id and b.status = 'aktiv'))
  );
create policy "consent_signatures_update" on public.consent_signatures
  for update to authenticated
  using ((select private.is_admin()) or private.is_box_assignee(box_id))
  with check ((select private.is_admin()) or private.is_box_assignee(box_id));
create policy "consent_signatures_delete" on public.consent_signatures
  for delete to authenticated
  using ((select private.is_admin()) or private.is_box_assignee(box_id));

-- Anonymisierung: Unterschrift löschen und Namen auch aus dem Protokoll entfernen
create or replace function private.boxen_anonymisieren(stichtag date default null)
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

    delete from public.consent_signatures where box_id = b.id;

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

    update public.audit_log set
      old_data = case when old_data is null then null else old_data - felder end,
      new_data = case when new_data is null then null else new_data - felder end
    where table_name = 'boxes' and record_id = b.id;

    update public.audit_log set
      old_data = case when old_data is null then null else old_data - 'signer_name' - 'place' end,
      new_data = case when new_data is null then null else new_data - 'signer_name' - 'place' end
    where table_name = 'consent_signatures' and record_id = b.id;

    anzahl := anzahl + 1;
  end loop;
  return anzahl;
end;
$$;

revoke all on function private.boxen_anonymisieren(date) from public, anon, authenticated;
