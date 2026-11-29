import { absoluta, doc, textoDe } from '../core/html';
import { extraerBienes } from '../core/extraer';
import { limpiar, parseFecha } from '../core/normalize';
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
      for (const url of opts.listados) {
        const html = await ctx.fetchText(url);
        for (const n of notasDeListado(html, url, palabras)) notas.set(n.id, n.url);
      }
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

export async function bienesDeNota(
  html: string, notaId: string, url: string, fuente: string, entidad: string, ctx: Ctx,
): Promise<RemateNuevo[]> {
  const d = doc(html);
  const titulo = limpiar(d.querySelector('h1')?.textContent) || 'Subasta pública';
  const cuerpo = textoDe(d.querySelector('article, main, .container') ?? d);
  const fechaEvento = parseFecha(titulo) ?? parseFecha(cuerpo.match(/(?:el|este|pr[oó]ximo)\s+(?:[a-zé]+\s+)?(\d{1,2}\s+de\s+[a-z]+(?:\s+de(?:l)?\s+\d{4})?)/i)?.[1]?.concat(` ${ctx.hoy.getFullYear()}`) ?? '');
  const { bienes, metodo } = await extraerBienes(`${titulo}\n${cuerpo}`, ctx.ai);
  if (metodo === 'ia' && bienes.length) {
    return bienes.map((b, i) => ({
      ...b, fuente_id: fuente, clave_externa: `${notaId}-${i}`, entidad: b.entidad ?? entidad,
      fecha_remate: b.fecha_remate ?? fechaEvento, url_fuente: url,
    }));
  }
  // sin IA: un solo aviso con el evento, para que el usuario lo vea y entre a la nota
  return [{
    fuente_id: fuente, clave_externa: notaId, titulo, tipo_bien: bienes[0]?.tipo_bien ?? 'otro',
    departamento: bienes[0]?.departamento ?? null, fecha_remate: fechaEvento, entidad,
    url_fuente: url, confianza: 0.5, revisado: true, texto_original: cuerpo.slice(0, 4000),
  }];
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
