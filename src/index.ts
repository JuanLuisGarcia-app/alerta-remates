import { asuntoDiario, avisarInmediatos, enviarCorreo, htmlDiario, htmlResumen } from './alertas/correo';
import { coincide, cruzar, filtroDeFila, marcarResumenEnviado, pendientesResumen, type RemateFila } from './alertas/motor';
import { costoParticipacion } from './core/dinero';
import { ok, supabaseServicio } from './core/db';
import type { SupabaseClient } from '@supabase/supabase-js';
import { completar, idEstable, sinTildes } from './core/normalize';
import { guardarRemate } from './core/store';
import type { Ctx, Env, RemateNuevo } from './core/types';
import { procesarAporte } from './fuentes/aportes';
import { avisosDeRemate } from './fuentes/el-peruano';
import { CATALOGOS_BBVA, ENTIDAD_BBVA, porCodigos, porIa } from './fuentes/catalogos-pdf';
import { extraerBienes } from './core/extraer';
import { geocodificarPendientes } from './core/geo';
import { crearSuscripcion, procesarAvisoMp } from './core/pagos';
import { FOTOS, generarFoto, servirFoto } from './core/fotos';
import { completarDesdeAviso, decidirAviso } from './core/avisos';
import { textoPdf } from './core/pdf';
import { correr, recolectores } from './fuentes/index';

const LIMITE_FILTROS = { gratis: 1, pro: 15 } as const;

export function crearCtx(env: Env, log: string[] = []): Ctx {
  const ua = `AlertaRemates/1.0${env.CONTACTO ? ` (+${env.CONTACTO})` : ''}`;
  const conTiempo = async (url: string, init?: RequestInit) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 25000);
    try {
      const r = await fetch(url, { ...init, signal: ctrl.signal, headers: { 'User-Agent': ua, 'Accept-Language': 'es-PE,es', ...(init?.headers ?? {}) } });
      if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
      return r;
    } finally { clearTimeout(t); }
  };
  return {
    fetchText: async (url, init) => (await conTiempo(url, init)).text(),
    fetchBytes: async (url) => new Uint8Array(await (await conTiempo(url)).arrayBuffer()),
    ai: env.AI,
    hoy: new Date(),
    log: (m) => { log.push(m); console.log(m); },
  };
}

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
});
const error = (msg: string, status = 400) => json({ error: msg }, status);

interface Usuario { id: string; email: string; nombre: string | null; plan: 'gratis' | 'pro'; plan_vence: string | null }

/** Valida el token de sesión de Supabase y devuelve el perfil (lo crea si falta). */
async function usuarioDe(req: Request, sb: SupabaseClient): Promise<Usuario | null> {
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const { data, error: e } = await sb.auth.getUser(jwt);
  if (e || !data.user) return null;
  let perfil = ok(await sb.from('perfiles').select('*').eq('id', data.user.id).maybeSingle()) as Usuario | null;
  if (!perfil) {
    perfil = ok(await sb.from('perfiles').upsert({ id: data.user.id, email: data.user.email ?? '' }).select('*').single()) as Usuario;
  }
  return perfil;
}

const esAdmin = (req: Request, env: Env) =>
  Boolean(env.ADMIN_TOKEN) && req.headers.get('X-Admin-Token') === env.ADMIN_TOKEN;

const planVigente = (u: { plan: string; plan_vence: string | null }) =>
  u.plan === 'pro' && (!u.plan_vence || u.plan_vence > new Date().toISOString()) ? 'pro' : 'gratis';

const aLista = (v: unknown): string[] => Array.isArray(v) ? v.map(String).filter(Boolean)
  : typeof v === 'string' && v ? v.split(',').map((s) => s.trim()).filter(Boolean) : [];

const uaGeo = (env: Env) => `AlertaRemates/1.0 (${env.APP_URL ?? 'alerta-remates'}; ${env.CONTACTO ?? 'contacto en la web'})`;

const COLUMNAS_LISTA = 'id, fuente_id, titulo, tipo_bien, categoria, departamento, provincia, distrito, precio_base, precio_tasacion, moneda, convocatoria, fecha_remate, fecha_limite_inscripcion, modalidad, entidad, area_m2, confianza, creado_en, imagen_url, lat, lon, geo_precision';

