import { extraerBienes } from '../core/extraer';
import { detectarArea, detectarTipo, detectarUbicacion, idEstable, limpiar, parsePrecio } from '../core/normalize';
import { textoPdf } from '../core/pdf';
import type { Ctx, Recolector, RemateNuevo, TipoBien } from '../core/types';

export interface CatalogoPdf {
  url: string;
  tipo?: TipoBien;          // si el catálogo es solo de casas, terrenos, etc.
  zona?: 'LIMA' | 'PROVINCIA';
}

/**
 * Catálogos de inmuebles adjudicados en PDF (bancos y cajas).
 * Con IA se lee página por página; sin IA se corta por códigos de inmueble.
 */
export function recolectorCatalogos(opts: {
  id: string; entidad: string; catalogos: CatalogoPdf[]; patronCodigo?: RegExp;
}): Recolector {
  return {
    id: opts.id,
    nivel: 'medio',
    async recolectar(ctx: Ctx) {
      const out: RemateNuevo[] = [];
      for (const cat of opts.catalogos) {
        let paginas: string[];
        try {
          paginas = await textoPdf(await ctx.fetchBytes(cat.url), ctx.ai);
        } catch (e) {
          ctx.log(`${opts.id}: no se pudo leer ${cat.url}: ${(e as Error).message}`);
          continue;
        }
        const items = ctx.ai
          ? await porIa(paginas, cat, opts, ctx)
          : paginas.flatMap((p) => porCodigos(p, cat, opts));
        out.push(...items);
      }
      ctx.log(`${opts.id}: ${out.length} inmuebles en catálogos`);
      return out;
    },
  };
}

const CODIGO_BBVA = /\b([A-Z]{2}-\d{2,5}-\d[\dA-Z]*(?:-[A-Z0-9]+)*)\b/g;

export async function porIa(paginas: string[], cat: CatalogoPdf, opts: { id: string; entidad: string }, ctx: Ctx) {
  const out: RemateNuevo[] = [];
  for (const [n, pag] of paginas.entries()) {
    if (pag.trim().length < 40) continue;
    const { bienes } = await extraerBienes(`Catálogo de inmuebles adjudicados de ${opts.entidad} (venta directa).\n${pag}`, ctx.ai);
    for (const [i, b] of bienes.entries()) {
      const codigo = pag.match(CODIGO_BBVA)?.[i];
      out.push({
        ...b, fuente_id: opts.id, clave_externa: codigo ?? idEstable(cat.url, String(n), b.titulo),
        tipo_bien: cat.tipo ?? b.tipo_bien, entidad: opts.entidad, modalidad: 'Venta directa',
        url_documento: cat.url, url_fuente: cat.url, confianza: 0.8, revisado: true,
      });
    }
  }
  return out;
}

/** Sin IA: cada código de inmueble abre un bloque hasta el siguiente código. */
export function porCodigos(pagina: string, cat: CatalogoPdf, opts: { id: string; entidad: string; patronCodigo?: RegExp }): RemateNuevo[] {
  const patron = new RegExp((opts.patronCodigo ?? CODIGO_BBVA).source, 'g');
  const texto = limpiar(pagina);
  const marcas = [...texto.matchAll(patron)];
  if (!marcas.length) return [];
  const out: RemateNuevo[] = [];
  for (const [i, m] of marcas.entries()) {
    // En los catálogos el código cierra la ficha del inmueble; justo después
    // suele venir su área ("Área Terreno: 180 m2"), que también es de esta ficha.
    let inicio = i === 0 ? 0 : (marcas[i - 1].index! + marcas[i - 1][0].length);
    const colaPrevia = texto.slice(inicio).match(/^\s*[ÁA]rea[^:]*?:?\s*[\d.,]+\s*m2/i);
    if (i > 0 && colaPrevia) inicio += colaPrevia[0].length;
    const finCodigo = m.index! + m[0].length;
    const cola = texto.slice(finCodigo).match(/^\s*[ÁA]rea[^:]*?:?\s*[\d.,]+\s*m2/i);
    const bloque = texto.slice(inicio, finCodigo + (cola ? cola[0].length : 0));
    const precios = [...bloque.matchAll(/(S\/\.?|USD|US\$)\s?([\d.,]{4,})/g)]
      .map((p) => ({ ...parsePrecio(`${p[1]} ${p[2]}`) }))
      .filter((p) => p.valor && p.valor > 1000);
    // con promoción u oferta vale el menor; si no, el único precio
    const precio = precios.length ? precios.reduce((a, b) => (b.valor! < a.valor! ? b : a)) : null;
    const tipo = cat.tipo ?? detectarTipo(bloque);
    const ub = detectarUbicacion(bloque);
    const lugar = bloque.match(/([A-ZÁÉÍÓÚÑ ]{4,40})\s*-\s*([A-ZÁÉÍÓÚÑ ]{4,40})/);
    out.push({
      fuente_id: opts.id,
      clave_externa: m[1],
      titulo: `${etiquetaTipo(tipo)} ${lugar ? `en ${limpiar(lugar[1])}` : ''} (${m[1]})`.replace(/\s+/g, ' '),
      tipo_bien: tipo,
      departamento: ub.departamento ?? (cat.zona === 'LIMA' ? 'LIMA' : null),
      distrito: ub.distrito ?? (lugar ? limpiar(lugar[1]) : null),
      provincia: ub.provincia ?? (lugar ? limpiar(lugar[2]) : null),
      direccion: bloque.match(/((?:Av\.?|Avenida|Jr\.?|Jir[oó]n|Calle|Psje\.?|Pasaje|Mz\.?|Urb\.?|Carretera)[^:]{5,120}?)(?=\s(?:Área|Contáct|www|S\/|USD|\d+\s+BAÑ)|$)/i)?.[1] ?? null,
      area_m2: detectarArea(bloque),
      precio_base: precio?.valor ?? null,
      moneda: precio?.moneda ?? 'PEN',
      modalidad: 'Venta directa',
      entidad: opts.entidad,
      url_fuente: cat.url,
      url_documento: cat.url,
      confianza: 0.7,
      revisado: true,
      texto_original: bloque.slice(0, 1500),
    });
  }
  return out;
}

