import { parseHTML } from 'linkedom';
import { limpiar } from './normalize';

export function doc(html: string): Document {
  return parseHTML(html).document as unknown as Document;
}

export function absoluta(base: string, href: string): string {
  try { return new URL(href, base).toString(); } catch { return href; }
}

/** Texto visible de un nodo, con saltos de línea entre bloques. */
export function textoDe(node: Element | Document | null): string {
  if (!node) return '';
  const raiz = ((node as Document).body ?? node) as Element;
  const BLOQUES = new Set(['P', 'DIV', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BR', 'DT', 'DD', 'SECTION', 'ARTICLE', 'TABLE', 'UL', 'OL', 'HEADER', 'FOOTER']);
  const OMITIR = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
  const partes: string[] = [];
  // linkedom no calcula innerText: recorremos el árbol y ponemos saltos entre bloques
  const recorrer = (n: Node) => {
    if (n.nodeType === 3) { partes.push(n.textContent ?? ''); return; }
    if (n.nodeType !== 1) return;
    const tag = (n as Element).tagName;
    if (OMITIR.has(tag)) return;
    if (tag === 'TD' || tag === 'TH') partes.push(' ');
    n.childNodes.forEach(recorrer);
    // bloques: salto de línea; en línea (span, a, strong…): un espacio para no pegar palabras
    partes.push(BLOQUES.has(tag) ? '\n' : ' ');
  };
  recorrer(raiz);
  return partes.join('').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
}

/**
 * Junta pares etiqueta → valor de una página de detalle. Cubre:
 *  - Drupal: .field__label + .field__item
 *  - <dt>/<dd>, <th>/<td>, <strong>Etiqueta:</strong> valor
 */
export function paresEtiquetaValor(d: Document): Record<string, string> {
  const out: Record<string, string> = {};
  const poner = (k: string, v: string) => {
    const key = limpiar(k).replace(/:$/, '').toLowerCase();
    const val = limpiar(v);
    if (key && val && !(key in out) && key.length < 80) out[key] = val;
  };
  d.querySelectorAll('.field__label, .views-label, .field-label').forEach((lab) => {
    const cont = lab.parentElement;
    const item = cont?.querySelector('.field__item, .field__items, .field-content, .field-items')
      ?? lab.nextElementSibling;
    if (item) poner(lab.textContent ?? '', item.textContent ?? '');
  });
  d.querySelectorAll('dt').forEach((dt) => { const dd = dt.nextElementSibling; if (dd?.tagName === 'DD') poner(dt.textContent ?? '', dd.textContent ?? ''); });
  d.querySelectorAll('tr').forEach((tr) => {
    const celdas = tr.querySelectorAll('th,td');
    if (celdas.length === 2) poner(celdas[0].textContent ?? '', celdas[1].textContent ?? '');
  });
  d.querySelectorAll('strong,b,label').forEach((s) => {
    const k = s.textContent ?? '';
    if (!/:\s*$/.test(k)) return;
    const resto = (s.parentElement?.textContent ?? '').split(k)[1];
    if (resto) poner(k, resto);
  });
  // Respaldo: líneas "Etiqueta: valor" en el texto
  for (const linea of textoDe(d).split('\n')) {
    const m = linea.match(/^([A-Za-zÁÉÍÓÚÑáéíóúñ¿?() .°]{3,60}):\s*(.+)$/);
    if (m) poner(m[1], m[2]);
  }
  return out;
}

/** Busca el primer valor cuya etiqueta contenga alguna de las palabras dadas. */
export function valor(pares: Record<string, string>, ...claves: string[]): string | null {
  for (const c of claves) {
    const k = Object.keys(pares).find((x) => x.includes(c.toLowerCase()));
    if (k) return pares[k];
  }
  return null;
}

/** Convierte una tabla HTML en filas {encabezado: valor}. */
export function tablaAFilas(tabla: Element): Record<string, string>[] {
  const filas = [...tabla.querySelectorAll('tr')];
  if (filas.length < 2) return [];
  const enc = [...filas[0].querySelectorAll('th,td')].map((c) => limpiar(c.textContent).toLowerCase());
  return filas.slice(1).map((tr) => {
    const celdas = [...tr.querySelectorAll('td,th')];
    const o: Record<string, string> = {};
    enc.forEach((h, i) => { o[h || `col${i}`] = limpiar(celdas[i]?.textContent); });
    const a = tr.querySelector('a[href]');
    if (a) o.__href = a.getAttribute('href') ?? '';
    return o;
  }).filter((o) => Object.values(o).some(Boolean));
}

/**
 * Foto principal de una página: la de Open Graph (og:image) o la primera imagen de contenido.
 * Se ignoran logos, íconos y banners del sitio.
 */
export function fotoDePagina(html: string, base: string): string | null {
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1]
    ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
  const candidatas = [og, ...[...html.matchAll(/<img[^>]+src=["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["']/gi)].map((m) => m[1])];
  for (const c of candidatas) {
    if (!c || /logo|icon|escudo|banner|sprite|avatar|favicon|placeholder|default-share|gob-pe/i.test(c)) continue;
    try { const u = new URL(c.replace(/&amp;/g, '&'), base); if (u.protocol === 'https:') return u.toString(); } catch { /* sigue */ }
  }
  return null;
}
