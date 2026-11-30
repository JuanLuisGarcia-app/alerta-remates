import type { SupabaseClient } from '@supabase/supabase-js';
import { ok } from './db';
import type { Env } from './types';

/** Suscripción mensual del plan Pro con Mercado Pago (API de preapproval). */
export const PRECIO_PRO = 29.9;
const MP = 'https://api.mercadopago.com';

async function mp<T>(env: Env, ruta: string, init: RequestInit = {}): Promise<T> {
  if (!env.MP_ACCESS_TOKEN) throw new Error('Los pagos todavía no están activados');
  const r = await fetch(`${MP}${ruta}`, {
    ...init, headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const d = await r.json().catch(() => ({})) as T & { message?: string };
  if (!r.ok) throw new Error(`Mercado Pago: ${d.message ?? r.status}`);
  return d;
}

interface Preapproval { id: string; status: string; external_reference?: string; init_point?: string; next_payment_date?: string; payer_email?: string }

export async function crearSuscripcion(env: Env, u: { id: string; email: string }, appUrl: string): Promise<string> {
  const d = await mp<Preapproval>(env, '/preapproval', {
    method: 'POST',
    body: JSON.stringify({
      reason: 'Alerta Remates Pro – avisos el mismo día', external_reference: u.id, payer_email: u.email,
      auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: PRECIO_PRO, currency_id: 'PEN' },
      back_url: `${appUrl}/#/planes?pago=volvio`, status: 'pending',
    }),
  });
  if (!d.init_point) throw new Error('Mercado Pago no devolvió el enlace de pago');
  return d.init_point;
}

/**
 * Aviso de Mercado Pago. No se confía en el cuerpo: se vuelve a consultar la suscripción
 * con nuestra clave y se actualiza el plan según su estado real.
 */
export async function procesarAvisoMp(env: Env, sb: SupabaseClient, tipo: string, id: string): Promise<string> {
  let preId = id;
  if (/authorized_payment/.test(tipo)) {
    const pago = await mp<{ preapproval_id?: string }>(env, `/authorized_payments/${encodeURIComponent(id)}`);
    if (!pago.preapproval_id) return 'pago sin suscripción';
    preId = pago.preapproval_id;
  } else if (!/preapproval/.test(tipo)) return 'ignorado';
  const p = await mp<Preapproval>(env, `/preapproval/${encodeURIComponent(preId)}`);
  if (!p.external_reference) return 'sin usuario';
  const cambios: Record<string, unknown> = { mp_suscripcion: p.id, mp_estado: p.status };
  if (p.status === 'authorized') {
    // vigente hasta el próximo cobro, con 3 días de gracia
    const base = p.next_payment_date ? new Date(p.next_payment_date).getTime() : Date.now() + 30 * 864e5;
    Object.assign(cambios, { plan: 'pro', plan_vence: new Date(base + 3 * 864e5).toISOString() });
  }
  // si la cancela o pausa, conserva Pro hasta la fecha ya pagada (plan_vence no se toca)
  ok(await sb.from('perfiles').update(cambios).eq('id', p.external_reference));
  return p.status;
}