async function buscar(sb: SupabaseClient, p: URLSearchParams) {
  let q = sb.from('remates').select(COLUMNAS_LISTA, { count: 'exact' }).eq('estado', 'vigente').eq('revisado', true);
  const multi = (campo: string, valores: string[]) => { if (valores.length) q = q.in(campo, valores); };
  multi('tipo_bien', aLista(p.get('tipo')));
  multi('departamento', aLista(p.get('departamento')).map((d) => sinTildes(d).toUpperCase()));
  multi('fuente_id', aLista(p.get('fuente')));
  multi('categoria', aLista(p.get('categoria')));
  if (p.get('precio_max')) q = q.lte('precio_base', Number(p.get('precio_max')));
  if (p.get('precio_min')) q = q.gte('precio_base', Number(p.get('precio_min')));
  const texto = (p.get('q') ?? '').replace(/[%,()*]/g, ' ').trim();
  if (texto) q = q.or(['titulo', 'direccion', 'distrito', 'provincia'].map((c) => `${c}.ilike.%${texto}%`).join(','));
  const orden = p.get('orden') ?? 'nuevo';
  q = orden === 'precio' ? q.order('precio_base', { ascending: true, nullsFirst: false })
    : orden === 'fecha' ? q.order('fecha_remate', { ascending: true, nullsFirst: false })
    : q.order('creado_en', { ascending: false });
  const pagina = Math.max(0, Number(p.get('pagina') ?? 0) || 0);
  const { data, count, error: e } = await q.range(pagina * 30, pagina * 30 + 29);
  if (e) throw new Error(e.message);
  return { total: count ?? 0, pagina, resultados: data };
}

