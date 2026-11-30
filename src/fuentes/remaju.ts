import { doc, textoDe } from '../core/html';
import { detectarUbicacion, idEstable, limpiar, parseFecha, parsePrecio, sinTildes } from '../core/normalize';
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
    // el tipo se deduce del título (o de la descripción, cuando llega el detalle)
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

/**
 * Página de detalle de un remate (mostrarDetalleRemate.xhtml). Los datos vienen en
 * pares: <div class="text-bold">Etiqueta</div><div>Valor</div>.
 */
export function parseDetalleRemaju(html: string): Partial<RemateNuevo> & { descripcion?: string } {
  const d = doc(html);
  const pares: Record<string, string> = {};
  for (const et of d.querySelectorAll('.text-bold')) {
    const k = sinTildes(limpiar(et.textContent)).toLowerCase();
    const v = limpiar(et.nextElementSibling?.textContent);
    if (k && v && !(k in pares)) pares[k] = v;
  }
  const campo = (...ks: string[]) => { for (const k of ks) { const c = Object.keys(pares).find((x) => x.startsWith(k)); if (c) return pares[c]; } return null; };
  const tasacion = parsePrecio(campo('tasacion')).valor;
  const base = parsePrecio(campo('precio base')).valor;
  const descripcion = campo('descripcion') ?? undefined;
  const organo = campo('organo jurisdi');
  const distritoJudicial = campo('distrito judicial');
  // REMAJU no muestra el número de convocatoria: se deduce de base / tasación (2/3, −15 %, −15 %)
  let convocatoria: number | null = null;
  if (tasacion && base) {
    const r = base / tasacion;
    convocatoria = Math.abs(r - 2 / 3) < 0.02 ? 1 : Math.abs(r - (2 / 3) * 0.85) < 0.02 ? 2 : Math.abs(r - (2 / 3) * 0.85 * 0.85) < 0.02 ? 3 : null;
  }
  const ub = descripcion ? detectarUbicacion(descripcion) : null;
  return {
    descripcion,
    titulo: descripcion ? descripcion.replace(/^(EL\s+)?INMUEBLE\s+(UBICADO\s+)?EN\s+(EL\s+)?/i, '').slice(0, 160) : undefined,
    direccion: descripcion ?? null,
    precio_tasacion: tasacion,
    precio_base: base,
    convocatoria,
    expediente: campo('expediente'),
    entidad: [organo, distritoJudicial && `Distrito Judicial de ${distritoJudicial}`].filter(Boolean).join(' – ') || null,
    departamento: ub?.departamento ?? null,
    provincia: ub?.provincia ?? null,
    distrito: ub?.distrito ?? null,
    texto_original: descripcion ?? null,
    confianza: 1,
  };
}
