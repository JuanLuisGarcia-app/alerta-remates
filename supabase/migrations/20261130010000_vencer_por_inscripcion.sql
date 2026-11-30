-- Un remate sin fecha de remate (REMAJU solo publica el último día de inscripción)
-- deja de estar vigente cuando ya no se puede inscribir.
create or replace function public.vencer_pasados(hoy timestamptz default now()) returns int
language sql security definer set search_path = public as $$
  with x as (
    update remates set estado = 'vencido'
    where estado = 'vigente' and (
      (fecha_remate is not null and (fecha_remate at time zone 'America/Lima')::date < (hoy at time zone 'America/Lima')::date)
      or (fecha_remate is null and fecha_limite_inscripcion is not null
          and (fecha_limite_inscripcion at time zone 'America/Lima')::date < (hoy at time zone 'America/Lima')::date))
    returning 1)
  select count(*)::int from x;
$$;
revoke execute on function public.vencer_pasados(timestamptz) from public, anon, authenticated;
