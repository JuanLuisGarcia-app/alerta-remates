import type { SupabaseClient } from '@supabase/supabase-js';
import { ok } from '../core/db';
import { sinTildes } from '../core/normalize';
import type { Filtro } from '../core/types';

export interface RemateFila {
  id: string; titulo: string; tipo_bien: string; departamento: string | null; provincia: string | null;
  distrito: string | null; precio_base: number | null; moneda: string; convocatoria: number | null;
  fecha_remate: string | null; fuente_id: string; url_fuente: string | null; direccion: string | null;
  revisado: boolean | number; estado?: string; imagen_url?: string | null; fecha_limite_inscripcion?: string | null;
}

/** Canales: 'email' = enviado al momento (urgente), 'diario' = correo Pro de las 7 a. m., 'resumen' = semanal del plan gratis. */
export type Canal = 'email' | 'diario' | 'resumen';

/** Urgente: el remate (o la inscripción) se cierra en 3 días o menos; no puede esperar al correo del día siguiente. */
export function esUrgente(r: RemateFila, ahora: Date): boolean {
  const limite = [r.fecha_limite_inscripcion, r.fecha_remate].filter(Boolean).map((f) => new Date(String(f)).getTime()).filter((t) => t > ahora.getTime());
  return limite.length > 0 && Math.min(...limite) - ahora.getTime() <= 3 * 24 * 3600 * 1000;
}

const TIPO_CAMBIO_REF = 3.75; // solo para comparar precios en dólares con filtros en soles

const lista = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map(String).filter(Boolean);
  if (typeof v === 'string' && v) { try { const p = JSON.parse(v); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } }
  return [];
};
const may = (s: string) => sinTildes(s).toUpperCase().trim();

export function filtroDeFila(f: Record<string, unknown>): Filtro {
  return {
    id: String(f.id), usuario_id: String(f.usuario_id), nombre: String(f.nombre),
    tipos: lista(f.tipos), departamentos: lista(f.departamentos).map(may),
    provincias: lista(f.provincias).map(may), distritos: lista(f.distritos).map(may),
    precio_min: f.precio_min == null ? null : Number(f.precio_min),
    precio_max: f.precio_max == null ? null : Number(f.precio_max),
    palabras: String(f.palabras ?? '').split(',').map((p) => sinTildes(p.trim().toLowerCase())).filter(Boolean),
    solo_rebajas: Boolean(f.solo_rebajas),
  };
}

/** ¿El remate cumple el filtro? Campo vacío en el filtro = acepta todo. */
export function coincide(r: RemateFila, f: Filtro, motivo: 'nuevo' | 'rebaja'): boolean {
  if (!r.revisado) return false;
  if (f.solo_rebajas && motivo !== 'rebaja') return false;
  if (f.tipos.length && !f.tipos.includes(r.tipo_bien)) return false;
  if (f.departamentos.length && !f.departamentos.includes(may(r.departamento ?? ''))) return false;
  if (f.provincias.length && !f.provincias.includes(may(r.provincia ?? ''))) return false;
  if (f.distritos.length && !f.distritos.includes(may(r.distrito ?? ''))) return false;
  if (f.precio_min != null || f.precio_max != null) {
    if (r.precio_base == null) return false;
    const soles = r.moneda === 'USD' ? Number(r.precio_base) * TIPO_CAMBIO_REF : Number(r.precio_base);
    if (f.precio_min != null && soles < f.precio_min) return false;
    if (f.precio_max != null && soles > f.precio_max) return false;
  }
  if (f.palabras.length) {
    const t = sinTildes(`${r.titulo} ${r.direccion ?? ''}`.toLowerCase());
    if (!f.palabras.some((p) => t.includes(p))) return false;
  }
  return true;
}

export interface AvisoPendiente {
  email: string; nombre: string | null; plan: string; filtro: string;
  remate: RemateFila; motivo: 'nuevo' | 'rebaja';
}

interface Perfil { email: string; nombre: string | null; plan: string; plan_vence: string | null }

/**
 * Cruza los remates nuevos y rebajados con todos los filtros activos.
 * Pro → correo diario de las 7 a. m. (o al momento si es urgente). Gratis → resumen semanal.
 */
