-- Suscripción Pro con Mercado Pago (preapproval)
alter table public.perfiles
  add column if not exists mp_suscripcion text,
  add column if not exists mp_estado text;
