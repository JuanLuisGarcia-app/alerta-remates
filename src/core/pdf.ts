import type { AiLike } from './types';

interface ConversorAi extends AiLike {
  toMarkdown?: (docs: { name: string; blob: Blob }[], opts?: unknown) => Promise<{ data?: string; format?: string; error?: string }[]>;
}

/**
 * Extrae el texto de un PDF con la conversión de documentos de Workers AI
 * (corre en Cloudflare, no gasta CPU del Worker). Devuelve bloques de unos
 * 6 000 caracteres para que la IA los lea por partes.
 */
export async function textoPdf(bytes: Uint8Array, ai?: AiLike): Promise<string[]> {
  const conv = ai as ConversorAi | undefined;
  if (!conv?.toMarkdown) throw new Error('Para leer PDF se necesita Workers AI (binding AI)');
  const [r] = await conv.toMarkdown(
    [{ name: 'documento.pdf', blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }) }],
    { conversionOptions: { output: { format: 'text' }, pdf: { metadata: false } } },
  );
  if (!r?.data) throw new Error(`No se pudo leer el PDF${r?.error ? `: ${r.error}` : ''}`);
  return partirTexto(r.data, 6000);
}

/** Corta un texto largo en bloques sin partir líneas. */
export function partirTexto(texto: string, max: number): string[] {
  const bloques: string[] = [];
  let actual = '';
  for (const linea of texto.split('\n')) {
    if (actual.length + linea.length + 1 > max && actual) { bloques.push(actual); actual = ''; }
    actual += (actual ? '\n' : '') + linea;
  }
  if (actual.trim()) bloques.push(actual);
  return bloques;
}
