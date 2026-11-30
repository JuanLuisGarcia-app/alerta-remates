/**
 * Robot de Perú – Alerta Remates
 *
 * Corre en un servidor con salida a internet desde Perú (cron, 2 veces al día).
 * Lee las webs del Estado que no aceptan conexiones desde fuera del país y manda
 * lo encontrado a la app. No recibe conexiones: solo hace pedidos de salida.
 *
 * Variables de entorno:
 *   APP_URL      https://alerta-remates.inversionesgeneralesakg.workers.dev
 *   ROBOT_TOKEN  clave compartida con el Worker (secreto ROBOT_TOKEN en Cloudflare)
 */
import type { Ctx, Recolector } from '../src/core/types';
import { remaju } from '../src/fuentes/remaju';
import { satLima } from '../src/fuentes/sat-lima';

const VERSION = '2';
const APP_URL = (process.env.APP_URL ?? '').replace(/\/+$/, '');
const TOKEN = process.env.ROBOT_TOKEN ?? '';
const PAUSA_MS = 3000; // entre página y página, para no cargar las webs del Estado

const RECOLECTORES: Record<string, Recolector> = { remaju, sat_lima: satLima };

if (!APP_URL || !TOKEN) {
  console.error('Faltan APP_URL o ROBOT_TOKEN');
  process.exit(1);
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UA = `AlertaRemates/1.0 robot-peru/${VERSION} (+${APP_URL})`;

async function traer(url: string, init?: RequestInit): Promise<Response> {
  await dormir(PAUSA_MS);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30000);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, headers: { 'User-Agent': UA, 'Accept-Language': 'es-PE,es', ...(init?.headers ?? {}) } });
  } finally { clearTimeout(t); }
}

async function app(ruta: string, cuerpo?: unknown) {
  const r = await fetch(`${APP_URL}${ruta}`, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Robot-Token': TOKEN },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  if (!r.ok) throw new Error(`La app respondió ${r.status} en ${ruta}`);
  return r.json() as Promise<Record<string, unknown>>;
}

const ctx: Ctx = {
  fetchText: async (url, init) => {
    const r = await traer(url, init);
    if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
    return r.text();
  },
  fetchBytes: async (url) => {
    const r = await traer(url);
    if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
    return new Uint8Array(await r.arrayBuffer());
  },
  hoy: new Date(),
  log: (m) => console.log(m),
};

async function main() {
  // La app dice qué fuentes correr y qué páginas mirar (así se cambia sin tocar el servidor)
  const tareas = await app(`/api/robot/tareas?version=${VERSION}`) as { fuentes: string[]; muestras: string[]; remaju_detalle?: number };

  for (const id of tareas.fuentes ?? []) {
    const rec = RECOLECTORES[id];
    if (!rec) continue;
    try {
      const items = await rec.recolectar(ctx);
      const r = await app('/api/robot/remates', { fuente: id, items });
      console.log(`${id}: ${items.length} encontrados`, r);
    } catch (e) {
      const error = (e as Error).message.slice(0, 300);
      console.log(`${id}: ERROR ${error}`);
      await app('/api/robot/remates', { fuente: id, items: [], error }).catch(() => {});
    }
  }

  if ((tareas.remaju_detalle ?? 0) > 0) {
    await muestrasDetalleRemaju(tareas.remaju_detalle!).catch((e) => app('/api/robot/muestra', { url: 'remaju-detalle-error', status: 0, contenido: String(e) }));
  }

  // Muestras de páginas para ajustar los lectores (se guardan para revisión)
  for (const url of tareas.muestras ?? []) {
    try {
      const r = await traer(url);
      const contenido = (await r.text()).slice(0, 400_000);
      await app('/api/robot/muestra', { url, status: r.status, contenido });
      console.log(`muestra ${url}: ${r.status}`);
    } catch (e) {
      await app('/api/robot/muestra', { url, status: 0, contenido: (e as Error).message }).catch(() => {});
    }
  }
}

/**
 * Prueba del detalle de REMAJU: repite lo que hace el botón "Detalle" de la portada
 * (petición AJAX de PrimeFaces) para N remates y guarda las respuestas como muestra.
 * Sirve para construir el lector del detalle (tasación, precio base, expediente).
 */
async function muestrasDetalleRemaju(n: number) {
  const INDEX = 'https://remaju.pj.gob.pe/remaju/index.xhtml';
  const r0 = await traer(INDEX);
  const cookies = (r0.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const html = await r0.text();
  const accion = html.match(/<form id="formInicio"[^>]*action="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');
  const viewState = html.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/)?.[1];
  const botones = [...html.matchAll(/<button id="(formInicio:[^"]+)"[^>]*onclick="([^"]+)"/g)].slice(0, n);
  const guardar = (url: string, status: number, contenido: string) => app('/api/robot/muestra', { url, status, contenido }).catch(() => {});
  if (!accion || !viewState || !botones.length) {
    await guardar('remaju-detalle-sin-formulario', 0, `accion=${accion} viewState=${Boolean(viewState)} botones=${botones.length}`);
    return;
  }
  for (const [, id, onclick] of botones) {
    const limpio = onclick.replace(/&quot;/g, '"');
    const params = [...limpio.matchAll(/name:"([^"]+)",value:"([^"]*)"/g)];
    const remate = params.find((p) => p[1] === 'remate')?.[2] ?? id;
    const cuerpo = new URLSearchParams({
      'javax.faces.partial.ajax': 'true', 'javax.faces.source': id, 'javax.faces.partial.execute': id,
      [id]: id, formInicio: 'formInicio', 'javax.faces.ViewState': viewState,
    });
    for (const [, k, v] of params) cuerpo.set(k, v);
    const r1 = await traer(new URL(accion, INDEX).toString(), {
      method: 'POST', body: cuerpo,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'Faces-Request': 'partial/ajax', 'X-Requested-With': 'XMLHttpRequest', Cookie: cookies },
    });
    const t1 = await r1.text();
    await guardar(`remaju-detalle-${remate}-ajax`, r1.status, t1);
    const destino = t1.match(/<redirect url="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');
    if (destino) {
      const r2 = await traer(new URL(destino, INDEX).toString(), { headers: { Cookie: cookies } });
      await guardar(`remaju-detalle-${remate}-pagina`, r2.status, await r2.text());
    }
  }
  await guardar('pedido:remaju-detalle', 200, `listo: ${botones.length} remates`);
}

main().catch((e) => { console.error(e); process.exit(1); });
