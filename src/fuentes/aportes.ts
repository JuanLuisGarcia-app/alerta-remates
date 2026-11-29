import { doc, textoDe } from '../core/html';
import { extraerBienes } from '../core/extraer';
import { idEstable } from '../core/normalize';
import { textoPdf } from '../core/pdf';
import type { AiLike, Ctx, Recolector, RemateNuevo } from '../core/types';

export const MODELO_VISION = '@cf/meta/llama-3.2-11b-vision-instruct';

/**
 * Fuentes difíciles, parte 1: páginas web vigiladas (SAT y municipalidades de
 * provincia, cajas pequeñas). Se guarda una huella del texto y solo se procesa
 * cuando cambia y habla de remates.
 */
export function paginasVigiladas(paginas: { url: string; entidad: string; huella?: string | null }[]): Recolector & { huellas: Map<string, string> } {
  const huellas = new Map<string, string>();
  return {
    id: 'aportes',
    nivel: 'dificil',
    huellas,
    async recolectar(ctx: Ctx) {
      const out: RemateNuevo[] = [];
      for (const p of paginas) {
        try {
          const texto = textoDe(doc(await ctx.fetchText(p.url)));
          const huella = idEstable(texto);
          huellas.set(p.url, huella);
          if (huella === p.huella || !/remat|subast/i.test(texto)) continue;
          const { bienes } = await extraerBienes(`${p.entidad}\n${texto}`, ctx.ai);
          bienes.forEach((b, i) => out.push({
            ...b, fuente_id: 'aportes', clave_externa: `${idEstable(p.url)}-${idEstable(b.titulo)}-${i}`,
            entidad: b.entidad ?? p.entidad, url_fuente: p.url, revisado: false,
          }));
        } catch (e) {
          ctx.log(`aportes: no se pudo leer ${p.url}: ${(e as Error).message}`);
        }
      }
      return out;
    },
  };
}

/**
 * Fuentes difíciles, parte 2: un aporte (texto pegado, enlace, foto o PDF de un
 * aviso de Facebook, diario local o panel municipal). La IA lo convierte en
 * fichas que quedan "por revisar" hasta que un administrador las aprueba.
 */
export async function procesarAporte(aporte: {
  id: string; texto?: string | null; url?: string | null; origen?: string | null;
  archivo?: { bytes: Uint8Array; tipo: string } | null;
}, ctx: Ctx): Promise<RemateNuevo[]> {
  const partes: string[] = [];
  if (aporte.texto) partes.push(aporte.texto);
  if (aporte.url && !/facebook\.com|fb\.watch|instagram\.com/i.test(aporte.url)) {
    try { partes.push(textoDe(doc(await ctx.fetchText(aporte.url)))); } catch { /* el enlace puede pedir sesión */ }
  }
  if (aporte.archivo) {
    if (aporte.archivo.tipo === 'application/pdf') partes.push((await textoPdf(aporte.archivo.bytes, ctx.ai)).join('\n'));
    else if (aporte.archivo.tipo.startsWith('image/') && ctx.ai) partes.push(await leerImagen(aporte.archivo.bytes, ctx.ai));
  }
  if (!partes.join('').trim()) return [];
  if (aporte.origen) partes.push(`(Visto en: ${aporte.origen})`);
  const texto = partes.join('\n').trim();
  const { bienes } = await extraerBienes(texto, ctx.ai);
  return bienes.map((b, i) => ({
    ...b, fuente_id: 'aportes', clave_externa: `${aporte.id}-${i}`,
    url_fuente: aporte.url ?? null, revisado: false, confianza: Math.min(b.confianza ?? 0.6, 0.7),
  }));
}

/** Transcribe el texto de una foto de aviso con un modelo de visión de Workers AI. */
export async function leerImagen(bytes: Uint8Array, ai: AiLike): Promise<string> {
  const r = await ai.run(MODELO_VISION, {
    image: [...bytes],
    prompt: 'Transcribe todo el texto de este aviso de remate tal como aparece, sin resumir.',
    max_tokens: 1500,
  }) as { response?: string; description?: string };
  return r.response ?? r.description ?? '';
}
