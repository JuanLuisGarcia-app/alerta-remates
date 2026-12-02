import type { Env } from './types';

/**
 * Fotos referenciales de la app (portada y una por tipo de bien), generadas con
 * Workers AI y guardadas en KV. No son de ningún remate: la app las marca como
 * "Foto referencial" cuando el aviso no trae foto propia ni vista satelital.
 */
const ESTILO = 'photorealistic professional real estate photograph, natural daylight, sharp focus, 35mm lens, no people, no text, no watermark, no logos';
export const FOTOS: Record<string, string> = {
  portada: 'wooden auctioneer gavel resting on a wooden desk beside a brass house key and a folder of property documents, soft warm window light, shallow depth of field, elegant office',
  casa: 'two-story modern family house exterior with a small front garden in a residential neighborhood of Lima, Peru, warm afternoon light',
  departamento: 'mid-rise apartment building facade with balconies in Miraflores, Lima, Peru, blue sky',
  terreno: 'empty flat urban land lot with concrete boundary markers on the edge of a growing neighborhood in northern Peru, wide shot, clear sky',
  local: 'small commercial storefront with closed metal roller shutter on a busy street in Arequipa, Peru, daytime',
  oficina: 'empty modern office floor with large glass windows overlooking the city of Lima, clean and bright',
  estacionamiento: 'clean underground parking garage of a residential building with marked empty parking spaces',
  deposito: 'empty industrial warehouse interior with metal roof and concrete floor, natural light from skylights',
  vehiculo: 'row of used pickup trucks and sedans parked in an open vehicle auction yard, overcast sky',
  maquinaria: 'yellow excavator parked at a quiet construction site in the Andes mountains of Peru',
  mercaderia: 'stacked cardboard boxes and pallets inside a storage warehouse, organized, soft light',
};

/** Escenas con personas para la portada (cómo funciona la app). */
const ESTILO_PERSONAS = 'photorealistic candid documentary photograph, natural light, 35mm lens, authentic Peruvian people, no text, no watermark, no logos';
export const ESCENAS: Record<string, string> = {
  'paso-buscar': 'young Peruvian woman in her late twenties sitting at a kitchen table at home in Lima, browsing property listings on a laptop, relaxed smile, warm afternoon light',
  'paso-alerta': 'close-up of a smiling middle-aged Peruvian man holding a smartphone in his hand, outdoors on a sunny city street with colonial buildings, shallow depth of field',
  'paso-participar': 'Peruvian couple in their thirties standing in front of a two-story house in a residential neighborhood, holding a folder of documents, hopeful expression',
  'banda-rebaja': 'property documents, a calculator, a pen and a brass house key on a wooden desk in a bright office, hands of a person taking notes, top-down view',
};

export async function generarFoto(env: Env, clave: string, semilla?: number): Promise<number> {
  if (!env.AI || !env.IMG) throw new Error('Falta la IA o el almacén de fotos');
  const prompt = FOTOS[clave] ? `${FOTOS[clave]}, ${ESTILO}` : ESCENAS[clave] ? `${ESCENAS[clave]}, ${ESTILO_PERSONAS}` : null;
  if (!prompt) throw new Error(`No hay foto para "${clave}"`);
  const r = await env.AI.run('@cf/black-forest-labs/flux-1-schnell', { prompt, steps: 8, ...(semilla ? { seed: semilla } : {}) }) as { image?: string };
  if (!r.image) throw new Error('La IA no devolvió imagen');
  const bytes = Uint8Array.from(atob(r.image), (c) => c.charCodeAt(0));
  // una imagen casi vacía es la que el modelo devuelve cuando bloquea el pedido: no se guarda
  if (bytes.length < 20000) throw new Error('La IA devolvió una imagen vacía');
  await env.IMG.put(`${clave}.jpg`, bytes, { metadata: { creado: new Date().toISOString() } });
  return bytes.length;
}

export async function servirFoto(env: Env, nombre: string): Promise<Response> {
  let obj = env.IMG ? await env.IMG.getWithMetadata<{ creado?: string }>(nombre, 'arrayBuffer') : null;
  const clave = nombre.replace(/\.jpg$/, '');
  // la primera vez que alguien pide una foto de la lista, se genera y se guarda
  if (!obj?.value && (FOTOS[clave] || ESCENAS[clave]) && env.AI && env.IMG) {
    try { await generarFoto(env, clave); obj = await env.IMG.getWithMetadata<{ creado?: string }>(nombre, 'arrayBuffer'); } catch { /* se queda sin foto */ }
  }
  if (!obj?.value) return new Response('No encontrada', { status: 404 });
  return new Response(obj.value, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', ETag: `"${obj.metadata?.creado ?? '0'}"` } });
}
