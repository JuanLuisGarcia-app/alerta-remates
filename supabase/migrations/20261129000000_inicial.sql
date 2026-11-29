-- Alerta Remates – base de datos en Supabase (Postgres)
-- Las escrituras de robots y administración las hace el Worker con la clave de servicio.
-- Los usuarios solo leen remates publicados y manejan sus propias alertas.

create table if not exists public.fuentes (
  id text primary key,
  nombre text not null,
  nivel text not null check (nivel in ('facil','medio','dificil')),
  url text,
  activa boolean not null default true,
  ultima_corrida timestamptz,
  ultimo_estado text,
  ultimos_nuevos int default 0
);

create table if not exists public.fuentes_config (
  id text primary key,
  clase text not null check (clase in ('catalogo_pdf','pagina_vigilada')),
  entidad text not null,
  url text not null,
  tipo_bien text,
  huella text,
  activa boolean not null default true
);

create table if not exists public.remates (
  id text primary key,
  fuente_id text not null references public.fuentes(id),
  clave_externa text not null,
  titulo text not null,
  tipo_bien text not null,
  categoria text not null check (categoria in ('inmueble','mueble')),
  departamento text, provincia text, distrito text, direccion text,
  area_m2 numeric,
  precio_base numeric,
  precio_tasacion numeric,
  moneda text not null default 'PEN',
  convocatoria int,
  fecha_remate timestamptz,
  fecha_limite_inscripcion timestamptz,
  modalidad text, entidad text, expediente text, gravamenes text,
  ocupado text not null default 'desconocido',
  url_fuente text, url_documento text,
  estado text not null default 'vigente' check (estado in ('vigente','vencido','retirado')),
  confianza numeric not null default 1,
  revisado boolean not null default true,
  texto_original text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (fuente_id, clave_externa)
);
create index if not exists idx_remates_busqueda on public.remates (estado, revisado, departamento, tipo_bien, precio_base);
create index if not exists idx_remates_fecha on public.remates (fecha_remate);

create table if not exists public.remate_historial (
  remate_id text not null references public.remates(id) on delete cascade,
  fecha timestamptz not null default now(),
  convocatoria int,
  precio_base numeric,
  primary key (remate_id, fecha)
);

-- Perfil de cada usuario (la cuenta y el inicio de sesión los maneja Supabase Auth)
create table if not exists public.perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  nombre text,
  plan text not null default 'gratis' check (plan in ('gratis','pro')),
  plan_vence timestamptz,
  creado_en timestamptz not null default now()
);

create table if not exists public.filtros (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.perfiles(id) on delete cascade,
  nombre text not null,
  tipos text[] not null default '{}',
  departamentos text[] not null default '{}',
  provincias text[] not null default '{}',
  distritos text[] not null default '{}',
  precio_min numeric,
  precio_max numeric,
  palabras text not null default '',
  solo_rebajas boolean not null default false,
  activo boolean not null default true,
  creado_en timestamptz not null default now()
);

create table if not exists public.avisos (
  filtro_id uuid not null references public.filtros(id) on delete cascade,
  remate_id text not null references public.remates(id) on delete cascade,
  motivo text not null check (motivo in ('nuevo','rebaja')),
  canal text,
  enviado_en timestamptz,
  primary key (filtro_id, remate_id, motivo)
);

create table if not exists public.aportes (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid references public.perfiles(id) on delete set null,
  origen text, url text, texto text, archivo_key text,
  estado text not null default 'pendiente' check (estado in ('pendiente','procesado','rechazado')),
  remate_id text,
  creado_en timestamptz not null default now()
);

-- ---------- crear el perfil al registrarse ----------
create or replace function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfiles (id, email, nombre)
  values (new.id, new.email, new.raw_user_meta_data->>'nombre')
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users for each row execute function public.crear_perfil();

