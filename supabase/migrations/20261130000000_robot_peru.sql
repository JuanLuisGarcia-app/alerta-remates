-- Robot de Perú: fuentes que se leen desde un servidor en Perú y muestras de páginas para ajustar lectores

alter table public.fuentes add column if not exists via text not null default 'worker'
  check (via in ('worker', 'robot_peru'));

create table if not exists public.robot_muestras (
  url text primary key,
  pendiente boolean not null default true,
  status int,
  contenido text,
  actualizado timestamptz
);
alter table public.robot_muestras enable row level security;

create table if not exists public.robot_corridas (
  id bigint generated always as identity primary key,
  fuente text,
  encontrados int,
  error text,
  creado_en timestamptz not null default now()
);
alter table public.robot_corridas enable row level security;

-- REMAJU y SAT Lima rechazan conexiones desde fuera del Perú: pasan al robot de Perú
update public.fuentes set via = 'robot_peru', activa = true, ultimo_estado = 'esperando al robot de Perú'
where id in ('remaju', 'sat_lima');

insert into public.robot_muestras (url) values
  ('https://remaju.pj.gob.pe/remaju/index.xhtml'),
  ('https://www.sat.gob.pe/websitev9/RematesVehicularSAT'),
  ('https://diariooficial.elperuano.pe/RematesJudiciales')
on conflict (url) do nothing;
