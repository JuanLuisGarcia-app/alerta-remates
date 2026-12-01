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
import 'core-js/actual/iterator';
import 'core-js/actual/promise/with-resolvers';
import 'core-js/actual/map/group-by';
import type { Ctx, Recolector } from '../src/core/types';
import { parseDetalleRemaju, parsePortada } from '../src/fuentes/remaju';
import type { RemateNuevo } from '../src/core/types';
import { satLima } from '../src/fuentes/sat-lima';
import { tarjetaAdjudicado } from '../src/fuentes/bbva-adjudicados';
import { ADUANAS_BASE, ADUANAS_INICIO, categoriasAduanas, parseListadoAduanas } from '../src/fuentes/sunat-aduanas';
import { extractText, getDocumentProxy } from 'unpdf';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const VERSION = '19';
const APP_URL = (process.env.APP_URL ?? '').replace(/\/+$/, '');
const TOKEN = process.env.ROBOT_TOKEN ?? '';
const PAUSA_MS = 3000; // entre página y página, para no cargar las webs del Estado

const RECOLECTORES: Record<string, Recolector> = { sat_lima: satLima };
const MAX_DETALLES = 25; // por corrida: REMAJU tiene protección anti-robots; se va de a pocos (2 corridas/día)
const PAUSA_REMAJU_MS = 8000;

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
  const tareas = await app(`/api/robot/tareas?version=${VERSION}`) as { fuentes: string[]; muestras: string[]; remaju_con_detalle?: string[]; pdfs?: { fuente: string; url: string }[] };

  if ((tareas.fuentes ?? []).includes('remaju')) {
    try {
      const items = await remajuConDetalle(new Set(tareas.remaju_con_detalle ?? []));
      const r = await app('/api/robot/remates', { fuente: 'remaju', items });
      console.log(`remaju: ${items.length} encontrados`, r);
    } catch (e) {
      const error = (e as Error).message.slice(0, 300);
      console.log(`remaju: ERROR ${error}`);
      await app('/api/robot/remates', { fuente: 'remaju', items: [], error }).catch(() => {});
    }
  }

  if ((tareas.fuentes ?? []).includes('el_peruano')) {
    try { await boletinOficial(); } catch (e) {
      const error = (e as Error).message.slice(0, 300);
      console.log(`el_peruano: ERROR ${error}`);
      await app('/api/robot/remates', { fuente: 'el_peruano', items: [], error }).catch(() => {});
    }
  }

  if ((tareas.fuentes ?? []).includes('sunat_aduanas')) {
    try { await remateAduanas(); } catch (e) {
      const error = (e as Error).message.slice(0, 300);
      console.log(`sunat_aduanas: ERROR ${error}`);
      await app('/api/robot/remates', { fuente: 'sunat_aduanas', items: [], error }).catch(() => {});
    }
  }

  if ((tareas.fuentes ?? []).includes('bbva_adjudicados')) {
    try { await adjudicadosBbva(); } catch (e) {
      const error = (e as Error).message.slice(0, 300);
      console.log(`bbva_adjudicados: ERROR ${error}`);
      await app('/api/robot/remates', { fuente: 'bbva_adjudicados', items: [], error }).catch(() => {});
    }
  }

  // Catálogos PDF (BBVA): se descargan desde Perú y se mandan a la app para leerlos
  const pdfs = tareas.pdfs ?? [];
  let errores = 0;
  for (const [i, p] of pdfs.entries()) {
    try {
      const r = await traer(p.url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const base64 = Buffer.from(await r.arrayBuffer()).toString('base64');
      const res = await app('/api/robot/pdf', { fuente: p.fuente, url: p.url, base64, fin: i === pdfs.length - 1 });
      console.log(`${p.fuente}: ${p.url.split('/').pop()} →`, res);
    } catch (e) {
      errores++;
      console.log(`${p.fuente}: no se pudo con ${p.url.split('/').pop()}: ${(e as Error).message}`);
    }
  }
  if (pdfs.length && errores === pdfs.length) {
    await app('/api/robot/remates', { fuente: pdfs[0].fuente, items: [], error: 'no se pudo descargar ningún catálogo' }).catch(() => {});
  }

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
      const html = await r.text();
      await app('/api/robot/muestra', { url, status: r.status, contenido: html.slice(0, 400_000) });
      console.log(`muestra ${url}: ${r.status}`);
      // para páginas que cargan su lista con JavaScript: se guardan también sus scripts propios
      if (/elperuano\.pe/.test(url)) {
        const srcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => new URL(m[1].replace(/&amp;/g, '&'), url).toString())
          .filter((u) => new URL(u).host === new URL(url).host && !/jquery|bootstrap|modernizr|analytics|gtm/i.test(u)).slice(0, 6);
        for (const src of srcs) {
          const rs = await traer(src);
          await app('/api/robot/muestra', { url: src, status: rs.status, contenido: (await rs.text()).slice(0, 200_000) });
          console.log(`muestra ${src}: ${rs.status}`);
        }
      }
    } catch (e) {
      await app('/api/robot/muestra', { url, status: 0, contenido: (e as Error).message }).catch(() => {});
    }
  }
}

