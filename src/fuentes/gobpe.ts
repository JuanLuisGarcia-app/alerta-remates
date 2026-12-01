import { absoluta, doc, fotoDePagina, textoDe } from '../core/html';
import { extraerBienes } from '../core/extraer';
import { DEPARTAMENTOS, limpiar, parseFecha, sinTildes } from '../core/normalize';
import type { Ctx, Nivel, Recolector, RemateNuevo } from '../core/types';

/**
 * Notas de prensa de gob.pe que anuncian subastas (PRONABI, Indecopi, SBN, SAT Lima…).
 * Cada nota se lee entera y la IA separa los bienes; sin IA queda un aviso por nota.
 */
export function recolectorGobPe(opts: {
  id: string; nivel?: Nivel; listados: string[]; entidad: string; palabras?: RegExp; maxNotas?: number;
}): Recolector {
  const palabras = opts.palabras ?? /subast|remat/i;
  return {
    id: opts.id,
    nivel: opts.nivel ?? 'facil',
    async recolectar(ctx: Ctx) {
      const notas = new Map<string, string>();
      let leidos = 0;
      for (const url of opts.listados) {
        try {
          // gob.pe a veces corta pedidos seguidos: una pausa corta y un segundo intento
          let html: string;
          try { html = await ctx.fetchText(url); } catch { await new Promise((r) => setTimeout(r, 2500)); html = await ctx.fetchText(url); }
          await new Promise((r) => setTimeout(r, 250));
          leidos++;
          for (const n of notasDeListado(html, url, palabras)) notas.set(n.id, n.url);
        } catch (e) {
          ctx.log(`${opts.id}: no se pudo leer ${url}: ${(e as Error).message}`);
        }
      }
      if (!leidos) throw new Error('no se pudo leer ningún listado de noticias');
      const out: RemateNuevo[] = [];
      for (const [notaId, url] of [...notas].slice(0, opts.maxNotas ?? 10)) {
        const html = await ctx.fetchText(url);
        out.push(...await bienesDeNota(html, notaId, url, opts.id, opts.entidad, ctx));
      }
      ctx.log(`${opts.id}: ${notas.size} notas, ${out.length} bienes`);
      return out;
    },
  };
}

