-- Stammdaten des Vereins (genau eine Zeile). Pflegt der Admin im Profil.
-- Werden in Datenschutzerklärung, Einwilligungsformular und später in Briefen/Berichten eingesetzt.
-- Die Angaben sind öffentlich (stehen in der Datenschutzerklärung), ändern darf nur der Admin.

create table public.verein (
  id uuid primary key default gen_random_uuid(),
  einzeln boolean not null default true unique check (einzeln),   -- erzwingt genau eine Zeile
  name text check (length(name) <= 200),
  strasse text check (length(strasse) <= 200),
  plz_ort text check (length(plz_ort) <= 200),
  vertreten_durch text check (length(vertreten_durch) <= 500),
  email text check (length(email) <= 200),
  telefon text check (length(telefon) <= 60),
  webseite text check (length(webseite) <= 300),
  register text check (length(register) <= 200),                 -- z. B. „Amtsgericht Köln, VR 12345“
  datenschutz_email text check (length(datenschutz_email) <= 200),
  mail_anbieter text check (length(mail_anbieter) <= 200),
  aufsichtsbehoerde text check (length(aufsichtsbehoerde) <= 500),
  datenschutz_stand date,
  updated_at timestamptz not null default now()
);

insert into public.verein (einzeln) values (true);

create trigger verein_updated_at before update on public.verein
  for each row execute function private.set_updated_at();
create trigger audit_verein after insert or update or delete on public.verein
  for each row execute function private.audit_trigger();

alter table public.verein enable row level security;
revoke all on public.verein from anon;
revoke insert, delete, truncate on public.verein from authenticated;

create policy "verein_select" on public.verein
  for select to authenticated
  using ((select private.is_active_user()));
create policy "verein_update" on public.verein
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
