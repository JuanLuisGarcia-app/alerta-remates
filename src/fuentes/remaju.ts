import { doc, textoDe } from '../core/html';
import { detectarUbicacion, idEstable, limpiar, parseFecha } from '../core/normalize';
import type { Ctx, Recolector, RemateNuevo } from '../core/types';

const INDEX = 'https://remaju.pj.gob.pe/remaju/index.xhtml';

/**
 * Poder Judicial – REMAJU (JSF/PrimeFaces).
 * La portada pública muestra los remates con último día de inscripción próximo:
 * tipo (simple/múltiple), sede y fecha. El detalle completo (expediente, tasación,
 * precio base) está detrás de la búsqueda JSF; esos datos los completa el aviso
 * de El Peruano, que la ley obliga a publicar (sección "Remates Judiciales").
 */
export const remaju: Recolector = {
  id: 'remaju',
  nivel: 'facil',
  async recolectar(ctx: Ctx) {
    const html = await ctx.fetchText(INDEX);
    const lista = parsePortada(html);
    ctx.log(`remaju: ${lista.length} remates en portada`);
    return lista;
  },
};

export function parsePortada(html: string): RemateNuevo[] {
  const out = new Map<string, RemateNuevo>();
  // 1) Tarjetas del carrusel (PrimeFaces): cada una trae sede, fecha y los ids de convocatoria y remate
  const d = doc(html);
  for (const tarjeta of d.querySelectorAll('.remate-slider')) {
    const txt = limpiar(textoDe(tarjeta));
    const tipo = txt.match(/REMATE\s+(SIMPLE|M[ÚU]LTIPLE)/i)?.[1];
    const fechaTxt = txt.match(/\d{1,2}\/\d{1,2}\/\d{4}/)?.[0];
    const sede = [...tarjeta.querySelectorAll('.titulo')].map((t) => limpiar(t.textContent)).find((t) => t && !/REMATE/i.test(t));
    const onclick = tarjeta.querySelector('button[onclick]')?.getAttribute('onclick') ?? '';
    const param = (n: string) => onclick.match(new RegExp(`name:(?:&quot;|")${n}(?:&quot;|"),value:(?:&quot;|")(\\d+)`))?.[1];
    const remate = param('remate');
    if (!tipo || !fechaTxt || !sede) continue;
    const clave = remate ? `remate-${remate}` : idEstable(tipo.toUpperCase(), sede, fechaTxt);
    if (out.has(clave)) continue;
    out.set(clave, ficha(clave, tipo, sede.toUpperCase(), fechaTxt, param('convocatoria')));
  }
  if (out.size) return [...out.values()];

  // 2) Respaldo: texto plano "REMATE SIMPLE IQUITOS 02/12/2026"
  const texto = textoDe(d);
  const patron = /REMATE\s+(SIMPLE|M[ÚU]LTIPLE)\s+([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ .-]{2,40}?)\s+(\d{1,2}\/\d{1,2}\/\d{4})/gi;
  for (const [, tipo, sedeCruda, fechaTxt] of texto.matchAll(patron)) {
    const sede = limpiar(sedeCruda).toUpperCase();
    // el carrusel repite tarjetas: misma sede + fecha + tipo cuenta como una
    const clave = idEstable(tipo.toUpperCase(), sede, fechaTxt);
    if (!out.has(clave)) out.set(clave, ficha(clave, tipo, sede, fechaTxt));
  }
  return [...out.values()];
}

function ficha(clave: string, tipo: string, sede: string, fechaTxt: string, convocatoria?: string): RemateNuevo {
  const ub = detectarUbicacion(sede);
  return {
    fuente_id: 'remaju',
    clave_externa: clave,
    titulo: `Remate judicial de inmueble (${tipo.toLowerCase()}) – ${sede}`,
    tipo_bien: 'otro',
    departamento: ub.departamento,
    fecha_limite_inscripcion: parseFecha(fechaTxt),
    modalidad: 'Electrónico (REMAJU)',
    entidad: `Corte Superior de Justicia – ${sede}`,
    expediente: convocatoria ? `Convocatoria REMAJU ${convocatoria}` : null,
    url_fuente: INDEX,
    confianza: 0.6,
    revisado: true,
  };
}
