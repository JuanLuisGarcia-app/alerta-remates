import { DEPARTAMENTOS, detectarTipo, detectarUbicacion, limpiar, parsePrecio, sinTildes } from '../core/normalize';
import type { Ctx, Recolector, RemateNuevo, TipoBien } from '../core/types';

/**
 * Grupo Ordesa: asesor de inmuebles adjudicados de varios bancos (BBVA y otros).
 * Su web es WordPress y publica la lista completa en JSON (/wp-json/wp/v2/propiedades),
 * con precio, foto, tipo y departamento.
 */
export const ORDESA_API = 'https://grupoordesa.eu/wp-json/wp/v2/propiedades?per_page=100&_embed=1';

interface PostOrdesa {
  id: number;
  link: string;
  title: { rendered: string };
  content: { rendered: string };
  meta?: Record<string, string>;
  _embedded?: {
    'wp:featuredmedia'?: { source_url?: string }[];
    'wp:term'?: { taxonomy: string; name: string }[][];
  };
}

const entidades = (t: string) => t
  .replace(/&#8211;|&ndash;/g, '–').replace(/&#8212;/g, '—').replace(/&#8217;|&#039;|&#39;/g, "'")
  .replace(/&#171;|&laquo;/g, '«').replace(/&#187;|&raquo;/g, '»').replace(/&amp;/g, '&')
  .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&#8230;/g, '…').replace(/&gt;/g, '>').replace(/&lt;/g, '<');
const texto = (html: string) => limpiar(entidades(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')));

const TIPOS: [RegExp, TipoBien][] = [
  [/depart/, 'departamento'], [/casa/, 'casa'], [/terreno|lote/, 'terreno'], [/oficina/, 'oficina'],
  [/almac|deposito/, 'deposito'], [/estacionam|cochera/, 'estacionamiento'], [/local|edificio|industrial/, 'local'],
];

function precioDe(t: string, etiqueta: RegExp): { valor: number | null; moneda: 'PEN' | 'USD' } | null {
  const m = t.match(new RegExp(etiqueta.source + String.raw`\s*:?\s*((?:S\/\.?|US\$|\$|USD)\s?[\d.,]+)`, 'i'));
  return m ? parsePrecio(m[1]) : null;
}

/** Una propiedad del JSON de Ordesa → ficha. Devuelve null si ya se vendió. */
export function propiedadOrdesa(p: PostOrdesa): RemateNuevo | null {
  const terminos = (p._embedded?.['wp:term'] ?? []).flat();
  const termino = (tax: string) => terminos.find((x) => x.taxonomy === tax)?.name ?? '';
  if (/^s/i.test(p.meta?.['es-vendido'] ?? '') || /vendid/i.test(termino('estado')) || terminos.some((x) => x.taxonomy === 'vendido')) return null;

  const titulo0 = texto(p.title.rendered);
  const cuerpo = texto(p.content.rendered);
  const ahora = precioDe(cuerpo, /ahora/) ?? precioDe(cuerpo, /precio(?: de)? (?:venta|oferta|promoci[oó]n)/);
  const antes = precioDe(cuerpo, /antes/);
  const comercial = precioDe(cuerpo, /valor comercial/) ?? precioDe(cuerpo, /precio/);
  const base = ahora ?? comercial;
  const moneda = base?.moneda ?? 'PEN';

  const areaT = cuerpo.match(/[aá]rea\s+(?:de\s+)?terreno\s*:?\s*([\d.,]+)\s*(m2|m²|ha)/i);
  const areaC = cuerpo.match(/[aá]rea\s+(?:construida|techada|ocupada)\s*:?\s*([\d.,]+)\s*(m2|m²)?/i);
  const aM2 = (m: RegExpMatchArray | null) => (m ? (parsePrecio(m[1]).valor ?? 0) * (/ha/i.test(m[2] ?? '') ? 10000 : 1) : null);

  const tipoTxt = sinTildes(termino('tipo').toLowerCase());
  const tipo_bien = TIPOS.find(([re]) => re.test(tipoTxt))?.[1] ?? detectarTipo(titulo0);
  const area_m2 = (tipo_bien === 'terreno' ? aM2(areaT) ?? aM2(areaC) : aM2(areaC) ?? aM2(areaT)) || null;

  // "… CERCA A LA PLAZA DE AYACUCHO" / "Gamarra- La Victoria" / "CHEPEN, LA LIBERTAD": el lugar va al final del título
  const lugar = limpiar(titulo0.split(/\s[-–]\s?|-\s|–/).pop() ?? '');
  const ubic = detectarUbicacion(`${titulo0} ${termino('ubicacion')}`);
  const depTerm = sinTildes(termino('ubicacion').toUpperCase());
  const departamento = (DEPARTAMENTOS as readonly string[]).includes(depTerm) ? depTerm : ubic.departamento;
  const sinPosesion = /sin posesi[oó]n/i.test(`${titulo0} ${cuerpo}`);

  const titulo = titulo0.replace(/^(en venta|se vende)\s+(exclusiva\s+)?/i, '').replace(/\s*\(sin posesi[oó]n\)\s*/i, ' ').trim();
  return {
    fuente_id: 'ordesa_adjudicados',
    clave_externa: `ordesa-${p.id}`,
    titulo: `${titulo}${sinPosesion ? ' (sin posesión)' : ''}`,
    tipo_bien,
    departamento,
    provincia: ubic.provincia,
    distrito: ubic.distrito,
    direccion: lugar && lugar !== titulo0 ? `${lugar}${departamento ? `, ${departamento}` : ''}` : null,
    area_m2,
    precio_base: base?.valor && base.valor >= 1000 ? base.valor : null,
    precio_tasacion: antes?.valor && base?.valor && antes.valor > base.valor ? antes.valor : null,
    moneda,
    ocupado: sinPosesion ? 'si' : 'desconocido',
    modalidad: 'Venta de adjudicado',
    entidad: 'Grupo Ordesa – inmuebles adjudicados de bancos',
    url_fuente: p.link,
    imagen_url: p._embedded?.['wp:featuredmedia']?.[0]?.source_url ?? null,
    confianza: 0.85,
    revisado: true,
    texto_original: cuerpo.slice(0, 1500),
  };
}

export function parseOrdesa(json: string): RemateNuevo[] {
  const lista = JSON.parse(json) as PostOrdesa[];
  if (!Array.isArray(lista)) throw new Error('Ordesa: el JSON no es una lista');
  return lista.map(propiedadOrdesa).filter((x): x is RemateNuevo => x !== null);
}

export const ordesaAdjudicados: Recolector = {
  id: 'ordesa_adjudicados',
  nivel: 'facil',
  listaCompleta: true,
  async recolectar(ctx: Ctx) {
    const out: RemateNuevo[] = [];
    for (let pag = 1; pag <= 5; pag++) {
      let json: string;
      try {
        json = await ctx.fetchText(`${ORDESA_API}&page=${pag}`, { headers: { Accept: 'application/json' } });
      } catch (e) {
        // WordPress responde 400 cuando se pide una página que no existe
        if (pag > 1 && /HTTP 400/.test((e as Error).message)) break;
        throw e;
      }
      const items = parseOrdesa(json);
      out.push(...items);
      if (JSON.parse(json).length < 100) break;
    }
    ctx.log(`ordesa_adjudicados: ${out.length} inmuebles (${out.filter((x) => x.imagen_url).length} con foto)`);
    return out;
  },
  /** Los adjudicados del BBVA que ya llegan por propiedadesenremate.pe no se repiten. */
  async depurar(items, existentes) {
    const bbva = existentes.filter((e) => e.fuente_id === 'bbva_adjudicados');
    const parecido = (a: number | null | undefined, b: number | null | undefined, tol: number) => !!a && !!b && Math.abs(a - b) <= Math.max(1, b * tol);
    return items.filter((it) => !bbva.some((b) => b.departamento === it.departamento && (
      parecido(it.area_m2, b.area_m2, 0.005) || parecido(it.precio_base, b.precio_base, 0.003) || parecido(it.precio_tasacion, b.precio_base, 0.003))));
  },
};