const etiquetaTipo = (t: TipoBien) => ({
  casa: 'Casa', departamento: 'Departamento', terreno: 'Terreno', local: 'Local comercial', oficina: 'Oficina',
  estacionamiento: 'Estacionamiento', deposito: 'Depósito', vehiculo: 'Vehículo', maquinaria: 'Maquinaria',
  mercaderia: 'Mercadería', otro: 'Inmueble',
}[t]);

const BBVA = 'https://www.bbva.pe/content/dam/public-web/peru/documents/personas/irbsa/';
export const CATALOGOS_BBVA: CatalogoPdf[] = [
    { url: `${BBVA}IRBSA_Lima_CASAS.pdf`, tipo: 'casa', zona: 'LIMA' },
    { url: `${BBVA}IRBSA_Provincia_CASAS.pdf`, tipo: 'casa', zona: 'PROVINCIA' },
    { url: `${BBVA}IRBSA_Lima_DEPARTAMENTOS.pdf`, tipo: 'departamento', zona: 'LIMA' },
    { url: `${BBVA}IRBSA_Provincia_DEPARTAMENTOS.pdf`, tipo: 'departamento', zona: 'PROVINCIA' },
    { url: `${BBVA}IRBSA_Lima_oficinas.pdf`, tipo: 'oficina', zona: 'LIMA' },
    { url: `${BBVA}IRBSA_Provincia_OFICINAS.pdf`, tipo: 'oficina', zona: 'PROVINCIA' },
    { url: `${BBVA}IRBSA_Lima_LOCALES.pdf`, tipo: 'local', zona: 'LIMA' },
    { url: `${BBVA}IRBSA_Provincia_LOCALES.pdf`, tipo: 'local', zona: 'PROVINCIA' },
    { url: `${BBVA}IRBSA_Lima_TERRENOS.pdf`, tipo: 'terreno', zona: 'LIMA' },
    { url: `${BBVA}IRBSA_Provincia_TERRENOS.pdf`, tipo: 'terreno', zona: 'PROVINCIA' },
    { url: `${BBVA}IRBSA_Provincia_OTROS.pdf`, zona: 'PROVINCIA' },
];
export const ENTIDAD_BBVA = 'BBVA – Inmuebles y Recuperaciones (IRBSA)';
export const bbva = recolectorCatalogos({ id: 'bbva', entidad: ENTIDAD_BBVA, catalogos: CATALOGOS_BBVA });

/**
 * Otros bancos y cajas: se cargan desde la base (tabla fuentes_config) para poder
 * agregar catálogos nuevos sin tocar código. Ver /api/admin/catalogos.
 */
export function bancosOtros(catalogos: (CatalogoPdf & { entidad: string })[]): Recolector[] {
  const porEntidad = new Map<string, CatalogoPdf[]>();
  for (const c of catalogos) porEntidad.set(c.entidad, [...(porEntidad.get(c.entidad) ?? []), c]);
  return [...porEntidad].map(([entidad, cats]) => recolectorCatalogos({ id: 'bancos_otros', entidad, catalogos: cats }));
}
