-- Sprache der Oberfläche und der Montags-Mail pro Benutzer (Deutsch oder Türkisch)
alter table public.profiles
  add column language text not null default 'de' check (language in ('de', 'tr'));