export function notasDeListado(html: string, base: string, palabras: RegExp): { id: string; url: string; titulo: string }[] {
  const d = doc(html);
  const vistos = new Map<string, { id: string; url: string; titulo: string }>();
  d.querySelectorAll('a[href*="/noticias/"], a[href*="/campañas/"], a[href*="/campa%C3%B1as/"]').forEach((a) => {
    const href = a.getAttribute('href') ?? '';
    const m = href.match(/\/(?:noticias|campa(?:ñ|%C3%B1)as)\/(\d+)-([^/?#]+)/);
    const titulo = limpiar(a.textContent) || (m?.[2] ?? '').replace(/-/g, ' ');
    if (m && (palabras.test(titulo) || palabras.test(m[2]))) {
      vistos.set(m[1], { id: m[1], url: absoluta(base, href), titulo });
    }
  });
  return [...vistos.values()];
}

const RESULTADO = /recaud|realiz[oó]|adjudic[oó]|subast[oó]|culmin|vendi[oó]|logr[oó]/i;

/** Fecha del evento: la primera fecha "día de mes" que aparece en el título o el cuerpo. */
function fechaDelEvento(titulo: string, cuerpo: string, hoy: Date): string | null {
  for (const t of [titulo, cuerpo]) {
    const m = t.match(/(\d{1,2})\s+(?:y\s+\d{1,2}\s+)?de\s+([a-zé]+)(?:\s+de(?:l)?\s+(\d{4}))?/i);
    if (m) {
      const f = parseFecha(`${m[1]} de ${m[2]} de ${m[3] ?? hoy.getFullYear()}`);
      if (f) return f;
    }
  }
  return null;
}

/** Fecha de publicación de la nota en gob.pe ("29 de abril de 2026 - 3:44 p. m."). */
function fechaPublicacion(cuerpo: string): string | null {
  const m = cuerpo.match(/(\d{1,2}\s+de\s+[a-zé]+\s+de\s+\d{4})\s*-\s*\d{1,2}:\d{2}/i);
  return m ? parseFecha(m[1]) : null;
}

/**
 * Convierte una nota de prensa en un aviso de subasta próxima. Se descartan las notas
 * de resultados ("recaudó", "realizó") y las de subastas que ya pasaron.
 */
export async function bienesDeNota(
  html: string, notaId: string, url: string, fuente: string, entidad: string, ctx: Ctx,
): Promise<RemateNuevo[]> {
  const d = doc(html);
  const titulo = limpiar(d.querySelector('h1')?.textContent) || 'Subasta pública';
  const cuerpo = textoDe(d.querySelector('article, main, .container') ?? d);
  if (RESULTADO.test(titulo)) return [];
  const hoyIso = ctx.hoy.toISOString().slice(0, 10);
  const meta = html.match(/(?:article:published_time|datePublished)["']?\s*(?:content=|:)\s*["']([0-9]{4}-[0-9]{2}-[0-9]{2})/i)?.[1]
    ?? d.querySelector('time[datetime]')?.getAttribute('datetime')?.slice(0, 10) ?? null;
  const publicada = fechaPublicacion(cuerpo) ?? meta;
  let evento = fechaDelEvento(titulo, cuerpo.replace(publicada ? /\d{1,2}\s+de\s+[a-zé]+\s+de\s+\d{4}\s*-\s*\d{1,2}:\d{2}[^\n]*/i : /$^/, ''), ctx.hoy);
  // un evento "29 de abril" sin año, publicado en diciembre, es del año siguiente
  if (evento && publicada && evento < publicada) evento = evento.replace(/^\d{4}/, String(Number(evento.slice(0, 4)) + 1));
  if (evento && evento.slice(0, 10) < hoyIso) return [];
  // sin fecha del evento: solo si la nota es reciente (y si tampoco se sabe cuándo se publicó, se descarta)
  if (!evento && (!publicada || (ctx.hoy.getTime() - new Date(publicada).getTime()) > 45 * 864e5)) return [];

  const tipoGeneral = /veh[ií]culo|auto|camionet/i.test(titulo) ? 'vehiculo' : /inmueble|predio|terreno|casa|departamento/i.test(titulo) ? 'terreno' : 'otro';
  // si el anuncio nombra varias regiones ("Lima, Junín y Arequipa") no lo pegamos a una sola
  const regiones = DEPARTAMENTOS.filter((d) => new RegExp(`(^|[^A-Z])${d}([^A-Z]|$)`).test(sinTildes(titulo).toUpperCase()));
  const aviso: RemateNuevo = {
    fuente_id: fuente, clave_externa: notaId, titulo, tipo_bien: tipoGeneral,
    ...(regiones.length > 1 ? { departamento: null, provincia: null, distrito: null, direccion: `Varias regiones: ${regiones.join(', ')}` } : {}),
    fecha_remate: evento, entidad, url_fuente: url, confianza: 0.6, revisado: true, texto_original: cuerpo.slice(0, 4000),
    imagen_url: fotoDePagina(html, url),
  };
  // con IA, además, cada bien con precio y descripción concreta
  const { bienes, metodo } = await extraerBienes(`${titulo}\n${cuerpo}`, ctx.ai);
  const concretos = metodo === 'ia'
    ? bienes.filter((b) => (b.precio_base ?? 0) >= 500 && b.titulo.split(/\s+/).length >= 3)
    : [];
  return [aviso, ...concretos.map((b, i) => ({
    ...b, fuente_id: fuente, clave_externa: `${notaId}-${i}`, entidad: b.entidad ?? entidad,
    fecha_remate: b.fecha_remate ?? evento, url_fuente: url, imagen_url: fotoDePagina(html, url),
  }))];
}

export const pronabi = recolectorGobPe({
  id: 'pronabi', entidad: 'PRONABI – MINJUSDH',
  listados: ['https://www.gob.pe/institucion/minjus/noticias', 'https://www.gob.pe/institucion/pronabi/noticias'],
  palabras: /pronabi.*subast|subast.*(incautad|decomisad|pronabi)/i,
});

export const indecopi = recolectorGobPe({
  id: 'indecopi', entidad: 'Indecopi – Ejecución coactiva',
  listados: ['https://www.gob.pe/institucion/indecopi/noticias'],
});

export const sbn = recolectorGobPe({
  id: 'sbn', entidad: 'Superintendencia Nacional de Bienes Estatales',
  listados: ['https://www.gob.pe/institucion/sbn/noticias'],
});

/** Otras entidades que anuncian subastas en gob.pe: terrenos de Lima, carreteras, empresas del Estado. */
export const estadoOtros = recolectorGobPe({
  id: 'estado_otros', entidad: 'Entidades del Estado', maxNotas: 30,
  listados: [
    'https://www.gob.pe/institucion/emilima/noticias',
    'https://www.gob.pe/institucion/serpar/noticias',
    'https://www.gob.pe/institucion/munlima/noticias',
    'https://www.gob.pe/institucion/pvn/noticias',
    'https://www.gob.pe/institucion/sunat/noticias',
    'https://www.gob.pe/institucion/essalud/noticias',
    'https://www.gob.pe/institucion/mindef/noticias',
    'https://www.gob.pe/institucion/mininter/noticias',
    'https://www.gob.pe/institucion/satt/noticias',
    'https://www.gob.pe/institucion/satlima/noticias',
    'https://www.gob.pe/institucion/sat-piura/noticias',
    'https://www.gob.pe/institucion/satch/noticias',
    'https://www.gob.pe/institucion/sat-ica/noticias',
    'https://www.gob.pe/institucion/sathuancayo/noticias',
    'https://www.gob.pe/institucion/satcajamarca/noticias',
    'https://www.gob.pe/institucion/sat-huamanga/noticias',
    'https://www.gob.pe/institucion/pnp/noticias',
    'https://www.gob.pe/institucion/ejercito/noticias',
    'https://www.gob.pe/institucion/marina/noticias',
    'https://www.gob.pe/institucion/fap/noticias',
    'https://www.gob.pe/institucion/petroperu/noticias',
    'https://www.gob.pe/institucion/electroperu/noticias',
    'https://www.gob.pe/institucion/sedapal/noticias',
    'https://www.gob.pe/institucion/enapu/noticias',
    'https://www.gob.pe/institucion/corpac/noticias',
    'https://www.gob.pe/institucion/bn/noticias',
    'https://www.gob.pe/institucion/agrobanco/noticias',
    'https://www.gob.pe/institucion/mtc/noticias',
    'https://www.gob.pe/institucion/provias-descentralizado/noticias',
    'https://www.gob.pe/institucion/minem/noticias',
    'https://www.gob.pe/institucion/sbs/noticias',
    'https://www.gob.pe/institucion/midagri/noticias',
    'https://www.gob.pe/institucion/minsa/noticias',
    'https://www.gob.pe/institucion/minedu/noticias',
    'https://www.gob.pe/institucion/produce/noticias',
    'https://www.gob.pe/institucion/senasa/noticias',
    'https://www.gob.pe/institucion/sunarp/noticias',
    'https://www.gob.pe/institucion/osinergmin/noticias',
    'https://www.gob.pe/institucion/cofopri/noticias',
    'https://www.gob.pe/institucion/fonafe/noticias',
    'https://www.gob.pe/institucion/devida/noticias',
    'https://www.gob.pe/institucion/indeci/noticias',
    'https://www.gob.pe/institucion/inpe/noticias',
    'https://www.gob.pe/institucion/mpfn/noticias',
    'https://www.gob.pe/institucion/pj/noticias',
    'https://www.gob.pe/institucion/munipiura/noticias',
    'https://www.gob.pe/institucion/municallao/noticias',
    'https://www.gob.pe/institucion/munitrujillo/noticias',
    'https://www.gob.pe/institucion/muniarequipa/noticias',
    'https://www.gob.pe/institucion/municusco/noticias',
    'https://www.gob.pe/institucion/munichiclayo/noticias',
  ],
  palabras: /subast|remat/i,
});
