import { absoluta, doc, textoDe } from '../core/html';
import { idEstable, limpiar, parseFecha, parsePrecio } from '../core/normalize';
import type { Ctx, Recolector, RemateNuevo } from '../core/types';

const INICIO = 'https://www.rematedeaduanas.com/ol-ad-rmweb/RMInicio';

/**
 * SUNAT – portal de remates de Aduanas (lotes en línea).
 * Se buscan tarjetas o filas que traigan "Lote" y un monto; el formato de este
 * portal cambia seguido, así que el lector es tolerante y avisa si no encuentra nada.
 */
export const sunatAduanas: Recolector = {
  id: 'sunat_aduanas',
  nivel: 'facil',
  async recolectar(ctx: Ctx) {
    const html = await ctx.fetchText(INICIO);
    const lotes = parseLotes(html, INICIO);
    if (!lotes.length) throw new Error('no se encontraron lotes: revisar si el portal cambió de formato');
    ctx.log(`sunat_aduanas: ${lotes.length} lotes`);
    return lotes;
  },
};

export function parseLotes(html: string, base: string): RemateNuevo[] {
  const d = doc(html);
  const out = new Map<string, RemateNuevo>();
  const candidatos = [...d.querySelectorAll('tr, li, article, .card, .lote, div')]
    .filter((el) => /lote/i.test(el.textContent ?? '') && /S\/|US\$|\d+[.,]\d{2}/.test(el.textContent ?? '') && (el.textContent ?? '').length < 900);
  for (const el of candidatos) {
    // nos quedamos con el elemento más chico que contiene el lote
    if ([...el.querySelectorAll('*')].some((h) => candidatos.includes(h))) continue;
    const txt = limpiar(textoDe(el));
    const num = txt.match(/lote\s*(?:n[°º.]?\s*)?([\w-]+)/i)?.[1];
    const precio = txt.match(/(?:precio\s*base|oferta\s*m[ií]nima|base|S\/)\s*:?\s*((?:S\/\.?\s?)?[\d.,]+)/i)?.[1];
    const cierre = txt.match(/cierre[^0-9]{0,20}(\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2})?)/i)?.[1];
    const a = el.querySelector('a[href]');
    const clave = num ?? idEstable(txt.slice(0, 120));
    out.set(clave, {
      fuente_id: 'sunat_aduanas',
      clave_externa: clave,
      titulo: txt.replace(/\s*(precio|base|cierre).*/i, '').slice(0, 160) || `Lote ${clave}`,
      precio_base: precio ? parsePrecio(precio).valor : null,
      fecha_remate: cierre ? parseFecha(cierre) : null,
      modalidad: 'Subasta en línea (puja)',
      entidad: 'SUNAT – Aduanas',
      url_fuente: a ? absoluta(base, a.getAttribute('href') ?? '') : base,
      texto_original: txt,
    });
  }
  return [...out.values()];
}
