-- Nuevas fuentes: adjudicados de bancos (Grupo Ordesa) y subastas en línea (VMC Subastas)
insert into fuentes (id, nombre, nivel, url, activa, via) values
  ('ordesa_adjudicados', 'Grupo Ordesa – Inmuebles adjudicados de bancos (venta)', 'facil', 'https://grupoordesa.eu/propiedades/', true, 'worker'),
  ('vmc_subastas', 'VMC Subastas – Vehículos y bienes en subasta en línea', 'facil', 'https://www.vmcsubastas.com', true, 'worker')
on conflict (id) do update set activa = true, via = excluded.via, nombre = excluded.nombre, url = excluded.url;

-- los catálogos de adjudicados no vencen por antigüedad: se dan de baja cuando salen de la lista
create or replace function public.vencer_pasados(hoy timestamptz default now()) returns int
language sql security definer set search_path = public as $$
  with x as (
    update remates set estado = 'vencido'
    where estado = 'vigente' and (
      (fecha_remate is not null and (fecha_remate at time zone 'America/Lima')::date < (hoy at time zone 'America/Lima')::date)
      or (fecha_remate is null and fecha_limite_inscripcion is not null
          and (fecha_limite_inscripcion at time zone 'America/Lima')::date < (hoy at time zone 'America/Lima')::date)
      or (fecha_remate is null and fecha_limite_inscripcion is null and creado_en < hoy - interval '60 days'
          and fuente_id not in ('bbva_adjudicados', 'ordesa_adjudicados')))
    returning 1)
  select count(*)::int from x;
$$;
revoke execute on function public.vencer_pasados(timestamptz) from public, anon, authenticated;
