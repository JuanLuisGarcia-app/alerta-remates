-- Los catálogos de venta (adjudicados) no se vencen por antigüedad: se dan de baja cuando salen de la lista
create or replace function public.vencer_pasados(hoy timestamptz default now()) returns int
language sql security definer set search_path = public as $$
  with x as (
    update remates set estado = 'vencido'
    where estado = 'vigente' and (
      (fecha_remate is not null and (fecha_remate at time zone 'America/Lima')::date < (hoy at time zone 'America/Lima')::date)
      or (fecha_remate is null and fecha_limite_inscripcion is not null
          and (fecha_limite_inscripcion at time zone 'America/Lima')::date < (hoy at time zone 'America/Lima')::date)
      or (fecha_remate is null and fecha_limite_inscripcion is null and creado_en < hoy - interval '60 days'
          and fuente_id not in ('bbva_adjudicados')))
    returning 1)
  select count(*)::int from x;
$$;
revoke execute on function public.vencer_pasados(timestamptz) from public, anon, authenticated;
