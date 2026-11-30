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

const VERSION = '1';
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
  const tareas = await app(`/api/robot/tareas?version=${VERSION}`) as { fuentes: string[]; muestras: string[] };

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

main().catch((e) => { console.error(e); process.exit(1); });
