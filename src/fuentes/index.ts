import type { SupabaseClient } from '@supabase/supabase-js';
import { ok } from '../core/db';
import { guardarRemate, vencerPasados } from '../core/store';
import type { Ctx, Existente, Recolector, RemateNuevo, TipoBien } from '../core/types';
import { paginasVigiladas } from './aportes';
import { bancosOtros, bbva } from './catalogos-pdf';
import { elPeruano } from './el-peruano';
import { estadoOtros, indecopi, pronabi, sbn } from './gobpe';
import { ordesaAdjudicados } from './ordesa';
import { remaju } from './remaju';
import { satLima } from './sat-lima';
import { sunatAduanas } from './sunat-aduanas';
import { sunatTributos } from './sunat-tributos';
import { vmcSubastas } from './vmc';

export const FIJOS: Recolector[] = [remaju, sunatTributos, sunatAduanas, pronabi, sbn, indecopi, estadoOtros, satLima, bbva, elPeruano, ordesaAdjudicados, vmcSubastas];

export interface ResumenCorrida {
  fuente: string;
  encontrados: number;
  nuevos: string[];
  rebajas: string[];
  error?: string;
}

/** Arma la lista completa: fijos + los configurados desde el panel. */
export async function recolectores(sb: SupabaseClient): Promise<{ lista: Recolector[]; guardarHuellas: () => Promise<void> }> {
  const config = ok(await sb.from('fuentes_config').select('*').eq('activa', true)) as {
    id: string; clase: string; entidad: string; url: string; tipo_bien: string | null; huella: string | null;
  }[];
  const catalogos = config.filter((r) => r.clase === 'catalogo_pdf')
    .map((r) => ({ url: r.url, entidad: r.entidad, tipo: (r.tipo_bien ?? undefined) as TipoBien | undefined }));
  const paginas = config.filter((r) => r.clase === 'pagina_vigilada');
  const vigiladas = paginasVigiladas(paginas.map((p) => ({ url: p.url, entidad: p.entidad, huella: p.huella })));
  return {
    lista: [...FIJOS, ...bancosOtros(catalogos), vigiladas],
    guardarHuellas: async () => {
      for (const p of paginas) {
        const h = vigiladas.huellas.get(p.url);
        if (h && h !== p.huella) ok(await sb.from('fuentes_config').update({ huella: h }).eq('id', p.id));
      }
    },
  };
}

/** Corre los recolectores, guarda lo encontrado y anota el estado de cada fuente. */
export async function correr(sb: SupabaseClient, ctx: Ctx, lista: Recolector[]): Promise<ResumenCorrida[]> {
  // las fuentes que lee el robot de Perú no se corren desde Cloudflare
  const activas = new Set((ok(await sb.from('fuentes').select('id').eq('activa', true).eq('via', 'worker')) as { id: string }[]).map((r) => r.id));
  const resumen: ResumenCorrida[] = [];
  for (const rec of lista) {
    if (!activas.has(rec.id)) continue;
    const r: ResumenCorrida = { fuente: rec.id, encontrados: 0, nuevos: [], rebajas: [] };
    try {
      const todos = await rec.recolectar(ctx);
      const incompleta = (todos as RemateNuevo[] & { incompleta?: boolean }).incompleta === true;
      let items = todos;
      if (rec.depurar) {
        const existentes = ok(await sb.from('remates').select('fuente_id, departamento, area_m2, precio_base').eq('estado', 'vigente').neq('fuente_id', rec.id).limit(5000)) as Existente[];
        items = await rec.depurar(todos, existentes);
        if (items.length < todos.length) ctx.log(`${rec.id}: ${todos.length - items.length} ya publicados por otra fuente`);
      }
      r.encontrados = items.length;
      for (const it of items) {
        if (!it.titulo || !it.clave_externa) continue;
        const g = await guardarRemate(sb, it);
        if (g.cambio === 'nuevo') r.nuevos.push(g.id);
        if (g.cambio === 'rebaja') r.rebajas.push(g.id);
      }
      // catálogos de venta: lo que ya no aparece se vendió o se retiró
      if (rec.listaCompleta && !incompleta && todos.length > 0) {
        const vivos = new Set(items.map((i) => i.clave_externa));
        const previos = ok(await sb.from('remates').select('id, clave_externa').eq('fuente_id', rec.id).eq('estado', 'vigente')) as { id: string; clave_externa: string }[];
        const bajas = previos.filter((p) => !vivos.has(p.clave_externa)).map((p) => p.id);
        if (bajas.length) ok(await sb.from('remates').update({ estado: 'vencido' }).in('id', bajas));
      }
    } catch (e) {
      r.error = (e as Error).message.slice(0, 300);
      ctx.log(`${rec.id}: ERROR ${r.error}`);
    }
    ok(await sb.from('fuentes').update({
      ultima_corrida: new Date().toISOString(),
      ultimo_estado: r.error ? `error: ${r.error}` : 'ok',
      ultimos_nuevos: r.nuevos.length,
    }).eq('id', rec.id));
    resumen.push(r);
  }
  await vencerPasados(sb, ctx.hoy);
  return resumen;
}
