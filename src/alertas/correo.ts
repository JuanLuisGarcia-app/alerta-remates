import type { Env } from '../core/types';
import { esUrgente, type AvisoPendiente } from './motor';

const fmt = (n: number | null, moneda: string) =>
  n == null ? 'Precio por confirmar' : `${moneda === 'USD' ? 'US$' : 'S/'} ${n.toLocaleString('es-PE', { maximumFractionDigits: 2 })}`;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function tarjeta(a: AvisoPendiente, appUrl: string): string {
  const r = a.remate;
  const lugar = [r.distrito, r.provincia, r.departamento].filter(Boolean).join(', ');
  const fecha = r.fecha_remate ? new Date(r.fecha_remate).toLocaleDateString('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'long', year: 'numeric' }) : 'Fecha por confirmar';
  const foto = r.imagen_url && /^https:\/\//.test(r.imagen_url)
    ? `<img src="${esc(r.imagen_url)}" alt="" width="532" style="width:100%;max-height:220px;object-fit:cover;border-radius:8px;margin-bottom:8px;display:block">` : '';
  const urgente = esUrgente(r, new Date());
  return `<div style="border:1px solid #ddd;border-radius:10px;padding:14px;margin:0 0 12px">
    ${foto}
    ${urgente ? '<div style="color:#c8372d;font-weight:bold;margin-bottom:4px">Se cierra en menos de 3 días</div>' : ''}
    ${a.motivo === 'rebaja' ? '<div style="color:#b45309;font-weight:bold;margin-bottom:4px">Bajó de precio</div>' : ''}
    <div style="font-weight:bold;font-size:16px">${esc(r.titulo)}</div>
    <div style="color:#555">${esc(lugar)} · ${esc(fecha)}</div>
    <div style="font-size:18px;margin:6px 0">${fmt(r.precio_base, r.moneda)}${r.convocatoria ? ` · ${r.convocatoria}ª convocatoria` : ''}</div>
    <a href="${esc(appUrl)}/#/remate/${esc(r.id)}">Ver ficha</a>${r.url_fuente ? ` · <a href="${esc(r.url_fuente)}">Fuente oficial</a>` : ''}
  </div>`;
}

export async function enviarCorreo(env: Env, para: string, asunto: string, html: string): Promise<boolean> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    console.log(`[correo simulado] para=${para} asunto=${asunto}`);
    return false;
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [para], subject: asunto, html }),
  });
  return r.ok;
}

export async function avisarInmediatos(env: Env, avisos: AvisoPendiente[]): Promise<number> {
  const app = env.APP_URL ?? '';
  const porEmail = new Map<string, AvisoPendiente[]>();
  avisos.forEach((a) => porEmail.set(a.email, [...(porEmail.get(a.email) ?? []), a]));
  let enviados = 0;
  for (const [email, lista] of porEmail) {
    const asunto = lista.length === 1
      ? `${lista[0].motivo === 'rebaja' ? 'Rebaja' : 'Nuevo remate'}: ${lista[0].remate.titulo.slice(0, 60)}`
      : `${lista.length} remates que se cierran pronto`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:560px">
      <p>Hola${lista[0].nombre ? ` ${esc(lista[0].nombre)}` : ''}, esto coincide con tus alertas y <b>se cierra pronto</b>, por eso te avisamos al momento:</p>
      ${lista.map((a) => tarjeta(a, app)).join('')}
      <p style="color:#777;font-size:12px">Datos tomados de fuentes oficiales. Verifica siempre las bases del remate antes de participar.</p></div>`;
    if (await enviarCorreo(env, email, asunto, html)) enviados++;
  }
  return enviados;
}

export function htmlResumen(lista: AvisoPendiente[], appUrl: string): string {
  return `<div style="font-family:Arial,sans-serif;max-width:560px">
    <h2>Tu resumen semanal de remates</h2>
    <p>${lista.length} remate(s) coinciden con tus alertas. Con el plan Pro te llegan cada mañana, apenas se publican.</p>
    ${lista.slice(0, 15).map((a) => tarjeta(a, appUrl)).join('')}
    ${lista.length > 15 ? `<p><a href="${esc(appUrl)}">Ver los ${lista.length - 15} restantes</a></p>` : ''}
    <p><a href="${esc(appUrl)}/#/planes">Pasar a Pro</a></p></div>`;
}

/** Correo Pro de cada mañana: todo lo nuevo y las rebajas desde el día anterior. */
export function htmlDiario(lista: AvisoPendiente[], appUrl: string): string {
  const rebajas = lista.filter((a) => a.motivo === 'rebaja').length;
  return `<div style="font-family:Arial,sans-serif;max-width:560px">
    <p>Hola${lista[0]?.nombre ? ` ${esc(lista[0].nombre)}` : ''}, esto es lo nuevo para tus alertas desde ayer:</p>
    <p style="font-size:18px"><b>${lista.length} remate(s)</b>${rebajas ? ` · ${rebajas} bajaron de precio` : ''}</p>
    ${lista.slice(0, 25).map((a) => tarjeta(a, appUrl)).join('')}
    ${lista.length > 25 ? `<p><a href="${esc(appUrl)}">Ver los ${lista.length - 25} restantes en la app</a></p>` : ''}
    <p style="color:#777;font-size:12px">Datos tomados de fuentes oficiales. Verifica siempre las bases del remate antes de participar.
    Puedes cambiar tus alertas en <a href="${esc(appUrl)}/#/alertas">la app</a>.</p></div>`;
}

export function asuntoDiario(lista: AvisoPendiente[]): string {
  const rebajas = lista.filter((a) => a.motivo === 'rebaja').length;
  return lista.length === 1
    ? `${lista[0].motivo === 'rebaja' ? 'Rebaja' : 'Nuevo remate'}: ${lista[0].remate.titulo.slice(0, 60)}`
    : `Hoy hay ${lista.length} remates para ti${rebajas ? ` (${rebajas} con rebaja)` : ''}`;
}