/**
 * REMAJU: lee la portada y, para los remates que todavía no tienen detalle en la app,
 * repite lo que hace el botón "Detalle" (petición AJAX de PrimeFaces) y lee la ficha:
 * tasación, precio base, expediente, juzgado y descripción del inmueble.
 */
async function remajuConDetalle(yaTienen: Set<string>): Promise<RemateNuevo[]> {
  const INDEX = 'https://remaju.pj.gob.pe/remaju/index.xhtml';
  const r0 = await traer(INDEX);
  if (!r0.ok) throw new Error(`HTTP ${r0.status} en ${INDEX}`);
  const cookies = (r0.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const html = await r0.text();
  const items = parsePortada(html);
  console.log(`remaju: ${items.length} remates en portada`);
  if (!items.length) {
    await app('/api/robot/muestra', { url: 'remaju-portada-vacia', status: r0.status, contenido: html.slice(0, 400_000) }).catch(() => {});
    const verificacion = /perfdrive|captcha|shieldsquare|validate\./i.test(html) && !/remate-slider/.test(html);
    throw new Error(verificacion
      ? 'REMAJU pidió verificación anti-robots; no se insiste, se reintenta en la próxima corrida'
      : 'la portada de REMAJU llegó sin remates');
  }

  const accion = html.match(/<form id="formInicio"[^>]*action="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');
  const viewState = html.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/)?.[1];
  if (!accion || !viewState) return items;
  const botones = new Map<string, { id: string; params: [string, string][] }>();
  for (const [, id, onclick] of html.matchAll(/<button id="(formInicio:[^"]+)"[^>]*onclick="([^"]+)"/g)) {
    const params = [...onclick.replace(/&quot;/g, '"').matchAll(/name:"([^"]+)",value:"([^"]*)"/g)].map((p) => [p[1], p[2]] as [string, string]);
    const remate = params.find((p) => p[0] === 'remate')?.[1];
    if (remate) botones.set(`remate-${remate}`, { id, params });
  }

  let hechos = 0;
  for (const it of items) {
    if (hechos >= MAX_DETALLES || yaTienen.has(it.clave_externa)) continue;
    const b = botones.get(it.clave_externa);
    if (!b) continue;
    await dormir(PAUSA_REMAJU_MS);
    try {
      const cuerpo = new URLSearchParams({
        'javax.faces.partial.ajax': 'true', 'javax.faces.source': b.id, 'javax.faces.partial.execute': b.id,
        [b.id]: b.id, formInicio: 'formInicio', 'javax.faces.ViewState': viewState,
      });
      for (const [k, v] of b.params) cuerpo.set(k, v);
      const r1 = await traer(new URL(accion, INDEX).toString(), {
        method: 'POST', body: cuerpo,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'Faces-Request': 'partial/ajax', 'X-Requested-With': 'XMLHttpRequest', Cookie: cookies },
      });
      const destino = (await r1.text()).match(/<redirect url="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');
      if (!destino) continue;
      const r2 = await traer(new URL(destino, INDEX).toString(), { headers: { Cookie: cookies } });
      const pagina = await r2.text();
      const det = parseDetalleRemaju(pagina);
      if (!det.precio_base && !det.descripcion) {
        if (/perfdrive|captcha/i.test(pagina) && !/Precio Base/.test(pagina)) { console.log('remaju: pidió verificación, se para por hoy'); break; }
        continue;
      }
      const { descripcion: _d, ...resto } = det;
      Object.assign(it, Object.fromEntries(Object.entries(resto).filter(([, v]) => v != null && v !== '')));
      hechos++;
      // fotos del inmueble: REMAJU las carga en la pestaña "Inmuebles". Solo en el primer remate de la
      // corrida se pide esa pestaña y se guarda para aprender su formato (1 pedido extra por corrida).
      if (hechos === 1) await muestraFotosRemaju(pagina, new URL(destino, INDEX).toString(), cookies).catch(() => {});
    } catch (e) {
      console.log(`remaju: no se pudo leer el detalle de ${it.clave_externa}: ${(e as Error).message}`);
    }
  }
  console.log(`remaju: ${hechos} detalles leídos`);
  return items;
}

async function muestraFotosRemaju(pagina: string, urlPagina: string, cookies: string) {
  const accion = pagina.match(/<form id="formDetalleRemate"[^>]*action="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');
  const viewState = pagina.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/)?.[1];
  if (!accion || !viewState) return;
  await dormir(PAUSA_REMAJU_MS);
  const tab = 'formDetalleRemate:tvResumen';
  const cuerpo = new URLSearchParams({
    'javax.faces.partial.ajax': 'true', 'javax.faces.source': tab, 'javax.faces.partial.execute': tab, 'javax.faces.partial.render': tab,
    'javax.faces.behavior.event': 'tabChange', 'javax.faces.partial.event': 'tabChange',
    [`${tab}_contentLoad`]: 'true', [`${tab}_newTab`]: `${tab}:tbInmuebles`, [`${tab}_tabindex`]: '1',
    formDetalleRemate: 'formDetalleRemate', 'javax.faces.ViewState': viewState,
  });
  const r = await traer(new URL(accion, urlPagina).toString(), {
    method: 'POST', body: cuerpo,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'Faces-Request': 'partial/ajax', 'X-Requested-With': 'XMLHttpRequest', Cookie: cookies, Referer: urlPagina },
  });
  await app('/api/robot/muestra', { url: 'remaju-pestana-inmuebles', status: r.status, contenido: (await r.text()).slice(0, 200_000) });
}