async function api(req: Request, env: Env, ctxW: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const ruta = url.pathname.replace(/\/+$/, '');
  const m = req.method;

  // configuración pública para que la web inicie sesión con Supabase
  if (m === 'GET' && ruta === '/api/config') {
    return json({ supabaseUrl: env.SUPABASE_URL, supabaseAnonKey: env.SUPABASE_ANON_KEY, appUrl: env.APP_URL ?? url.origin, mapboxToken: env.MAPBOX_TOKEN ?? null, pagos: Boolean(env.MP_ACCESS_TOKEN), fotos: Object.keys(FOTOS) });
  }

  const sb = supabaseServicio(env);

  // ---------- públicas ----------
  if (m === 'GET' && ruta === '/api/remates') return json(await buscar(sb, url.searchParams));
  if (m === 'POST' && ruta === '/api/vista-previa') {
    // cuántos remates vigentes cumple una alerta (mientras el usuario la arma) y cuántos llegan por semana
    const b = await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
    const f = filtroDeFila({ ...b, id: 'previa', usuario_id: 'previa', nombre: 'previa' });
    const vigentes = ok(await sb.from('remates').select(`${COLUMNAS_LISTA}, direccion, revisado, url_fuente`).eq('estado', 'vigente').eq('revisado', true).limit(10000)) as unknown as (RemateFila & { creado_en: string })[];
    const hace7 = Date.now() - 7 * 864e5;
    const si = vigentes.filter((r) => coincide(r, f, f.solo_rebajas && (r.convocatoria ?? 1) >= 2 ? 'rebaja' : 'nuevo'));
    const muestras = [...si].sort((a, b2) => Number(!!b2.imagen_url) - Number(!!a.imagen_url)
      || String(a.fecha_remate ?? '9').localeCompare(String(b2.fecha_remate ?? '9'))).slice(0, 4);
    return json({ total: si.length, semana: si.filter((r) => new Date(r.creado_en).getTime() > hace7).length, de: vigentes.length, muestras });
  }
  if (m === 'GET' && ruta === '/api/portada') {
    // números de la portada: cuántos remates vigentes hay, por tipo y por departamento
    const filas = ok(await sb.from('remates').select('tipo_bien, departamento, fuente_id, creado_en, convocatoria').eq('estado', 'vigente').eq('revisado', true).limit(10000)) as { tipo_bien: string; departamento: string | null; fuente_id: string; creado_en: string; convocatoria: number | null }[];
    const contar = (k: 'tipo_bien' | 'departamento' | 'fuente_id') => filas.reduce<Record<string, number>>((a, f) => { const v = f[k]; if (v) a[v] = (a[v] ?? 0) + 1; return a; }, {});
    // remates con imagen real (foto del aviso o vista satelital precisa) para la portada
    const destacados = ok(await sb.from('remates').select(COLUMNAS_LISTA).eq('estado', 'vigente').eq('revisado', true)
      .or('imagen_url.not.is.null,geo_precision.eq.direccion,geo_precision.eq.distrito')
      .order('imagen_url', { ascending: true, nullsFirst: false }).order('creado_en', { ascending: false }).limit(12));
    const semana = filas.filter((f) => new Date(f.creado_en).getTime() > Date.now() - 7 * 864e5).length;
    const rebajados = filas.filter((f) => (f.convocatoria ?? 1) >= 2).length;
    return json({ total: filas.length, semana, rebajados, por_tipo: contar('tipo_bien'), por_departamento: contar('departamento'), por_fuente: contar('fuente_id'), destacados }, 200, { 'Cache-Control': 'public, max-age=300' });
  }

  const det = ruta.match(/^\/api\/remates\/([\w-]+)$/);
  if (m === 'GET' && det) {
    const r = ok(await sb.from('remates').select('*').eq('id', det[1]).neq('estado', 'retirado').eq('revisado', true).maybeSingle()) as Record<string, unknown> | null;
    if (!r) return error('No existe', 404);
    const historial = ok(await sb.from('remate_historial').select('fecha, convocatoria, precio_base').eq('remate_id', det[1]).order('fecha'));
    const u = await usuarioDe(req, sb);
    const pro = u ? planVigente(u) === 'pro' : false;
    const costo = r.precio_base ? costoParticipacion({
      fuente: String(r.fuente_id), precio_base: Number(r.precio_base), precio_tasacion: r.precio_tasacion == null ? null : Number(r.precio_tasacion),
      categoria: r.categoria as 'inmueble' | 'mueble',
    }) : null;
    delete r.texto_original;
    return json({
      remate: r, historial, costo,
      riesgo: pro ? fichaRiesgo(r) : { bloqueado: true, mensaje: 'La ficha de riesgo es parte del plan Pro.' },
    });
  }

  if (m === 'GET' && ruta === '/api/fuentes') {
    const filas = ok(await sb.from('cobertura').select('*')) as { nivel: string; nombre: string }[];
    const orden = { facil: 1, medio: 2, dificil: 3 } as Record<string, number>;
    return json(filas.sort((a, b) => orden[a.nivel] - orden[b.nivel] || a.nombre.localeCompare(b.nombre)));
  }

  if (m === 'POST' && ruta === '/api/calculadora') {
    const b = await req.json<Record<string, unknown>>();
    if (!b.precio_base) return error('Falta precio_base');
    return json(costoParticipacion({
      fuente: String(b.fuente ?? 'remaju'), precio_base: Number(b.precio_base), precio_tasacion: b.precio_tasacion ? Number(b.precio_tasacion) : null,
      oferta: b.oferta ? Number(b.oferta) : undefined, categoria: b.categoria === 'mueble' ? 'mueble' : 'inmueble',
    }));
  }

  // ---------- con sesión ----------
  if (m === 'POST' && ruta === '/api/mp/aviso') {
    // aviso (webhook) de Mercado Pago: tipo e id vienen en la URL o en el cuerpo
    const cuerpo = await req.json<{ type?: string; action?: string; data?: { id?: string } }>().catch(() => ({} as { type?: string; data?: { id?: string } }));
    const tipo = url.searchParams.get('type') ?? url.searchParams.get('topic') ?? cuerpo.type ?? '';
    const id = url.searchParams.get('data.id') ?? url.searchParams.get('id') ?? cuerpo.data?.id ?? '';
    if (!id) return json({ ok: true });
    try { return json({ ok: true, estado: await procesarAvisoMp(env, sb, tipo, String(id)) }); }
    catch (e) { return error((e as Error).message, 500); }
  }
  if (ruta.startsWith('/api/yo') || ruta.startsWith('/api/filtros') || ruta === '/api/aportes' || ruta === '/api/pro/suscribir') {
    const u = await usuarioDe(req, sb);
    if (!u) return error('Inicia sesión', 401);
    const plan = planVigente(u);

    if (m === 'POST' && ruta === '/api/pro/suscribir') {
      try { return json({ url: await crearSuscripcion(env, { id: u.id, email: u.email }, env.APP_URL ?? url.origin) }); }
      catch (e) { return error((e as Error).message, 503); }
    }
    if (m === 'GET' && ruta === '/api/yo') {
      const filtros = ok(await sb.from('filtros').select('*').eq('usuario_id', u.id).order('creado_en'));
      return json({ email: u.email, nombre: u.nombre, plan, plan_vence: u.plan_vence, limite_filtros: LIMITE_FILTROS[plan], filtros });
    }
    if (m === 'POST' && ruta === '/api/filtros') {
      const { count } = await sb.from('filtros').select('id', { count: 'exact', head: true }).eq('usuario_id', u.id).eq('activo', true);
      if ((count ?? 0) >= LIMITE_FILTROS[plan]) return error(plan === 'gratis' ? 'El plan gratis permite 1 alerta. Pasa a Pro para tener más.' : 'Llegaste al máximo de alertas.', 403);
      const b = await req.json<Record<string, unknown>>();
      const may = (v: unknown) => aLista(v).map((x) => sinTildes(x).toUpperCase());
      const fila = ok(await sb.from('filtros').insert({
        usuario_id: u.id, nombre: String(b.nombre ?? 'Mi alerta').slice(0, 60), tipos: aLista(b.tipos),
        departamentos: may(b.departamentos), provincias: may(b.provincias), distritos: may(b.distritos),
        precio_min: b.precio_min ? Number(b.precio_min) : null, precio_max: b.precio_max ? Number(b.precio_max) : null,
        palabras: String(b.palabras ?? ''), solo_rebajas: Boolean(b.solo_rebajas),
      }).select('id').single()) as { id: string };
      return json({ ok: true, id: fila.id });
    }
    const fid = ruta.match(/^\/api\/filtros\/([\w-]+)$/);
    if (m === 'DELETE' && fid) {
      ok(await sb.from('filtros').delete().eq('id', fid[1]).eq('usuario_id', u.id));
      return json({ ok: true });
    }
    if (m === 'POST' && ruta === '/api/aportes') {
      const form = await req.formData();
      const id = crypto.randomUUID();
      const archivo = form.get('archivo') as unknown as File | null;
      let key: string | null = null;
      if (archivo && typeof archivo !== 'string' && archivo.size) {
        if (archivo.size > 8_000_000) return error('El archivo pesa más de 8 MB');
        key = `${id}/${archivo.name.replace(/[^\w.-]/g, '_')}`;
        ok(await sb.storage.from('aportes').upload(key, await archivo.arrayBuffer(), { contentType: archivo.type }));
      }
      ok(await sb.from('aportes').insert({
        id, usuario_id: u.id, origen: String(form.get('origen') ?? 'otro'),
        url: (form.get('url') as string) || null, texto: (form.get('texto') as string) || null, archivo_key: key,
      }));
      ctxW.waitUntil(procesarAporteGuardado(env, sb, id).catch((e) => console.log('aporte', e)));
      return json({ ok: true, id, mensaje: 'Gracias. Lo leemos en unos segundos y, si es un remate con datos suficientes, aparecerá en la app.' });
    }
  }

  // ---------- robot de Perú ----------
  if (ruta.startsWith('/api/robot/')) {
    if (!env.ROBOT_TOKEN || req.headers.get('X-Robot-Token') !== env.ROBOT_TOKEN) return error('No autorizado', 401);
    if (m === 'GET' && ruta === '/api/robot/tareas') {
      const fuentes = (ok(await sb.from('fuentes').select('id').eq('activa', true).eq('via', 'robot_peru')) as { id: string }[]).map((f) => f.id);
      const muestras = (ok(await sb.from('robot_muestras').select('url').eq('pendiente', true).like('url', 'http%')) as { url: string }[]).map((x) => x.url);
      // remates de REMAJU que ya tienen su detalle leído (el robot no los vuelve a abrir)
      const conDetalle = (ok(await sb.from('remates').select('clave_externa').eq('fuente_id', 'remaju').not('precio_tasacion', 'is', null).limit(5000)) as { clave_externa: string }[]).map((r) => r.clave_externa);
      // catálogos PDF que el robot descarga desde Perú y manda para leer aquí
      const pdfs = fuentes.includes('bbva') ? CATALOGOS_BBVA.map((c) => ({ fuente: 'bbva', url: c.url })) : [];
      return json({ fuentes, muestras, remaju_con_detalle: conDetalle, pdfs });
    }
    if (m === 'POST' && ruta === '/api/robot/remates') {
      const b = await req.json<{ fuente: string; items: RemateNuevo[]; error?: string; lista_completa?: boolean }>();
      const fuente = ok(await sb.from('fuentes').select('id').eq('id', b.fuente).eq('via', 'robot_peru').maybeSingle());
      if (!fuente) return error('Fuente no asignada al robot', 400);
      const nuevos: string[] = []; const rebajas: string[] = [];
      // una ficha que ya tiene su detalle no se pisa con los datos cortos de la portada
      const conDetalle = new Set((ok(await sb.from('remates').select('clave_externa').eq('fuente_id', b.fuente).not('precio_tasacion', 'is', null).limit(5000)) as { clave_externa: string }[]).map((r) => r.clave_externa));
      for (const it of (b.items ?? []).slice(0, 2000)) {
        if (!it?.titulo || !it?.clave_externa) continue;
        if (it.precio_tasacion == null && conDetalle.has(it.clave_externa)) continue;
        const g = await guardarRemate(sb, { ...it, fuente_id: b.fuente });
        if (g.cambio === 'nuevo') nuevos.push(g.id);
        if (g.cambio === 'rebaja') rebajas.push(g.id);
      }
      // catálogos de venta: lo que ya no aparece en la lista se dio de baja (se vendió o se retiró)
      if (b.lista_completa && !b.error && (b.items?.length ?? 0) > 0) {
        const vivos = new Set(b.items.map((i) => i.clave_externa));
        const previos = ok(await sb.from('remates').select('id, clave_externa').eq('fuente_id', b.fuente).eq('estado', 'vigente')) as { id: string; clave_externa: string }[];
        const bajas = previos.filter((p) => !vivos.has(p.clave_externa)).map((p) => p.id);
        if (bajas.length) ok(await sb.from('remates').update({ estado: 'vencido' }).in('id', bajas));
      }
      ok(await sb.from('fuentes').update({
        ultima_corrida: new Date().toISOString(), ultimo_estado: b.error ? `error: ${b.error.slice(0, 250)}` : 'ok', ultimos_nuevos: nuevos.length,
      }).eq('id', b.fuente));
      ok(await sb.from('robot_corridas').insert({ fuente: b.fuente, encontrados: b.items?.length ?? 0, error: b.error ?? null }));
      ctxW.waitUntil(cruzar(sb, nuevos, rebajas).then((a) => avisarInmediatos(env, a)));
      return json({ ok: true, nuevos: nuevos.length, rebajas: rebajas.length });
    }
    if (m === 'POST' && ruta === '/api/robot/avisos') {
      // avisos de texto (El Peruano): la app los lee con IA y guarda las fichas
      const b = await req.json<{ fuente: string; avisos: { codigo: string; texto: string; url: string | null }[]; fin?: boolean; modalidad?: string; entidad?: string }>();
      const fuente = ok(await sb.from('fuentes').select('id').eq('id', b.fuente).eq('via', 'robot_peru').maybeSingle());
      if (!fuente) return error('Fuente no asignada al robot', 400);
      const ai = env.AI;
      const nuevos: string[] = []; const rebajas: string[] = []; let guardados = 0;
      for (const a of (b.avisos ?? []).slice(0, 20)) {
        if (!a?.texto || (!b.modalidad && !/remat|subasta/i.test(a.texto))) continue;
        const { bienes: crudos } = await extraerBienes(a.texto, ai);
        // precios en tablas "BIEN n", fechas 28/11/2026 y clave por contenido (avisos repetidos en varios días)
        const bienes = completarDesdeAviso(a.texto, crudos);
        for (const [i, bien] of bienes.entries()) {
          // decisión automática, sin revisión manual: un aviso con remate ya pasado o sin datos útiles se descarta;
          // con precio (y lugar o fecha próxima), o con lugar y fecha próxima, se publica
          const { clave: _c, ...datos } = bien;
          const fila = completar({ ...datos, fuente_id: b.fuente, clave_externa: 'x' } as RemateNuevo);
          const decision = decidirAviso(fila, new Date());
          if (decision === 'descartar') continue;
          const completo = true;
          const g = await guardarRemate(sb, {
            ...datos, fuente_id: b.fuente, clave_externa: b.fuente === 'el_peruano' ? bien.clave : `${a.codigo}-${i}`, url_fuente: a.url ?? 'https://diariooficial.elperuano.pe/RematesJudiciales',
            modalidad: b.modalidad ?? bien.modalidad ?? 'Judicial', entidad: bien.entidad ?? b.entidad ?? null, revisado: true, confianza: 0.8,
          });
          guardados++;
          if (g.cambio === 'nuevo' && completo) nuevos.push(g.id);
          if (g.cambio === 'rebaja') rebajas.push(g.id);
        }
      }
      if (b.fin) ok(await sb.from('fuentes').update({ ultima_corrida: new Date().toISOString(), ultimo_estado: 'ok' }).eq('id', b.fuente));
      ctxW.waitUntil(cruzar(sb, nuevos, rebajas).then((x) => avisarInmediatos(env, x)));
      return json({ ok: true, guardados });
    }
    if (m === 'POST' && ruta === '/api/robot/pdf') {
      // catálogo PDF descargado por el robot (BBVA): se lee aquí con Workers AI
      const b = await req.json<{ fuente: string; url: string; base64: string; fin?: boolean }>();
      const fuente = ok(await sb.from('fuentes').select('id').eq('id', b.fuente).eq('via', 'robot_peru').maybeSingle());
      if (!fuente) return error('Fuente no asignada al robot', 400);
      const cat = CATALOGOS_BBVA.find((c) => c.url === b.url) ?? { url: b.url };
      const bytes = Uint8Array.from(atob(b.base64), (c) => c.charCodeAt(0));
      const ctx = crearCtx(env);
      const paginas = await textoPdf(bytes, ctx.ai);
      const opts = { id: b.fuente, entidad: ENTIDAD_BBVA };
      const items = ctx.ai ? await porIa(paginas, cat, opts, ctx) : paginas.flatMap((p) => porCodigos(p, cat, opts));
      const nuevos: string[] = []; const rebajas: string[] = [];
      for (const it of items) {
        const g = await guardarRemate(sb, it);
        if (g.cambio === 'nuevo') nuevos.push(g.id);
        if (g.cambio === 'rebaja') rebajas.push(g.id);
      }
      if (b.fin) ok(await sb.from('fuentes').update({ ultima_corrida: new Date().toISOString(), ultimo_estado: 'ok' }).eq('id', b.fuente));
      ctxW.waitUntil(cruzar(sb, nuevos, rebajas).then((x) => avisarInmediatos(env, x)));
      return json({ ok: true, inmuebles: items.length, nuevos: nuevos.length });
    }
    if (m === 'POST' && ruta === '/api/robot/muestra') {
      const b = await req.json<{ url: string; status: number; contenido: string }>();
      ok(await sb.from('robot_muestras').upsert({ url: String(b.url).slice(0, 500), pendiente: false, status: b.status, contenido: String(b.contenido ?? '').slice(0, 400_000), actualizado: new Date().toISOString() }));
      return json({ ok: true });
    }
    return error('Ruta no encontrada', 404);
  }

  // ---------- administración ----------
  if (ruta.startsWith('/api/admin')) {
    if (!esAdmin(req, env)) return error('No autorizado', 401);
    if (m === 'GET' && ruta === '/api/admin/pendientes') {
      const remates = ok(await sb.from('remates').select('id, fuente_id, titulo, tipo_bien, departamento, distrito, precio_base, moneda, fecha_remate, confianza, url_fuente, texto_original')
        .eq('revisado', false).eq('estado', 'vigente').order('creado_en', { ascending: false }).limit(100));
      const aportes = ok(await sb.from('aportes').select('*').eq('estado', 'pendiente').order('creado_en', { ascending: false }).limit(100));
      return json({ remates, aportes });
    }
    const acc = ruta.match(/^\/api\/admin\/remates\/([\w-]+)\/(aprobar|rechazar|editar)$/);
    if (m === 'POST' && acc) {
      if (acc[2] === 'rechazar') ok(await sb.from('remates').update({ estado: 'retirado' }).eq('id', acc[1]));
      else {
        const b = acc[2] === 'editar' ? await req.json<Record<string, unknown>>() : {};
        const permitidos = ['titulo', 'tipo_bien', 'departamento', 'provincia', 'distrito', 'direccion', 'precio_base', 'precio_tasacion', 'moneda', 'convocatoria', 'fecha_remate', 'entidad', 'expediente'];
        const cambios = Object.fromEntries(Object.entries(b).filter(([k]) => permitidos.includes(k)));
        ok(await sb.from('remates').update({ ...cambios, revisado: true, actualizado_en: new Date().toISOString() }).eq('id', acc[1]));
        ctxW.waitUntil(cruzar(sb, [acc[1]], []).then((a) => avisarInmediatos(env, a)));
      }
      return json({ ok: true });
    }
    const ap = ruta.match(/^\/api\/admin\/aportes\/([\w-]+)\/procesar$/);
    if (m === 'POST' && ap) return json(await procesarAporteGuardado(env, sb, ap[1]));

    if (m === 'POST' && ruta === '/api/admin/foto') {
      // vuelve a generar una foto referencial (otra semilla) si la anterior no gustó
      const clave = url.searchParams.get('clave') ?? '';
      // con semilla sale otra versión; si el modelo la rechaza, se genera sin semilla
      const bytes = await generarFoto(env, clave, Math.floor(Math.random() * 1e9)).catch(() => generarFoto(env, clave));
      return json({ ok: true, clave, bytes });
    }
    if (m === 'POST' && ruta === '/api/admin/geo') {
      const log: string[] = [];
      const n = await geocodificarPendientes(sb, uaGeo(env), Math.min(150, Number(url.searchParams.get('max') ?? 100) || 100), (x) => log.push(x));
      return json({ ubicados: n, log });
    }
    if (m === 'POST' && ruta === '/api/admin/correr') {
      const solo = url.searchParams.get('fuente');
      const log: string[] = [];
      const { lista, guardarHuellas } = await recolectores(sb);
      const resumen = await correr(sb, crearCtx(env, log), solo ? lista.filter((r) => r.id === solo) : lista);
      await guardarHuellas();
      const avisos = await cruzar(sb, resumen.flatMap((r) => r.nuevos), resumen.flatMap((r) => r.rebajas));
      await avisarInmediatos(env, avisos);
      return json({ resumen: resumen.map((r) => ({ ...r, nuevos: r.nuevos.length, rebajas: r.rebajas.length })), avisos: avisos.length, log });
    }
    if (m === 'POST' && ruta === '/api/admin/boletin') {
      // procesar a mano un boletín de El Peruano (o cualquier PDF de avisos)
      const { url: pdfUrl } = await req.json<{ url: string }>();
      const ctx = crearCtx(env);
      const avisos = avisosDeRemate((await textoPdf(await ctx.fetchBytes(pdfUrl), ctx.ai)).join('\n'));
      let guardados = 0;
      for (const a of avisos) {
        const { bienes } = await extraerBienes(a.texto, ctx.ai);
        for (const [i, b] of bienes.entries()) {
          await guardarRemate(sb, { ...b, fuente_id: 'el_peruano', clave_externa: `${a.codigo}-${i}`, url_fuente: pdfUrl, url_documento: pdfUrl });
          guardados++;
        }
      }
      return json({ avisos: avisos.length, guardados });
    }
    if (m === 'POST' && ruta === '/api/admin/pdf') {
      // PDF subido a mano: boletín de El Peruano o catálogo de un banco que bloquea robots
      const form = await req.formData();
      const archivo = form.get('archivo') as unknown as File | null;
      if (!archivo || typeof archivo === 'string') return error('Falta el PDF');
      const fuente = String(form.get('fuente') ?? 'el_peruano');
      const entidad = String(form.get('entidad') ?? '') || (fuente === 'bbva' ? 'BBVA – Inmuebles y Recuperaciones (IRBSA)' : 'El Peruano');
      const ctx = crearCtx(env);
      const paginas = await textoPdf(new Uint8Array(await archivo.arrayBuffer()), ctx.ai);
      let guardados = 0;
      if (fuente === 'el_peruano') {
        for (const a of avisosDeRemate(paginas.join('\n'))) {
          const { bienes } = await extraerBienes(a.texto, ctx.ai);
          for (const [i, b] of bienes.entries()) {
            await guardarRemate(sb, { ...b, fuente_id: 'el_peruano', clave_externa: `${a.codigo}-${i}`, modalidad: b.modalidad ?? (a.judicial ? 'Judicial' : 'Extrajudicial') });
            guardados++;
          }
        }
      } else {
        const cat = { url: archivo.name };
        const opts = { id: fuente === 'bbva' ? 'bbva' : 'bancos_otros', entidad };
        const items = ctx.ai ? await porIa(paginas, cat, opts, ctx) : paginas.flatMap((p) => porCodigos(p, cat, opts));
        for (const it of items) { await guardarRemate(sb, { ...it, url_fuente: null, url_documento: null }); guardados++; }
      }
      return json({ guardados });
    }
    if (m === 'POST' && ruta === '/api/admin/config') {
      const b = await req.json<{ clase: string; entidad: string; url: string; tipo_bien?: string }>();
      if (!['catalogo_pdf', 'pagina_vigilada'].includes(b.clase) || !b.url || !b.entidad) return error('Datos incompletos');
      const id = idEstable(b.clase, b.url);
      ok(await sb.from('fuentes_config').upsert({ id, clase: b.clase, entidad: b.entidad, url: b.url, tipo_bien: b.tipo_bien || null }));
      return json({ ok: true, id });
    }
    if (m === 'GET' && ruta === '/api/admin/config') {
      return json(ok(await sb.from('fuentes_config').select('*').order('clase').order('entidad')));
    }
    if (m === 'POST' && ruta === '/api/admin/plan') {
      const b = await req.json<{ email: string; plan: 'gratis' | 'pro'; meses?: number }>();
      const vence = b.plan === 'pro' ? new Date(Date.now() + (b.meses ?? 1) * 30 * 864e5).toISOString() : null;
      const filas = ok(await sb.from('perfiles').update({ plan: b.plan, plan_vence: vence }).eq('email', b.email.toLowerCase()).select('id')) as unknown[];
      if (!filas.length) return error('No hay un usuario con ese correo', 404);
      return json({ ok: true, plan_vence: vence });
    }
    if (m === 'POST' && ruta === '/api/admin/fuente') {
      const b = await req.json<{ id: string; activa: boolean }>();
      ok(await sb.from('fuentes').update({ activa: b.activa }).eq('id', b.id));
      return json({ ok: true });
    }
  }
  return error('Ruta no encontrada', 404);
}

