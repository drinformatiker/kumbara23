-- Wöchentliche Erinnerung: pro Woche genau ein Versand.
-- Der Eintrag wird vor dem Versand angelegt; ein zweiter Lauf in derselben Woche
-- (z. B. Cron-Job im hPanel UND Zeitplan in der App) scheitert am Primärschlüssel.
create table public.mail_runs (
  week_start date primary key,              -- Montag der Woche
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result jsonb                               -- Anzahl Mails, Empfänger, Fehler
);

alter table public.mail_runs enable row level security;

-- Nur der Admin darf lesen; geschrieben wird nur serverseitig (service_role)
create policy "mail_runs_select" on public.mail_runs
  for select to authenticated
  using ((select private.is_admin()));

revoke all on public.mail_runs from anon;
revoke insert, update, delete, truncate on public.mail_runs from authenticated;
