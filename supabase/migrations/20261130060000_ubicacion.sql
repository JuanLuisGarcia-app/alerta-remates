-- Coordenadas aproximadas (OpenStreetMap / Nominatim) para mostrar la vista satelital de la zona
alter table public.remates
  add column if not exists lat double precision,
  add column if not exists lon double precision,
  add column if not exists geo_precision text check (geo_precision in ('direccion', 'distrito', 'provincia', 'departamento')),
  add column if not exists geo_intento timestamptz;
create index if not exists remates_sin_geo on public.remates (creado_en desc) where lat is null and geo_intento is null and estado = 'vigente';
