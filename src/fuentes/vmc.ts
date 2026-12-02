import { detectarTipo, limpiar, parsePrecio } from '../core/normalize';
import type { Ctx, Recolector, RemateNuevo } from '../core/types';

/**
 * VMC Subastas: subastas en línea de vehículos recuperados y siniestrados (aseguradoras, bancos,
 * empresas mineras) y de particulares (SubasCars). Cada página agrupa las ofertas por día de cierre.
 */
export const VMC_BASE = 'https://www.vmcsubastas.com';
const PAGINAS = ['/en-vivo.html', '/negociable.html', '/gana-ya.html', '/maniana.html'];

const MES: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
const pad = (n: number) => String(n).padStart(2, '0');
const entidades = (t: string) => t.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/<!-- -->/g, '');

/** "jue. 03 dic." + "Hasta 08:00 PM" → fecha ISO en hora de Lima. El año se deduce de hoy. */
export function fechaVmc(dia: string, hora: string, hoy: Date): string | null {
  const m = dia.toLowerCase().match(/(\d{1,2})\s+([a-z]{3})/);
  if (!m || !MES[m[2]]) return null;
  const mes = MES[m[2]];
  let anio = hoy.getUTCFullYear();
  if (mes < hoy.getUTCMonth() + 1 - 6) anio++; // "05 ene." visto en diciembre es del año siguiente
  const h = hora.match(/(\d{1,2}):(\d{2})\s*([ap])\.?\s?m/i);
  let hh = h ? +h[1] : 23; const mm = h ? +h[2] : 59;
  if (h && h[3].toLowerCase() === 'p' && hh < 12) hh += 12;
  if (h && h[3].toLowerCase() === 'a' && hh === 12) hh = 0;
  return `${anio}-${pad(mes)}-${pad(+m[1])}T${pad(hh)}:${pad(mm)}:00-05:00`;
}

/** Una página de listado (en vivo, negociable…) → fichas. */
export function parseListadoVmc(html: string, pagina: string, hoy: Date): RemateNuevo[] {
  const out: RemateNuevo[] = [];
  // cada <section> es un día: <h2>jue. 03 dic.</h2> … "Hasta 08:00 PM" … tarjetas <article class="pcard">
  for (const sec of html.split(/<section class="rounded-lg/).slice(1)) {
    const dia = entidades(sec.match(/<h2[^>]*>([^<]+)<\/h2>/)?.[1] ?? '');
    const hora = sec.match(/>((?:Hasta|Inicia|Cierra)\s+\d{1,2}:\d{2}\s*[AP]\.?\s?M\.?)</i)?.[1] ?? '';
    const cierra = !/inicia/i.test(hora);
    const fecha = fechaVmc(dia, hora, hoy);
    for (const t of sec.split('<article class="pcard').slice(1)) {
      const id = t.match(/href="\/oferta\/(\d+)"/)?.[1];
      if (!id) continue;
      const nombre = limpiar(entidades(t.match(/class="pcard__name[^"]*">([^<]*)</)?.[1] ?? ''));
      const anio = limpiar(t.match(/class="pcard__year[^"]*">([^<]*)</)?.[1] ?? '');
      const precioTxt = entidades(t.match(/class="pcard__price[^"]*">([\s\S]*?)<\/p>/)?.[1] ?? '').replace(/<[^>]+>/g, '');
      const precio = precioTxt ? parsePrecio(precioTxt) : null;
      // solo las fotos del CDN de VMC son permanentes; los enlaces firmados de S3 caducan en dos días
      const src = entidades(t.match(/<img[^>]+class="pcard-image[^"]*"[^>]*src="([^"]+)"/)?.[1] ?? '');
      const real = src.startsWith('/_next/image') ? decodeURIComponent(src.match(/url=([^&]+)/)?.[1] ?? '') : src;
      const imagen_url = /^https:\/\/cdn\.vmcsubastas\.com\/images\//.test(real) ? real : null;
      const titulo = limpiar(`${nombre} ${anio}`);
      if (!titulo) continue;
      // VMC no vende inmuebles: "Lote de materiales" es mercadería, no un terreno
      const t0 = detectarTipo(titulo);
      const tipo = ['vehiculo', 'maquinaria', 'mercaderia'].includes(t0) ? t0 : /^\d{4}$/.test(anio) ? 'vehiculo' : 'mercaderia';
      out.push({
        fuente_id: 'vmc_subastas',
        clave_externa: `vmc-${id}`,
        titulo,
        tipo_bien: tipo as RemateNuevo['tipo_bien'],
        departamento: 'LIMA',
        precio_base: precio?.valor && precio.valor > 0 ? precio.valor : null,
        moneda: precio?.moneda ?? 'USD',
        // "Inicia 01:00 PM": la subasta en vivo empieza ese día; "Hasta …": es el cierre
        fecha_remate: fecha,
        fecha_limite_inscripcion: cierra ? fecha : null,
        modalidad: /negociable|gana-ya/.test(pagina) ? 'Subasta en línea (negociable)' : 'Subasta en línea en vivo',
        entidad: 'VMC Subastas',
        url_fuente: `${VMC_BASE}/oferta/${id}`,
        imagen_url,
        confianza: 0.85,
        revisado: true,
      });
    }
  }
  return out;
}

export const vmcSubastas: Recolector = {
  id: 'vmc_subastas',
  nivel: 'facil',
  listaCompleta: true,
  async recolectar(ctx: Ctx) {
    const vistos = new Map<string, RemateNuevo>();
    let errores = 0;
    for (const p of PAGINAS) {
      try {
        for (const it of parseListadoVmc(await ctx.fetchText(VMC_BASE + p), p, ctx.hoy)) {
          const prev = vistos.get(it.clave_externa);
          // la misma oferta sale en varias páginas: se queda la que trae precio o foto
          if (!prev || (!prev.precio_base && it.precio_base) || (!prev.imagen_url && it.imagen_url)) {
            vistos.set(it.clave_externa, { ...prev, ...it, precio_base: it.precio_base ?? prev?.precio_base ?? null, imagen_url: it.imagen_url ?? prev?.imagen_url ?? null });
          }
        }
      } catch (e) {
        errores++;
        ctx.log(`vmc_subastas: ${p} ${(e as Error).message}`);
      }
    }
    if (errores === PAGINAS.length) throw new Error('VMC Subastas no respondió');
    const lista = [...vistos.values()];
    ctx.log(`vmc_subastas: ${lista.length} ofertas (${lista.filter((x) => x.imagen_url).length} con foto)`);
    // si alguna página falló no se da de baja lo que falta
    if (errores) (lista as RemateNuevo[] & { incompleta?: boolean }).incompleta = true;
    return lista;
  },
};