async function procesarAporteGuardado(env: Env, sb: SupabaseClient, id: string) {
  const a = ok(await sb.from('aportes').select('*').eq('id', id).maybeSingle()) as { id: string; texto: string | null; url: string | null; origen: string | null; archivo_key: string | null } | null;
  if (!a) return { error: 'no existe' };
  let archivo: { bytes: Uint8Array; tipo: string } | null = null;
  if (a.archivo_key) {
    const { data } = await sb.storage.from('aportes').download(a.archivo_key);
    if (data) archivo = { bytes: new Uint8Array(await data.arrayBuffer()), tipo: data.type ?? '' };
  }
  const items = await procesarAporte({ ...a, archivo }, crearCtx(env));
  const ids: string[] = [];
  // también sin revisión manual: con los mismos criterios que los avisos del Boletín
  for (const it of items) {
    if (decidirAviso(completar(it), new Date()) === 'descartar') continue;
    ids.push((await guardarRemate(sb, { ...it, revisado: true, confianza: 0.6 })).id);
  }
  ok(await sb.from('aportes').update({ estado: ids.length ? 'procesado' : 'rechazado', remate_id: ids[0] ?? null }).eq('id', id));
  return { remates: ids.length, ids };
}

/** Señales de riesgo a revisar antes de ofertar (no reemplaza a un abogado). */
export function fichaRiesgo(r: Record<string, unknown>) {
  const senales: { nivel: 'alto' | 'medio' | 'info'; texto: string }[] = [];
  const grav = String(r.gravamenes ?? '');
  if (grav) senales.push({ nivel: 'medio', texto: `Tiene cargas inscritas: ${grav.slice(0, 200)}. Las anteriores al embargo pueden no levantarse.` });
  if (r.ocupado === 'si') senales.push({ nivel: 'alto', texto: 'El bien está ocupado: puede requerir un proceso de desalojo.' });
  else if (r.ocupado !== 'no') senales.push({ nivel: 'medio', texto: 'No se sabe si está ocupado. Visítalo antes de ofertar.' });
  if (r.categoria === 'inmueble') senales.push({ nivel: 'info', texto: 'Pide la partida registral en SUNARP (copia literal) y revisa los asientos de cargas.' });
  if (r.fuente_id === 'remaju' || r.fuente_id === 'el_peruano') {
    senales.push({ nivel: 'info', texto: 'Revisa el expediente: un vicio en el proceso puede anular el remate. Considera consultar a un abogado.' });
  }
  if (r.fuente_id === 'sunat_tributos') senales.push({ nivel: 'info', texto: 'SUNAT vende "como está y donde está": no hay reclamos después.' });
  if (Number(r.confianza) < 0.8) senales.push({ nivel: 'medio', texto: 'Parte de estos datos se leyó automáticamente de un aviso. Confírmalos en la fuente oficial.' });
  if (r.convocatoria && Number(r.convocatoria) >= 2) senales.push({ nivel: 'info', texto: `Está en ${r.convocatoria}ª convocatoria: ya no se vendió antes y el precio base bajó.` });
  return { senales };
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const img = url.pathname.match(/^\/img\/([a-z-]+\.jpg)$/);
    if (img) return servirFoto(env, img[1]);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, ctx); } catch (e) { console.log(e); return error('Error interno', 500); }
    }
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Alerta Remates', { status: 200 });
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const sb = supabaseServicio(env);
    if (event.cron === '0 12 * * *') {
      // 7 a. m. Lima: correo diario del plan Pro (lo nuevo y las rebajas de las dos corridas del día anterior)
      for (const [email, lista] of await pendientesResumen(sb, 'diario')) {
        if (await enviarCorreo(env, email, asuntoDiario(lista), htmlDiario(lista, env.APP_URL ?? ''))) await marcarResumenEnviado(sb, email, 'diario');
      }
      return;
    }
    if (event.cron === '0 13 * * 1') {
      // lunes 8 a. m. Lima: resumen semanal del plan gratis
      for (const [email, lista] of await pendientesResumen(sb, 'resumen')) {
        if (await enviarCorreo(env, email, `Tu resumen semanal: ${lista.length} remate(s)`, htmlResumen(lista, env.APP_URL ?? ''))) await marcarResumenEnviado(sb, email, 'resumen');
      }
      return;
    }
    // todos los días: recolectar y avisar
    const { lista, guardarHuellas } = await recolectores(sb);
    const resumen = await correr(sb, crearCtx(env), lista);
    await guardarHuellas();
    const avisos = await cruzar(sb, resumen.flatMap((r) => r.nuevos), resumen.flatMap((r) => r.rebajas));
    ctx.waitUntil(avisarInmediatos(env, avisos));
    // ubicar en el mapa los remates nuevos (un pedido por segundo a OpenStreetMap)
    await geocodificarPendientes(sb, uaGeo(env), 60).catch(() => 0);
  },
};