/**
 * El Peruano – sección Remates Judiciales (diariooficial.elperuano.pe/RematesJudiciales).
 * La página pide la lista con un formulario por año, mes y día. Se consultan los
 * últimos días; cada aviso se manda a la app, que lo lee con IA.
 */
async function elPeruanoRemates() {
  const BASE = 'https://diariooficial.elperuano.pe';
  const DIAS = 7;
  const avisos: { codigo: string; texto: string; url: string | null }[] = [];
  const vistos = new Set<string>();
  // como un navegador: primero la página (cookies de sesión), luego la lista
  const r0 = await traer(`${BASE}/RematesJudiciales`);
  const cookies = (r0.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  await r0.text();
  const cab = {
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest',
    Referer: `${BASE}/RematesJudiciales`, ...(cookies ? { Cookie: cookies } : {}),
  };
  const pedidos: { nombre: string; url: string; body: URLSearchParams }[] = [
    { nombre: 'portal', url: `${BASE}/RematesJudiciales/LoadRematesJudicialesPortal?Length=0`, body: new URLSearchParams({ 'X-Requested-With': 'XMLHttpRequest' }) },
  ];
  for (let i = 0; i < DIAS; i++) {
    const f = new Date(Date.now() - 5 * 3600e3 - i * 864e5); // fecha de Lima
    const [y, m, d] = [f.getUTCFullYear(), String(f.getUTCMonth() + 1).padStart(2, '0'), String(f.getUTCDate())];
    pedidos.push({ nombre: `${y}-${m}-${d.padStart(2, '0')}`, url: `${BASE}/RematesJudiciales/Filtro?Length=0`, body: new URLSearchParams({ ddwANO: String(y), ddwMES: m, ddwDIA: d, 'X-Requested-With': 'XMLHttpRequest' }) });
  }
  for (const p of pedidos) {
    const r = await traer(p.url, { method: 'POST', body: p.body, headers: cab });
    const html = await r.text();
    await app('/api/robot/muestra', { url: `elperuano-${p.nombre}`, status: r.status, contenido: html.slice(0, 200_000) }).catch(() => {});
    const articulos = [...html.matchAll(/<article[\s\S]*?<\/article>/g)].map((a) => a[0]);
    console.log(`el_peruano ${p.nombre}: ${r.status}, ${articulos.length} avisos`);
    for (const art of articulos) {
      const enlace = art.match(/href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&') ?? null;
      const url = enlace ? new URL(enlace, BASE).toString() : null;
      let texto = art.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
      const clave = url ?? texto.slice(0, 200);
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      // si la tarjeta trae solo el título, se abre el aviso completo
      if (texto.length < 400 && url && !/\.pdf($|\?)/i.test(url)) {
        try {
          const r2 = await traer(url);
          const t2 = (await r2.text()).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
          if (t2.length > texto.length) texto = t2.slice(0, 12000);
        } catch { /* nos quedamos con la tarjeta */ }
      }
      const codigo = texto.match(/\b\d{3}-\d{7}-\d\b/)?.[0] ?? url ?? texto.slice(0, 120);
      avisos.push({ codigo, texto, url });
    }
  }
  // se mandan por partes para que la app los lea con IA sin pasar sus límites
  let guardados = 0;
  for (let i = 0; i < avisos.length; i += 15) {
    const r = await app('/api/robot/avisos', { fuente: 'el_peruano', avisos: avisos.slice(i, i + 15), fin: i + 15 >= avisos.length });
    guardados += Number(r.guardados ?? 0);
  }
  if (!avisos.length) await app('/api/robot/avisos', { fuente: 'el_peruano', avisos: [], fin: true });
  console.log(`el_peruano: ${avisos.length} avisos, ${guardados} fichas`);
}

/**
 * Boletín Oficial de El Peruano: PDF diario con avisos de remates judiciales,
 * de SUNAT y de otras entidades de todo el país. Se lee la lista de boletines,
 * se bajan los de los últimos días, se separa cada aviso por su código de
 * publicación (p. ej. 002-2526688-1) y solo los de remate se mandan a la app.
 */
async function boletinOficial() {
  const BASE = 'https://diariooficial.elperuano.pe';
  const DIAS = 21; // los remates se anuncian 1 a 3 semanas antes
  // avisos ya leídos en corridas anteriores (se guarda en la carpeta del robot) para no gastar IA dos veces
  const ARCHIVO = 'avisos-leidos-v2.json';
  const leidos = new Set<string>(existsSync(ARCHIVO) ? JSON.parse(readFileSync(ARCHIVO, 'utf8')) : []);
  const r0 = await traer(`${BASE}/BoletinOficial`);
  const cookies = (r0.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const pagina = await r0.text();
  const accion = pagina.match(/action="(\/BoletinOficial\/Filtro[^"]*)"/)?.[1]?.replace(/&amp;/g, '&') ?? '/BoletinOficial/Filtro';
  const cab = {
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest',
    Referer: `${BASE}/BoletinOficial`, ...(cookies ? { Cookie: cookies } : {}),
  };
  const lima = new Date(Date.now() - 5 * 3600e3);
  const respuestas: string[] = [];
  for (const [nombre, url, body] of [
    ['bo-load', `${BASE}/BoletinOficial/LoadBoletinOficial?Length=0`, new URLSearchParams({ 'X-Requested-With': 'XMLHttpRequest' })],
    ['bo-filtro', `${BASE}${accion}`, new URLSearchParams({ ddwANO: String(lima.getUTCFullYear()), ddwMES: String(lima.getUTCMonth() + 1).padStart(2, '0'), 'X-Requested-With': 'XMLHttpRequest' })],
    // el mes anterior también: a inicios de mes la lista del mes actual trae pocos boletines
    ['bo-filtro-anterior', `${BASE}${accion}`, (() => { const a = new Date(Date.UTC(lima.getUTCFullYear(), lima.getUTCMonth() - 1, 1)); return new URLSearchParams({ ddwANO: String(a.getUTCFullYear()), ddwMES: String(a.getUTCMonth() + 1).padStart(2, '0'), 'X-Requested-With': 'XMLHttpRequest' }); })()],
  ] as [string, string, URLSearchParams][]) {
    const r = await traer(url, { method: 'POST', body, headers: cab });
    const html = await r.text();
    await app('/api/robot/muestra', { url: `elperuano-${nombre}`, status: r.status, contenido: html.slice(0, 200_000) }).catch(() => {});
    console.log(`boletín ${nombre}: ${r.status}, ${html.length} caracteres`);
    respuestas.push(html);
  }
  // la lista enlaza a un visor (busquedas.elperuano.pe/cuadernillo/BO/AAAAMMDD) que carga el PDF
  const visores = [...new Set(respuestas.join('\n').match(/https?:\/\/busquedas\.elperuano\.pe\/cuadernillo\/BO\/\d{8}/gi) ?? [])]
    .sort((a, b) => b.slice(-8).localeCompare(a.slice(-8))).slice(0, DIAS);
  const pdfs: string[] = [];
  for (const [i, visor] of visores.entries()) {
    const r = await traer(visor);
    const html = (await r.text()).replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
    if (i === 0) await app('/api/robot/muestra', { url: 'elperuano-bo-visor', status: r.status, contenido: html.slice(0, 300_000) }).catch(() => {});
    const pdf = html.match(/(?:https?:\/\/busquedas\.elperuano\.pe)?\/api\/archivo\/file\/[^"'\s<>]+?\.pdf/i)?.[0]
      ?? html.match(/https?:\/\/[^"'\s<>]+?BO\d{8}[^"'\s<>]*?\.pdf/i)?.[0];
    console.log(`boletín ${visor.slice(-8)}: ${r.status}, pdf ${pdf ? 'encontrado' : 'no encontrado'}`);
    if (pdf) pdfs.push(new URL(pdf, 'https://busquedas.elperuano.pe').toString());
  }
  console.log(`boletín: ${pdfs.length} PDF encontrados`);
  if (!pdfs.length) {
    await app('/api/robot/avisos', { fuente: 'el_peruano', avisos: [], fin: true });
    throw new Error(visores.length ? 'no se encontró el PDF dentro del visor del Boletín Oficial' : 'la lista del Boletín Oficial llegó vacía');
  }
  const avisos: { codigo: string; texto: string; url: string | null }[] = [];
  const diag: string[] = [];
  for (const url of pdfs) {
    try {
      const r = await traer(url);
      const bytes = new Uint8Array(await r.arrayBuffer());
      diag.push(`${url} → HTTP ${r.status}, ${bytes.length} bytes, tipo ${r.headers.get('content-type')}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const doc = await getDocumentProxy(bytes);
      const { text } = await extractText(doc, { mergePages: true });
      const texto = String(text).replace(/\s+/g, ' ');
      const codigos = texto.match(/\b\d{3}-\d{7}-\d\b/g) ?? [];
      const pos = texto.search(/REMATE/);
      diag.push(`  texto ${texto.length} caracteres, ${codigos.length} códigos (${codigos.slice(0, 3).join(', ')}), 'remate' x${(texto.match(/remate/gi) ?? []).length}\n  inicio: ${texto.slice(0, 800)}\n  remate: ${pos >= 0 ? texto.slice(Math.max(0, pos - 1500), pos + 2500) : '-'}`);
      // cada aviso termina con su código de publicación
      const partes = texto.split(/(\b\d{3}-\d{7}-\d\b)/);
      let n = 0;
      for (let i = 1; i < partes.length; i += 2) {
        const cuerpo = partes[i - 1].slice(-12000).trim();
        if (!/remate|subasta/i.test(cuerpo) || !/precio base|tasaci|base del remate|valor de tasaci/i.test(cuerpo)) continue;
        if (leidos.has(partes[i])) continue;
        avisos.push({ codigo: partes[i], texto: cuerpo, url });
        n++;
      }
      console.log(`boletín ${url.split('/').pop()}: ${n} avisos de remate`);
    } catch (e) {
      console.log(`boletín: no se pudo leer ${url.split('/').pop()}: ${(e as Error).message}`);
      diag.push(`  ERROR ${(e as Error).message}`);
    }
  }
  await app('/api/robot/muestra', { url: 'elperuano-bo-diagnostico', status: 200, contenido: diag.join('\n').slice(0, 300_000) }).catch(() => {});
  let guardados = 0;
  for (let i = 0; i < avisos.length; i += 8) {
    const lote = avisos.slice(i, i + 8);
    const r = await app('/api/robot/avisos', { fuente: 'el_peruano', avisos: lote, fin: i + 8 >= avisos.length });
    guardados += Number(r.guardados ?? 0);
    for (const a of lote) leidos.add(a.codigo);
    try { writeFileSync(ARCHIVO, JSON.stringify([...leidos].slice(-5000))); } catch { /* sin permiso: se relee la próxima vez */ }
  }
  if (!avisos.length) await app('/api/robot/avisos', { fuente: 'el_peruano', avisos: [], fin: true });
  console.log(`el_peruano (boletín): ${avisos.length} avisos de remate, ${guardados} fichas`);
}

/**
 * Inmuebles adjudicados del BBVA (IRBSA) publicados en propiedadesenremate.pe.
 * Son ventas a precio fijo (no subastas). Cada tarjeta de la lista trae precio,
 * título con código, dirección, área y tipo: se leen directo, sin IA.
 */
async function adjudicadosBbva() {
  const BASE = 'https://propiedadesenremate.pe';
  const items: RemateNuevo[] = [];
  const vistos = new Set<string>();
  let completa = true;
  for (let pag = 1; pag <= 10; pag++) {
    const r = await traer(pag === 1 ? `${BASE}/propiedades/` : `${BASE}/propiedades/page/${pag}/`);
    if (r.status === 404) break;
    if (!r.ok) { completa = false; break; }
    const html = await r.text();
    const tarjetas = html.split(/<div class="item-wrap\b/).slice(1);
    let nuevos = 0;
    for (const t of tarjetas) {
      const it = tarjetaAdjudicado(t);
      if (!it || vistos.has(it.clave_externa)) continue;
      vistos.add(it.clave_externa); items.push(it); nuevos++;
    }
    if (!nuevos) break;
  }
  console.log(`bbva_adjudicados: ${items.length} propiedades`);
  if (!items.length) throw new Error('la lista de propiedadesenremate.pe llegó sin propiedades');
  console.log(`bbva_adjudicados: ${items.filter((i) => i.imagen_url).length} con foto`);
  const r = await app('/api/robot/remates', { fuente: 'bbva_adjudicados', items, lista_completa: completa });
  console.log('bbva_adjudicados:', r);
}


/** SUNAT – Remate de Aduanas: portada y cada categoría (el sitio usa latin-1 y formularios POST). */
async function remateAduanas() {
  const latin = async (r: Response) => new TextDecoder('windows-1252').decode(await r.arrayBuffer());
  const r0 = await traer(ADUANAS_INICIO);
  const cookies = (r0.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const portada = await latin(r0);
  const lotes = new Map(parseListadoAduanas(portada).map((l) => [l.clave_externa, l]));
  const cats = categoriasAduanas(portada);
  let todasOk = true;
  for (const [i, cat] of cats.slice(0, 12).entries()) {
    try {
      const r = await traer(`${ADUANAS_BASE}RMCategoria`, {
        method: 'POST', body: new URLSearchParams({ pnivel: '1', pcat: cat }),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: ADUANAS_INICIO, ...(cookies ? { Cookie: cookies } : {}) },
      });
      const html = await latin(r);
      if (i === 0) await app('/api/robot/muestra', { url: `aduanas-categoria-${cat}`, status: r.status, contenido: html.slice(0, 300_000) }).catch(() => {});
      const nuevos = parseListadoAduanas(html);
      for (const l of nuevos) lotes.set(l.clave_externa, l);
      console.log(`sunat_aduanas: categoría ${cat}: ${nuevos.length} lotes`);
    } catch (e) { todasOk = false; console.log(`sunat_aduanas: categoría ${cat}: ${(e as Error).message}`); }
  }
  const items = [...lotes.values()];
  console.log(`sunat_aduanas: ${items.length} lotes en total`);
  if (!items.length) throw new Error('no se encontraron lotes en el Remate de Aduanas');
  const r = await app('/api/robot/remates', { fuente: 'sunat_aduanas', items, lista_completa: todasOk && cats.length > 0 });
  console.log('sunat_aduanas:', r);
}

main().catch((e) => { console.error(e); process.exit(1); });
