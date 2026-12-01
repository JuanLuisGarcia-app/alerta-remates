import { detectarTipo, limpiar } from '../core/normalize';
import type { Ctx, Recolector, RemateNuevo } from '../core/types';

export const ADUANAS_BASE = 'https://www.rematedeaduanas.com/ol-ad-rmweb/';
export const ADUANAS_INICIO = `${ADUANAS_BASE}RMInicio`;

/** Intendencias de aduana (código de jurisdicción → ciudad, departamento). */
const JURISDICCION: Record<string, [string, string]> = {
  '019': ['Tumbes', 'TUMBES'], '028': ['Talara', 'PIURA'], '046': ['Paita', 'PIURA'], '055': ['Chiclayo', 'LAMBAYEQUE'],
  '082': ['Salaverry', 'LA LIBERTAD'], '091': ['Chimbote', 'ANCASH'], '118': ['Callao (marítima)', 'CALLAO'], '127': ['Pisco', 'ICA'],
  '145': ['Mollendo', 'AREQUIPA'], '154': ['Arequipa', 'AREQUIPA'], '163': ['Ilo', 'MOQUEGUA'], '172': ['Tacna', 'TACNA'],
  '181': ['Puno', 'PUNO'], '190': ['Cusco', 'CUSCO'], '217': ['Pucallpa', 'UCAYALI'], '226': ['Iquitos', 'LORETO'],
  '235': ['Callao (aérea y postal)', 'CALLAO'], '244': ['Lima (postal)', 'LIMA'], '262': ['Desaguadero', 'PUNO'],
  '271': ['Tarapoto', 'SAN MARTIN'], '280': ['Puerto Maldonado', 'MADRE DE DIOS'], '299': ['La Tina', 'PIURA'],
};

/**
 * SUNAT – Remate de Aduanas (subasta virtual). Cada lote aparece como
 * GoProducto(año, "jurisdicción", "código") con su nombre, precio base y tiempo restante.
 * El sitio solo responde desde Perú: lo lee el robot de Perú.
 */
export function parseListadoAduanas(html: string, ahora = new Date()): RemateNuevo[] {
  const out = new Map<string, RemateNuevo>();
  // portada: GoProducto(2026, "118", "000332"); categorías: GoProducto("2026","118","000296","")
  const re = /GoProducto\(\s*["']?(\d{4})["']?\s*,\s*["'](\d+)["']\s*,\s*["'](\d+)["'](?:\s*,\s*["'][^"']*["'])?\s*\)['"]?\s*>\s*([^<]{3,200})</g;
  const marcas = [...html.matchAll(re)];
  for (const [i, m] of marcas.entries()) {
    const [, ano, jur, cod, nombreCrudo] = m;
    const clave = `${jur}-${ano}-${cod}`;
    if (out.has(clave)) continue;
    const fin = marcas.slice(i + 1).find((x) => `${x[2]}-${x[1]}-${x[3]}` !== clave)?.index ?? html.length;
    const tramo = limpiar(html.slice(m.index, Math.min(fin, m.index! + 4000)).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')).replace(/\s+/g, ' ');
    const nombre = limpiar(nombreCrudo).replace(/\.\.\.$/, '');
    // en las tablas de categoría: "PRODUCTO 3467 0 30/11/2026" (precio en dólares, ofertas, fecha final)
    const fila = tramo.match(new RegExp(`${nombre.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^0-9]*?([\\d,.]+)\\s+(\\d+)\\s+(\\d{2})/(\\d{2})/(\\d{4})`));
    const usd = Number(tramo.match(/US\$\s*([\d,.]+)/)?.[1]?.replace(/,/g, '')) || (fila ? Number(fila[1].replace(/,/g, '')) : null) || null;
    const soles = Number(tramo.match(/S\/\.?\s*([\d,.]+)/)?.[1]?.replace(/,/g, '')) || null;
    const t = tramo.match(/(\d+)\s*d[ií]as?\s*(\d+)\s*horas?\s*(\d+)\s*min/i);
    const cierre = t ? new Date(ahora.getTime() + ((+t[1] * 24 + +t[2]) * 60 + +t[3]) * 60e3)
      : fila ? new Date(`${fila[5]}-${fila[4]}-${fila[3]}T23:59:00-05:00`) : null;
    const ofertas = tramo.match(/Cantidad de ofertas:?\s*(\d+)/i)?.[1];
    const [ciudad, departamento] = JURISDICCION[jur] ?? [null, null];
    const tipo = detectarTipo(nombre);
    out.set(clave, {
      fuente_id: 'sunat_aduanas', clave_externa: clave,
      titulo: nombre.charAt(0) + nombre.slice(1).toLowerCase(),
      tipo_bien: tipo === 'otro' ? 'mercaderia' : tipo,
      departamento, provincia: null, distrito: null,
      direccion: ciudad ? `Aduana de ${ciudad}` : null,
      precio_base: soles ?? usd, moneda: soles ? 'PEN' : 'USD',
      fecha_remate: cierre ? cierre.toISOString() : null,
      modalidad: 'Subasta virtual de Aduanas', entidad: `SUNAT – Aduanas${ciudad ? ` (${ciudad})` : ''}`,
      url_fuente: ADUANAS_INICIO,
      imagen_url: `${ADUANAS_BASE}Remate?accion=visualizarImagen&stCodClave=${jur}${ano}${cod}`,
      confianza: 0.9, revisado: true,
      texto_original: `${nombre}. ${tramo.slice(0, 600)}${ofertas ? ` (ofertas: ${ofertas})` : ''}`,
    });
  }
  return [...out.values()];
}

/** Códigos de categoría que aparecen en la portada: GoCategoria(1, "006"). */
export function categoriasAduanas(html: string): string[] {
  return [...new Set([...html.matchAll(/GoCategoria\(\s*["']?1["']?\s*,\s*["'](\d{3})["']/g)].map((m) => m[1]))];
}

/** En Cloudflare el sitio no responde (solo desde Perú): queda como recolector del robot. */
export const sunatAduanas: Recolector = {
  id: 'sunat_aduanas', nivel: 'facil',
  async recolectar(ctx: Ctx) { return parseListadoAduanas(await ctx.fetchText(ADUANAS_INICIO)); },
};
