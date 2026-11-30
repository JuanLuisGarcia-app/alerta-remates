import type { RemateNuevo } from '../core/types';

/** Tarjeta de propiedadesenremate.pe (tema Houzez) → ficha. La lista la lee el robot de Perú. */
const entidadHtml = (t: string) => t.replace(/&#8211;|&ndash;/g, '–').replace(/&#8217;/g, "'").replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');
const sinEtiquetas = (t: string) => entidadHtml(t.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export function tarjetaAdjudicado(t: string): RemateNuevo | null {
  const enlace = t.match(/<h2 class="item-title[^"]*">\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
  if (!enlace) return null;
  const url = enlace[1];
  const tituloCompleto = sinEtiquetas(enlace[2]);
  const codigo = tituloCompleto.match(/\b([IB]C-?\d{2,5}-\d[\w-]*)/i)?.[1]?.toUpperCase().replace(/^([IB]C)(\d)/, '$1-$2')
    ?? url.split('/').filter(Boolean).pop()!;
  const titulo = tituloCompleto.split(' – ')[0].replace(/^Se Vende\s+/i, '').trim() || tituloCompleto;
  const precioTxt = t.match(/<span class="price">([^<]+)<\/span>/)?.[1] ?? '';
  const moneda = /US\$|\$\s?\d/.test(precioTxt) && !/S\//.test(precioTxt) ? 'USD' : 'PEN';
  const precio = Number(precioTxt.replace(/[^\d.]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '')) || null;
  const direccion = sinEtiquetas(t.match(/<address class="item-address[^"]*">([\s\S]*?)<\/address>/)?.[1] ?? '');
  const partes = direccion.split(',').map((x) => x.trim()).filter((x) => x && !/^per[uú]$/i.test(x) && !/^\d{4,6}$/.test(x));
  const departamento = partes.at(-1) ?? null;
  const provincia = partes.length >= 2 ? partes.at(-2)! : null;
  const distrito = partes.length >= 3 ? partes.at(-3)! : null;
  const area = Number(t.match(/h-area[\s\S]*?<span class="hz-figure[^"]*">([\d.,]+)</)?.[1]?.replace(/,/g, '')) || null;
  const tipoTxt = sinEtiquetas(t.match(/<li class="h-type[^"]*"[^>]*>([\s\S]*?)<\/li>/)?.[1] ?? titulo).toLowerCase();
  const tipo_bien = /departamento|flat/.test(tipoTxt) ? 'departamento' : /casa/.test(tipoTxt) ? 'casa' : /oficina/.test(tipoTxt) ? 'oficina'
    : /local|edificio/.test(tipoTxt) ? 'local' : /terreno|lote/.test(tipoTxt) ? 'terreno' : 'otro';
  return {
    fuente_id: 'bbva_adjudicados', clave_externa: `bbva-adj-${codigo}`, titulo: `${titulo} (${codigo})`,
    tipo_bien: tipo_bien as RemateNuevo['tipo_bien'],
    departamento: departamento?.toUpperCase() ?? null, provincia: provincia?.toUpperCase() ?? null, distrito: distrito?.toUpperCase() ?? null,
    direccion: direccion || null, area_m2: area, precio_base: precio && precio >= 1000 ? precio : null, moneda,
    modalidad: 'Venta de adjudicado', entidad: 'BBVA – Inmuebles y Recuperaciones BBVA (IRBSA)',
    url_fuente: url, imagen_url: t.match(/listing-thumb[\s\S]*?<img[^>]+src="(https:[^"]+)"/)?.[1] ?? null, confianza: 0.9, revisado: Boolean(precio && precio >= 1000), texto_original: tituloCompleto,
  };
}