-- ---------- guardar un remate y detectar rebajas ----------
-- Recibe la ficha ya normalizada (con id y categoria) y devuelve 'nuevo', 'rebaja', 'actualizado' o 'igual'.
create or replace function public.guardar_remate(r jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  previo record;
  nuevo_precio numeric := nullif(r->>'precio_base','')::numeric;
  nueva_conv int := nullif(r->>'convocatoria','')::int;
  nueva_fecha timestamptz := nullif(r->>'fecha_remate','')::timestamptz;
  bajo boolean; subio boolean;
begin
  select precio_base, convocatoria, fecha_remate into previo from remates where id = r->>'id' for update;

  if not found then
    insert into remates (id, fuente_id, clave_externa, titulo, tipo_bien, categoria, departamento, provincia, distrito, direccion,
      area_m2, precio_base, precio_tasacion, moneda, convocatoria, fecha_remate, fecha_limite_inscripcion, modalidad, entidad,
      expediente, gravamenes, ocupado, url_fuente, url_documento, confianza, revisado, texto_original)
    values (r->>'id', r->>'fuente_id', r->>'clave_externa', r->>'titulo', r->>'tipo_bien', r->>'categoria', r->>'departamento',
      r->>'provincia', r->>'distrito', r->>'direccion', nullif(r->>'area_m2','')::numeric, nuevo_precio,
      nullif(r->>'precio_tasacion','')::numeric, coalesce(r->>'moneda','PEN'), nueva_conv, nueva_fecha,
      nullif(r->>'fecha_limite_inscripcion','')::timestamptz, r->>'modalidad', r->>'entidad', r->>'expediente', r->>'gravamenes',
      coalesce(r->>'ocupado','desconocido'), r->>'url_fuente', r->>'url_documento', coalesce((r->>'confianza')::numeric, 1),
      coalesce((r->>'revisado')::boolean, true), r->>'texto_original');
    insert into remate_historial (remate_id, convocatoria, precio_base) values (r->>'id', nueva_conv, nuevo_precio);
    return 'nuevo';
  end if;

  bajo := previo.precio_base is not null and nuevo_precio is not null and nuevo_precio < previo.precio_base - 0.5;
  subio := previo.convocatoria is not null and nueva_conv is not null and nueva_conv > previo.convocatoria;

  update remates set
    titulo = r->>'titulo', tipo_bien = r->>'tipo_bien', categoria = r->>'categoria',
    departamento = r->>'departamento', provincia = r->>'provincia', distrito = r->>'distrito', direccion = r->>'direccion',
    area_m2 = nullif(r->>'area_m2','')::numeric, precio_base = nuevo_precio, precio_tasacion = nullif(r->>'precio_tasacion','')::numeric,
    moneda = coalesce(r->>'moneda','PEN'), convocatoria = nueva_conv, fecha_remate = nueva_fecha,
    fecha_limite_inscripcion = nullif(r->>'fecha_limite_inscripcion','')::timestamptz, modalidad = r->>'modalidad',
    entidad = r->>'entidad', expediente = r->>'expediente', gravamenes = r->>'gravamenes', url_fuente = r->>'url_fuente',
    url_documento = r->>'url_documento', confianza = coalesce((r->>'confianza')::numeric, 1),
    -- una ficha ya aprobada a mano no vuelve a "por revisar"
    revisado = revisado or coalesce((r->>'revisado')::boolean, true),
    texto_original = r->>'texto_original', estado = case when estado = 'retirado' then 'retirado' else 'vigente' end,
    actualizado_en = now()
  where id = r->>'id';

  if bajo or subio then
    insert into remate_historial (remate_id, convocatoria, precio_base) values (r->>'id', nueva_conv, nuevo_precio)
    on conflict do nothing;
    return 'rebaja';
  end if;
  return case when previo.fecha_remate is distinct from nueva_fecha then 'actualizado' else 'igual' end;
end $$;

create or replace function public.vencer_pasados(hoy timestamptz default now()) returns int
language sql security definer set search_path = public as $$
  with x as (
    update remates set estado = 'vencido'
    where estado = 'vigente' and fecha_remate is not null
      and (fecha_remate at time zone 'America/Lima')::date < (hoy at time zone 'America/Lima')::date
    returning 1)
  select count(*)::int from x;
$$;

-- Fuentes con la cantidad de remates vigentes, para la pantalla de cobertura
create or replace view public.cobertura with (security_invoker = true) as
  select f.id, f.nombre, f.nivel, f.url, f.ultima_corrida, f.ultimo_estado, f.ultimos_nuevos,
    (select count(*) from remates r where r.fuente_id = f.id and r.estado = 'vigente' and r.revisado) as vigentes
  from fuentes f;

-- ---------- seguridad por filas ----------
alter table public.fuentes enable row level security;
alter table public.fuentes_config enable row level security;
alter table public.remates enable row level security;
alter table public.remate_historial enable row level security;
alter table public.perfiles enable row level security;
alter table public.filtros enable row level security;
alter table public.avisos enable row level security;
alter table public.aportes enable row level security;

drop policy if exists "fuentes publicas" on public.fuentes;
create policy "fuentes publicas" on public.fuentes for select using (true);
drop policy if exists "remates publicados" on public.remates;
create policy "remates publicados" on public.remates for select using (revisado and estado <> 'retirado');
drop policy if exists "historial publico" on public.remate_historial;
create policy "historial publico" on public.remate_historial for select using (true);
drop policy if exists "mi perfil" on public.perfiles;
create policy "mi perfil" on public.perfiles for select using (auth.uid() = id);
drop policy if exists "mis filtros" on public.filtros;
create policy "mis filtros" on public.filtros for all using (auth.uid() = usuario_id) with check (auth.uid() = usuario_id);
drop policy if exists "mis aportes" on public.aportes;
create policy "mis aportes" on public.aportes for select using (auth.uid() = usuario_id);

-- Las funciones que escriben solo las usa el Worker (clave de servicio)
revoke execute on function public.guardar_remate(jsonb) from public, anon, authenticated;
revoke execute on function public.vencer_pasados(timestamptz) from public, anon, authenticated;
revoke execute on function public.crear_perfil() from public, anon, authenticated;

-- ---------- fuentes iniciales ----------
insert into public.fuentes (id, nombre, nivel, url) values
 ('remaju',         'Poder Judicial – REMAJU',               'facil',   'https://remaju.pj.gob.pe/remaju/index.xhtml'),
 ('sunat_tributos', 'SUNAT – Remates tributarios',           'facil',   'https://rematestributarios.sunat.gob.pe/por-fecha'),
 ('sunat_aduanas',  'SUNAT – Remate de aduanas',             'facil',   'https://www.rematedeaduanas.com/ol-ad-rmweb/RMInicio'),
 ('pronabi',        'PRONABI – Bienes incautados',           'facil',   'https://www.gob.pe/institucion/pronabi/noticias'),
 ('sbn',            'SBN – Predios del Estado',              'facil',   'https://www.sbn.gob.pe'),
 ('indecopi',       'Indecopi – Remates coactivos',          'facil',   'https://www.gob.pe/institucion/indecopi/noticias'),
 ('sat_lima',       'SAT Lima – Remate vehicular',           'facil',   'https://www.sat.gob.pe/websitev9/RematesVehicularSAT'),
 ('bbva',           'BBVA – Inmuebles adjudicados',          'medio',   'https://www.bbva.pe/personas/productos/inversiones/irbsa.html'),
 ('bancos_otros',   'Otros bancos y cajas (catálogos PDF)',  'medio',   null),
 ('el_peruano',     'El Peruano – Boletín Oficial (remates)','medio',   'https://busquedas.elperuano.pe'),
 ('aportes',        'Aportes: Facebook, diarios locales, municipios','dificil', null)
on conflict (id) do nothing;

-- ---------- almacenamiento privado para fotos y PDF de aportes ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('aportes', 'aportes', false, 8388608)
on conflict (id) do nothing;
