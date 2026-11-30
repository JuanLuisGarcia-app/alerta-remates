import type { SupabaseClient } from '@supabase/supabase-js';
import { ok } from './db';
import { categoriaDe, completar, idEstable } from './normalize';
import type { RemateNuevo } from './types';

export type Cambio = 'nuevo' | 'rebaja' | 'actualizado' | 'igual';
export type ResultadoGuardar = { id: string; cambio: Cambio };

/** Arma la fila final (id estable, categoría, campos deducidos) que se guarda en la base. */
export function filaRemate(entrada: RemateNuevo) {
  const r = completar(entrada);
  return {
    id: idEstable(r.fuente_id, r.clave_externa),
    fuente_id: r.fuente_id, clave_externa: r.clave_externa, titulo: r.titulo,
    tipo_bien: r.tipo_bien, categoria: categoriaDe(r.tipo_bien),
    departamento: r.departamento ?? null, provincia: r.provincia ?? null, distrito: r.distrito ?? null,
    direccion: r.direccion ?? null, area_m2: r.area_m2 ?? null,
    precio_base: r.precio_base ?? null, precio_tasacion: r.precio_tasacion ?? null, moneda: r.moneda ?? 'PEN',
    convocatoria: r.convocatoria ?? null, fecha_remate: r.fecha_remate ?? null,
    fecha_limite_inscripcion: r.fecha_limite_inscripcion ?? null, modalidad: r.modalidad ?? null,
    entidad: r.entidad ?? null, expediente: r.expediente ?? null, gravamenes: r.gravamenes ?? null,
    ocupado: r.ocupado ?? 'desconocido', url_fuente: r.url_fuente ?? null, url_documento: r.url_documento ?? null,
    confianza: r.confianza ?? 1, revisado: r.revisado !== false,
    texto_original: r.texto_original ? r.texto_original.slice(0, 8000) : null,
  };
}

/**
 * Guarda o actualiza un remate (función guardar_remate en Postgres). Si ya existía y
 * bajó el precio base o subió la convocatoria, devuelve "rebaja" para que se avise.
 */
export async function guardarRemate(sb: SupabaseClient, entrada: RemateNuevo): Promise<ResultadoGuardar> {
  const fila = filaRemate(entrada);
  const cambio = ok(await sb.rpc('guardar_remate', { r: fila })) as Cambio;
  // la foto va aparte (guardar_remate no la conoce); solo direcciones https
  if (entrada.imagen_url && /^https:\/\//.test(entrada.imagen_url)) {
    ok(await sb.from('remates').update({ imagen_url: entrada.imagen_url }).eq('id', fila.id));
  }
  return { id: fila.id, cambio };
}

/** Marca como vencidos los remates cuya fecha ya pasó (hora de Lima). */
export async function vencerPasados(sb: SupabaseClient, hoy: Date): Promise<number> {
  return ok(await sb.rpc('vencer_pasados', { hoy: hoy.toISOString() })) as number;
}
