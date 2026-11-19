-- Das Feld „Gastgeber oder Laden“ wird in der App nicht mehr abgefragt:
-- Name der Box und Art des Standorts reichen aus. Spalte bleibt (optional) erhalten.
alter table public.boxes alter column host_name drop not null;
