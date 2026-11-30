import type { SupabaseClient } from '@supabase/supabase-js';
import { ok } from './db';
import { limpiar } from './normalize';

/**
 * Ubica los remates en el mapa con el buscador de OpenStreetMap (Nominatim), respetando
 * su regla de uso: un pedido por segundo, con identificación y guardando el resultado.
 * Se intenta de lo más preciso (dirección) a lo más general (departamento).
 */
export type Precision = 'direccion' | 'distrito' | 'provincia' | 'departamento';
interface Fila { id: string; direccion: string | null; distrito: string | null; provincia: string | null; departamento: string | null; titulo: string; entidad?: string | null }

export function consultas(r: Fila): [string, Precision][] {
  const lugar = (...p: (string | null)[]) => p.filter(Boolean).map((x) => limpiar(x!)).filter((x, i, a) => a.indexOf(x) === i).join(', ');
  const out: [string, Precision][] = [];
  const dir = limpiarDireccion(r.direccion);
  if (dir && (r.distrito || r.provincia)) out.push([lugar(dir, r.distrito, r.provincia, r.departamento), 'direccion']);
  if (r.distrito) out.push([lugar(r.distrito, r.provincia, r.departamento), 'distrito']);
  if (r.provincia) out.push([lugar(r.provincia, r.departamento), 'provincia']);
  if (r.departamento) out.push([r.departamento, 'departamento']);
  // remates de REMAJU sin detalle: solo se sabe la sede del juzgado ("… – YURIMAGUAS"); vista amplia de esa ciudad
  if (!out.length) {
    const sede = (r.entidad ?? r.titulo).match(/[–-]\s*([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ .]{2,40})\s*$/)?.[1];
    if (sede) out.push([`${limpiar(sede)}, Perú`, 'provincia']);
  }
  return out;
}

/** Deja solo la calle y el número: los avisos agregan partidas, áreas y linderos. */
export function limpiarDireccion(d: string | null): string | null {
  if (!d) return null;
  let x = limpiar(d).split(/,?\s*(inscrit|partida|cuyas|de un [aá]rea|con un [aá]rea|distrito|provincia|departamento|\d{5}\b|per[uú]\b)/i)[0];
  x = x.replace(/^(inmueble|predio)\s+(ubicado|sito)\s+en\s+/i, '').trim();
  // sin calle o número reconocible no sirve para precisar
  if (!/(av\.?|avenida|jr\.?|jir[oó]n|calle|psje\.?|pasaje|mz\.?|manzana|lote|carretera|urb\.?)\s/i.test(x)) return null;
  return x.slice(0, 120);
}

export async function geocodificarPendientes(sb: SupabaseClient, ua: string, maximo = 40, log: (m: string) => void = () => {}): Promise<number> {
  const filas = ok(await sb.from('remates').select('id, direccion, distrito, provincia, departamento, titulo, entidad')
    .eq('estado', 'vigente').eq('revisado', true).is('lat', null).is('geo_intento', null)
    .order('creado_en', { ascending: false }).limit(maximo)) as Fila[];
  let ubicados = 0;
  // muchos remates comparten distrito: la misma consulta no se repite en la corrida
  const memo = new Map<string, { lat: number; lon: number } | null>();
  for (const r of filas) {
    let hallado: { lat: number; lon: number; precision: Precision } | null = null;
    for (const [q, precision] of consultas(r)) {
      if (memo.has(q)) { const m = memo.get(q); if (m) { hallado = { ...m, precision }; break; } continue; }
      await new Promise((res) => setTimeout(res, 1100));
      try {
        const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=pe&limit=1&accept-language=es&q=${encodeURIComponent(q)}`;
        const res = await fetch(u, { headers: { 'User-Agent': ua, Referer: 'https://alerta-remates.inversionesgeneralesakg.workers.dev' } });
        if (res.status === 429 || res.status === 403) { log(`geo: Nominatim respondió ${res.status}, se para por ahora`); return ubicados; }
        const d = await res.json() as { lat: string; lon: string }[];
        memo.set(q, d[0] ? { lat: Number(d[0].lat), lon: Number(d[0].lon) } : null);
        if (d[0]) { hallado = { lat: Number(d[0].lat), lon: Number(d[0].lon), precision }; break; }
      } catch (e) { log(`geo: ${(e as Error).message}`); }
    }
    ok(await sb.from('remates').update({
      geo_intento: new Date().toISOString(),
      ...(hallado ? { lat: hallado.lat, lon: hallado.lon, geo_precision: hallado.precision } : {}),
    }).eq('id', r.id));
    if (hallado) ubicados++;
  }
  log(`geo: ${ubicados} de ${filas.length} ubicados`);
  return ubicados;
}