export async function cruzar(sb: SupabaseClient, nuevos: string[], rebajas: string[]): Promise<AvisoPendiente[]> {
  const ids = [...nuevos.map((id) => ({ id, motivo: 'nuevo' as const })), ...rebajas.map((id) => ({ id, motivo: 'rebaja' as const }))];
  if (!ids.length) return [];
  const filtros = ok(await sb.from('filtros').select('*, perfiles(email, nombre, plan, plan_vence)').eq('activo', true)) as (Record<string, unknown> & { perfiles: Perfil })[];
  if (!filtros.length) return [];

  const remates = new Map<string, RemateFila>();
  const unicos = [...new Set(ids.map((x) => x.id))];
  for (let i = 0; i < unicos.length; i += 100) {
    const filas = ok(await sb.from('remates').select('*').in('id', unicos.slice(i, i + 100))) as RemateFila[];
    filas.forEach((r) => remates.set(r.id, r));
  }

  const ahora = new Date();
  const hoy = ahora.toISOString();
  const inmediatos: AvisoPendiente[] = [];
  const registros: Record<string, unknown>[] = [];
  for (const fr of filtros) {
    const f = filtroDeFila(fr);
    const p = fr.perfiles;
    const esPro = p.plan === 'pro' && (!p.plan_vence || p.plan_vence > hoy);
    for (const { id, motivo } of ids) {
      const r = remates.get(id);
      if (!r || !coincide(r, f, motivo)) continue;
      const canal: Canal = !esPro ? 'resumen' : esUrgente(r, ahora) ? 'email' : 'diario';
      registros.push({ filtro_id: f.id, remate_id: id, motivo, canal, enviado_en: canal === 'email' ? hoy : null });
      if (canal === 'email') inmediatos.push({ email: p.email, nombre: p.nombre, plan: 'pro', filtro: f.nombre, remate: r, motivo });
    }
  }
  for (let i = 0; i < registros.length; i += 500) {
    ok(await sb.from('avisos').upsert(registros.slice(i, i + 500), { onConflict: 'filtro_id,remate_id,motivo', ignoreDuplicates: true }));
  }
  return inmediatos;
}

/** Junta los avisos pendientes de un canal (diario Pro o resumen semanal), por usuario. */
export async function pendientesResumen(sb: SupabaseClient, canal: Canal = 'resumen'): Promise<Map<string, AvisoPendiente[] & { filtros?: string[] }>> {
  const filas = ok(await sb.from('avisos')
    .select('motivo, filtro_id, filtros(nombre, perfiles(email, nombre, plan)), remates(*)')
    .is('enviado_en', null).eq('canal', canal)) as unknown as {
      motivo: 'nuevo' | 'rebaja'; filtro_id: string;
      filtros: { nombre: string; perfiles: { email: string; nombre: string | null; plan: string } };
      remates: RemateFila;
    }[];
  const porUsuario = new Map<string, AvisoPendiente[]>();
  const vistos = new Set<string>();
  for (const f of filas) {
    if (!f.remates || f.remates.estado !== 'vigente') continue;
    // el mismo remate puede coincidir con dos alertas del usuario: se muestra una sola vez
    const clave = `${f.filtros.perfiles.email}|${f.remates.id}|${f.motivo}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    const p = f.filtros.perfiles;
    const item: AvisoPendiente = { email: p.email, nombre: p.nombre, plan: p.plan, filtro: f.filtros.nombre, motivo: f.motivo, remate: f.remates };
    porUsuario.set(p.email, [...(porUsuario.get(p.email) ?? []), item]);
  }
  for (const l of porUsuario.values()) l.sort((a, b) => String(a.remate.fecha_remate).localeCompare(String(b.remate.fecha_remate)));
  return porUsuario;
}

export async function marcarResumenEnviado(sb: SupabaseClient, email: string, canal: Canal = 'resumen'): Promise<void> {
  const perfil = ok(await sb.from('perfiles').select('id').eq('email', email).maybeSingle()) as { id: string } | null;
  if (!perfil) return;
  const filtros = (ok(await sb.from('filtros').select('id').eq('usuario_id', perfil.id)) as { id: string }[]).map((f) => f.id);
  if (filtros.length) ok(await sb.from('avisos').update({ enviado_en: new Date().toISOString() }).is('enviado_en', null).eq('canal', canal).in('filtro_id', filtros));
}
