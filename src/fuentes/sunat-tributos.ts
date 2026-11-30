import { absoluta, fotoDePagina, doc, paresEtiquetaValor, textoDe, valor } from '../core/html';
import { detectarConvocatoria, detectarTipo, limpiar, parseFecha, parsePrecio, sinTildes } from '../core/normalize';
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
  // Primero por estructura (Drupal); si la página no la trae, por etiquetas en el texto
  const h1 = limpiar(d.querySelector('h1')?.textContent);
  const texto = limpiar(textoDe(doc(html)));
  // las etiquetas se buscan después del título, para no confundirlas con el menú ("Remates por fecha")
  const desde = h1 ? Math.max(0, texto.indexOf(h1)) : 0;
  const pares = { ...porEtiquetasEnTexto(texto.slice(desde + h1.length)), ...paresEtiquetaValor(d) };
  const titulo = h1 || valor(pares, 'título', 'titulo') || `Remate SUNAT ${id}`;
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
    // la categoría de SUNAT es amplia ("Mercadería variada" incluye tractores): manda el título si dice algo
    tipo_bien: detectarTipo(titulo) !== 'otro' ? undefined : /veh[ií]culo/i.test(categoria) ? 'vehiculo' : /mercader/i.test(categoria) ? 'mercaderia' : undefined,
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
    imagen_url: fotoDePagina(html, BASE),
  };
}

/** Etiquetas que usa la ficha de SUNAT, en el orden en que suelen aparecer. */
const ETIQUETAS = [
  'Categorias', 'Categorías', 'Dependencia', 'fecha', 'Precio Base', '¿Incluye IGV?', 'Vistas', 'Datos del ítem ofertado',
  'Precio de Tasación', 'Número de remate', 'Local del Remate', 'Datos del encargado', 'Sistema de remate', 'Modalidad',
  'Pago', 'Condición del bien', 'Datos del embargo', 'Contribuyente deudor coactivo', 'Número de RUC', 'Ejecutor Coactivo',
  'Auxiliar Coactivo', 'Expediente Coactivo', 'Gravámenes', 'Exhibición de los ítems en remate', 'Encargados del remate',
  'Carga de documentos', 'Información adicional', 'Comisión del martillero', 'Base Legal', 'Contacto',
];

/** Corta el texto de la ficha en pares etiqueta → valor usando las etiquetas conocidas. */
export function porEtiquetasEnTexto(texto: string): Record<string, string> {
  const plano = limpiar(texto);
  const comparable = sinTildes(plano).toLowerCase();
  const marcas: { etiqueta: string; ini: number; fin: number }[] = [];
  for (const e of ETIQUETAS) {
    const buscada = sinTildes(e).toLowerCase();
    const re = new RegExp(`(^|[^a-z])${buscada.replace(/[?¿]/g, '\\$&')}\\s*:?`, 'g');
    const m = re.exec(comparable);
    if (m) marcas.push({ etiqueta: e.toLowerCase(), ini: m.index + m[1].length, fin: m.index + m[0].length });
  }
  marcas.sort((a, b) => a.ini - b.ini);
  const out: Record<string, string> = {};
  marcas.forEach((m, i) => {
    const valorTxt = limpiar(plano.slice(m.fin, marcas[i + 1]?.ini ?? Math.min(plano.length, m.fin + 300)));
    if (valorTxt && !(m.etiqueta in out)) out[m.etiqueta] = valorTxt.slice(0, 300);
  });
  return out;
}
