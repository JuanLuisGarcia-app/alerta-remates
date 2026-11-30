import { idEstable, limpiar, parseFecha, parsePrecio, sinTildes } from './normalize';
import type { RemateNuevo } from './types';

type Bien = Omit<RemateNuevo, 'fuente_id' | 'clave_externa'>;

/**
 * Corrige lo que la IA suele perder en avisos largos del Boletín Oficial:
 * - avisos con varios bienes ("BIEN 1 … BIEN 8") cuyos precios vienen en una tabla aparte;
 * - fechas en formato 28/11/2026 ("El día 28/11/2026 a horas 08:00am");
 * y arma una clave por contenido, para que el mismo aviso publicado varios días no se repita.
 */
export function completarDesdeAviso(texto: string, bienes: Bien[]): (Bien & { clave: string })[] {
  const t = limpiar(texto).replace(/\s+/g, ' ');
  const T = sinTildes(t).toUpperCase();
  const fecha = fechaDelAviso(t);
  const expediente = t.match(/expediente(?:\s+(?:concursal|coactivo|judicial))?\s*(?:n[°ºo.]*\s*)?:?\s*([\w./-]*\d[\w./-]*)/i)?.[1] ?? '';

  return bienes.map((b, i) => {
    const out: Bien = { ...b };
    // ¿a qué "BIEN n" corresponde? se busca el título en el texto y el primer "BIEN n" que sigue
    const n = numeroDeBien(T, b.titulo, b.direccion) ?? (contarBienes(T) === bienes.length ? i + 1 : null);
    if (n) {
      const tas = valorDeTabla(T, /VALOR DE TASACION[^:]*:/, n);
      const base = valorDeTabla(T, /PRECIO BASE[^:]*:\s*(?:PRIMERA CONVOCATORIA\s*:)?/, n);
      if (tas && !out.precio_tasacion) { out.precio_tasacion = tas.valor; out.moneda = tas.moneda; }
      if (base && !out.precio_base) { out.precio_base = base.valor; out.moneda = base.moneda; }
    }
    if (!out.fecha_remate && fecha) out.fecha_remate = fecha;
    const partida = n ? T.match(new RegExp(`P(?:ARTIDA|\\.?E\\.?)\\s*(?:ELECTRONICA\\s*)?N[°ºO.]*\\s*(\\d{6,9})[^.]{0,80}?BIEN ${n}\\b`))?.[1] : null;
    const clave = `pe-${idEstable(expediente.toUpperCase(), partida ?? '', sinTildes(b.titulo).toUpperCase().replace(/\W+/g, ''), String(n ?? i))}`;
    return { ...out, clave };
  });
}

function fechaDelAviso(t: string): string | null {
  const m = t.match(/(?:el\s+d[ií]a|fecha(?:\s+del?\s+remate)?|se\s+realizar[áa]\s+el)\s*:?\s*(?:[a-záéíóú]+\s+)?(\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}\s+de\s+[a-záéíóú]+\s+(?:de(?:l)?\s+)?\d{4})/i);
  return m ? parseFecha(m[1]) : null;
}

function contarBienes(T: string): number {
  const ns = [...T.matchAll(/\(EN ADELANTE,?\s*(?:EL\s+)?BIEN\s+(\d+)\)/g)].map((m) => +m[1]);
  return ns.length ? Math.max(...ns) : 0;
}

function numeroDeBien(T: string, titulo: string, direccion?: string | null): number | null {
  for (const pista of [titulo, direccion ?? '']) {
    const p = sinTildes(limpiar(pista)).toUpperCase().slice(0, 40);
    if (p.length < 5) continue;
    const pos = T.indexOf(p);
    if (pos < 0) continue;
    const m = T.slice(pos, pos + 600).match(/BIEN\s+(\d+)\)/);
    if (m) return +m[1];
  }
  return null;
}

function valorDeTabla(T: string, encabezado: RegExp, n: number): { valor: number; moneda: 'PEN' | 'USD' } | null {
  const m = encabezado.exec(T);
  if (!m) return null;
  const desde = m.index + m[0].length;
  const tramo = T.slice(desde, desde + 1500);
  const v = tramo.match(new RegExp(`BIEN\\s+${n}\\s*:\\s*((?:USD|US\\$|S\\/\\.?)\\s*[\\d.,]+)`));
  if (!v) return null;
  const p = parsePrecio(v[1]);
  return p.valor ? { valor: p.valor, moneda: p.moneda } : null;
}

/** Publicar o descartar un aviso leído por IA, sin pasar por revisión manual. */
export function decidirAviso(r: RemateNuevo, hoy: Date): 'publicar' | 'descartar' {
  const diaLima = (d: Date) => new Date(d.getTime() - 5 * 3600e3).toISOString().slice(0, 10);
  const fecha = r.fecha_remate ?? r.fecha_limite_inscripcion ?? null;
  const futuro = fecha ? fecha.slice(0, 10) >= diaLima(hoy) : false;
  if (fecha && !futuro) return 'descartar'; // el remate ya pasó
  const precio = Number(r.precio_base ?? 0) >= 500 || Number(r.precio_tasacion ?? 0) >= 500;
  const lugar = Boolean(r.departamento || r.provincia || r.distrito);
  if (precio && (lugar || futuro)) return 'publicar';
  if (lugar && futuro) return 'publicar';
  return 'descartar';
}
