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
  const texto = textoDe(doc(html));
  const out = new Map<string, RemateNuevo>();
  const patron = /REMATE\s+(SIMPLE|M[ÚU]LTIPLE)\s+([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ .-]{2,40}?)\s+(\d{1,2}\/\d{1,2}\/\d{4})/gi;
  for (const [, tipo, sedeCruda, fechaTxt] of texto.matchAll(patron)) {
    const sede = limpiar(sedeCruda).toUpperCase();
    const fecha = parseFecha(fechaTxt);
    // el carrusel repite tarjetas: misma sede + fecha + tipo cuenta como una
    const clave = idEstable(tipo.toUpperCase(), sede, fechaTxt);
    if (out.has(clave)) continue;
    const ub = detectarUbicacion(sede);
    out.set(clave, {
      fuente_id: 'remaju',
      clave_externa: clave,
      titulo: `Remate judicial ${tipo.toLowerCase()} – ${sede}`,
      tipo_bien: 'otro',
      departamento: ub.departamento,
      fecha_limite_inscripcion: fecha,
      modalidad: 'Electrónico (REMAJU)',
      entidad: `Corte Superior de Justicia – ${sede}`,
      url_fuente: INDEX,
      confianza: 0.6,
      revisado: true,
    });
  }
  return [...out.values()];
}
