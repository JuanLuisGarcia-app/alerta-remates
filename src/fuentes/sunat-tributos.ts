import { absoluta, doc, paresEtiquetaValor, valor } from '../core/html';
import { detectarConvocatoria, limpiar, parseFecha, parsePrecio } from '../core/normalize';
import type { Ctx, Recolector, RemateNuevo } from '../core/types';

const BASE = 'https://rematestributarios.sunat.gob.pe';
const MAX_PAGINAS = 8;

/**
 * SUNAT – remates de tributos internos (Drupal).
 * Listado: /por-fecha?page=N   Detalle: /node/{id}
 */
export const sunatTributos: Recolector = {
  id: 'sunat_tributos',
  nivel: 'facil',
  async recolectar(ctx: Ctx) {
    const nodos = new Set<string>();
    for (let p = 0; p < MAX_PAGINAS; p++) {
      const html = await ctx.fetchText(`${BASE}/por-fecha${p ? `?page=${p}` : ''}`);
      const antes = nodos.size;
      for (const id of enlacesNodo(html)) nodos.add(id);
      if (nodos.size === antes) break; // no hay más páginas
    }
    ctx.log(`sunat_tributos: ${nodos.size} remates en el listado`);
    const out: RemateNuevo[] = [];
    for (const id of nodos) {
      try {
        out.push(parseDetalle(await ctx.fetchText(`${BASE}/node/${id}`), id));
      } catch (e) {
        ctx.log(`sunat_tributos: no se pudo leer node/${id}: ${(e as Error).message}`);
      }
    }
    return out;
  },
};

export function enlacesNodo(html: string): string[] {
  const ids = new Set<string>();
  for (const m of html.matchAll(/href=["'](?:https?:\/\/rematestributarios\.sunat\.gob\.pe)?\/node\/(\d+)["']/g)) ids.add(m[1]);
  return [...ids];
}

export function parseDetalle(html: string, id: string): RemateNuevo {
  const d = doc(html);
  const pares = paresEtiquetaValor(d);
  const titulo = limpiar(d.querySelector('h1')?.textContent) || valor(pares, 'título', 'titulo') || `Remate SUNAT ${id}`;
  const base = parsePrecio(valor(pares, 'precio base'));
  const tas = parsePrecio(valor(pares, 'precio de tasación', 'tasacion'));
  const pdf = [...d.querySelectorAll('a[href$=".pdf"]')].map((a) => a.getAttribute('href') ?? '')
    .find((h) => !/condiciones/i.test(h));
  const categoria = valor(pares, 'categoria', 'categorías') ?? '';
  return {
    fuente_id: 'sunat_tributos',
    clave_externa: id,
    titulo,
    direccion: titulo,
    tipo_bien: /veh[ií]culo/i.test(categoria) ? 'vehiculo' : /mercader/i.test(categoria) ? 'mercaderia' : undefined,
    departamento: (valor(pares, 'dependencia') ?? '').toUpperCase() || null,
    precio_base: base.valor,
    precio_tasacion: tas.valor,
    moneda: base.moneda,
    convocatoria: detectarConvocatoria(valor(pares, 'número de remate', 'numero de remate') ?? ''),
    fecha_remate: parseFecha(valor(pares, 'fecha')),
    modalidad: valor(pares, 'sistema de remate'),
    entidad: `SUNAT – ${valor(pares, 'dependencia') ?? ''}`.trim(),
    expediente: valor(pares, 'expediente coactivo'),
    gravamenes: valor(pares, 'gravámenes', 'gravamenes'),
    url_fuente: `${BASE}/node/${id}`,
    url_documento: pdf ? absoluta(BASE, pdf) : null,
  };
}
