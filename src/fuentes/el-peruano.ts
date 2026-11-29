import { extraerBienes } from '../core/extraer';
import { idEstable, limpiar } from '../core/normalize';
import { textoPdf } from '../core/pdf';
import type { Ctx, Recolector, RemateNuevo } from '../core/types';

/**
 * El Peruano – Boletín Oficial. Cada día trae la sección "Remates Judiciales"
 * y avisos de remates extrajudiciales (martilleros, garantías mobiliarias,
 * entidades públicas). Cada aviso termina con su código de publicación
 * (ej. 002-2526252-1), que usamos para cortar el boletín en avisos.
 */
export const PORTADAS_BOLETIN = [
  'https://busquedas.elperuano.pe/boletin-oficial/',
  'https://diariooficial.elperuano.pe/BoletinOficial',
];

export const elPeruano: Recolector = {
  id: 'el_peruano',
  nivel: 'medio',
  async recolectar(ctx: Ctx) {
    const url = await urlBoletinDelDia(ctx);
    if (!url) throw new Error('no se encontró el boletín del día: revisar las portadas configuradas');
    const paginas = await textoPdf(await ctx.fetchBytes(url), ctx.ai);
    const avisos = avisosDeRemate(paginas.join('\n'));
    ctx.log(`el_peruano: ${avisos.length} avisos de remate en ${url}`);
    const out: RemateNuevo[] = [];
    for (const a of avisos) {
      const { bienes } = await extraerBienes(a.texto, ctx.ai);
      bienes.forEach((b, i) => out.push({
        ...b, fuente_id: 'el_peruano', clave_externa: `${a.codigo}-${i}`,
        url_fuente: url, url_documento: url,
        modalidad: b.modalidad ?? (a.judicial ? 'Judicial' : 'Extrajudicial'),
      }));
    }
    return out;
  },
};

export function fechaBoletin(hoy: Date): string {
  const lima = new Date(hoy.getTime() - 5 * 3600 * 1000);
  return lima.toISOString().slice(0, 10).replace(/-/g, '');
}

/** Busca en las portadas el enlace al PDF "BOyyyymmdd.pdf" del día. */
export async function urlBoletinDelDia(ctx: Ctx): Promise<string | null> {
  const ymd = fechaBoletin(ctx.hoy);
  for (const portada of PORTADAS_BOLETIN) {
    try {
      const html = await ctx.fetchText(portada);
      const m = html.match(new RegExp(`(https?://[^"'\\s]+|/api/archivo/file/[^"'\\s]+)BO${ymd}\\.pdf`, 'i'));
      if (m) return new URL(m[0], portada).toString();
    } catch { /* probamos la siguiente */ }
  }
  return null;
}

const CODIGO_AVISO = /\b(\d{3}-\d{7}-\d)\b/g;
const ES_REMATE = /remate|subasta|martillero|adjudicaci[oó]n en pago|venta extrajudicial/i;
const NO_ES = /edicto matrimonial|sucesi[oó]n intestada|prescripci[oó]n adquisitiva|convocatoria a junta|disoluci[oó]n y liquidaci[oó]n/i;

/** Corta el boletín en avisos y se queda con los que son remates. */
export function avisosDeRemate(texto: string): { codigo: string; texto: string; judicial: boolean }[] {
  const t = texto.replace(/\r/g, '');
  const iniJud = t.search(/REMATES\s+JUDICIALES/i);
  const out: { codigo: string; texto: string; judicial: boolean }[] = [];
  let desde = 0;
  for (const m of t.matchAll(CODIGO_AVISO)) {
    const hasta = m.index! + m[0].length;
    const bloque = limpiar(t.slice(desde, m.index));
    desde = hasta;
    if (bloque.length < 80 || bloque.length > 9000) continue;
    if (!ES_REMATE.test(bloque) || NO_ES.test(bloque.slice(0, 300))) continue;
    out.push({ codigo: m[1], texto: bloque, judicial: iniJud >= 0 && m.index! > iniJud });
  }
  // avisos sin código al final del documento
  const resto = limpiar(t.slice(desde));
  if (resto.length >= 80 && resto.length < 9000 && ES_REMATE.test(resto)) {
    out.push({ codigo: idEstable(resto.slice(0, 200)), texto: resto, judicial: iniJud >= 0 });
  }
  return out;
}
