import { describe, expect, it } from 'vitest';
import { coincide, filtroDeFila } from '../src/alertas/motor';
import { costoParticipacion, precioBaseJudicial } from '../src/core/dinero';
import { porReglas } from '../src/core/extraer';
import { detectarConvocatoria, detectarTipo, detectarUbicacion, parseFecha, parsePrecio } from '../src/core/normalize';
import { filaRemate } from '../src/core/store';
import type { Ctx } from '../src/core/types';
import { porCodigos } from '../src/fuentes/catalogos-pdf';
import { avisosDeRemate, fechaBoletin } from '../src/fuentes/el-peruano';
import { bienesDeNota, notasDeListado } from '../src/fuentes/gobpe';
import { parseDetalleRemaju, parsePortada } from '../src/fuentes/remaju';
import { parseTablaVehiculos } from '../src/fuentes/sat-lima';
import { enlacesNodo, parseDetalle } from '../src/fuentes/sunat-tributos';
import { pgLocal } from './pg-local';
import * as M from './muestras';

const ctxFalso = (paginas: Record<string, string>): Ctx => ({
  fetchText: async (url) => {
    const k = Object.keys(paginas).find((p) => url.includes(p));
    if (!k) throw new Error(`sin muestra para ${url}`);
    return paginas[k];
  },
  fetchBytes: async () => new Uint8Array(),
  hoy: new Date('2026-11-20T15:00:00Z'),
  log: () => {},
});

describe('normalizar', () => {
  it('precios en varios formatos', () => {
    expect(parsePrecio('S/ 1,062,834.09')).toEqual({ valor: 1062834.09, moneda: 'PEN' });
    expect(parsePrecio('USD 64,036,42')).toEqual({ valor: 64036.42, moneda: 'USD' });
    expect(parsePrecio('Oferta: USD 36,200')).toEqual({ valor: 36200, moneda: 'USD' });
    expect(parsePrecio('S/. 3.900,50').valor).toBe(3900.5);
    expect(parsePrecio('43625.55').valor).toBe(43625.55);
  });
  it('fechas en español e inglés', () => {
    expect(parseFecha('Mié, 25/11/2026 - 12:30')).toBe('2026-11-25T12:30:00-05:00');
    expect(parseFecha('Martes 16 de Junio de 2026')).toBe('2026-06-16T00:00:00-05:00');
    expect(parseFecha('Friday, 27 November 2026')).toBe('2026-11-27T00:00:00-05:00');
    expect(parseFecha('15 de diciembre de 2026 a las 10:00 horas')).toBe('2026-12-15T10:00:00-05:00');
  });
  it('ubicación, tipo y convocatoria', () => {
    expect(detectarUbicacion('JIRON ADOLFO VIERA N° 232 DISTRITO DE CHORRILLOS PROVINCIA Y DEPARTAMENTO DE LIMA'))
      .toEqual({ departamento: 'LIMA', provincia: 'LIMA', distrito: 'CHORRILLOS' });
    expect(detectarUbicacion('Calle Lima 345, distrito de Castilla, provincia de Piura, departamento de Piura').departamento).toBe('PIURA');
    expect(detectarUbicacion('TRUJILLO- TRUJILLO').departamento).toBe('LA LIBERTAD');
    expect(detectarTipo('SECCION N° 7 (ESTACIONAMIENTO 7) SOTANO')).toBe('estacionamiento');
    expect(detectarTipo('Terreno urbano en Carabayllo')).toBe('terreno');
    expect(detectarConvocatoria('Segunda convocatoria')).toBe(2);
  });
});

describe('fuentes fáciles', () => {
  it('SUNAT: listado y detalle', () => {
    expect(enlacesNodo(M.SUNAT_LISTADO)).toEqual(['2578', '2530']);
    const r = parseDetalle(M.SUNAT_DETALLE, '2578');
    expect(r.precio_base).toBe(43625.55);
    expect(r.precio_tasacion).toBe(60035.16);
    expect(r.convocatoria).toBe(1);
    expect(r.fecha_remate).toBe('2026-11-25T12:30:00-05:00');
    expect(r.departamento).toBe('LIMA');
    expect(r.expediente).toContain('0230067071565');
    expect(r.url_documento).toMatch(/1230\.pdf$/);
  });
  it('SUNAT: ficha con etiquetas solo en texto', () => {
    const r = parseDetalle(M.SUNAT_DETALLE_TEXTO, '9');
    expect(r).toMatchObject({ precio_base: 43625.55, precio_tasacion: 60035.16, convocatoria: 2, departamento: 'LIMA', fecha_remate: '2026-11-25T12:30:00-05:00', modalidad: 'Sobre cerrado' });
    expect(detectarTipo(r.titulo)).toBe('local');
    expect(detectarTipo('ASENTAMIENTO HUMANO SAN EUSEBIO MZ. A SUB LOTE 11B-2, EN EL DISTRITO DE SAN ANDRES, PROVINCIA DE PISCO Y DEPARTAMENTO DE ICA')).toBe('terreno');
    expect(detectarTipo('Departamento N° 301 en Miraflores')).toBe('departamento');
  });
  it('REMAJU: tarjetas reales con id de remate (misma sede y fecha no se juntan)', () => {
    const l = parsePortada(M.REMAJU_TARJETAS);
    expect(l.map((r) => r.clave_externa)).toEqual(['remate-26267', 'remate-26268']);
    expect(l[0]).toMatchObject({ departamento: 'LORETO', fecha_limite_inscripcion: '2026-12-07T00:00:00-05:00', expediente: 'Convocatoria REMAJU 42230' });
  });
  it('REMAJU: detalle con tasación, base, expediente y convocatoria deducida', () => {
    const r = parseDetalleRemaju(M.REMAJU_DETALLE);
    expect(r).toMatchObject({ precio_tasacion: 175500, precio_base: 117000, convocatoria: 1, expediente: '00605-2021-0-1903-JR-CI-02', departamento: 'LORETO', distrito: 'IQUITOS', provincia: 'MAYNAS' });
    expect(r.entidad).toBe('2° JUZGADO CIVIL - Sede Central – Distrito Judicial de LORETO');
    expect(detectarTipo(r.titulo!)).toBe('terreno');
  });
  it('REMAJU: portada sin repetidos', () => {
    const l = parsePortada(M.REMAJU_PORTADA);
    expect(l).toHaveLength(3);
    expect(l.map((r) => r.departamento)).toEqual(['LORETO', 'LAMBAYEQUE', 'PIURA']);
  });
  it('gob.pe: solo notas de subasta', async () => {
    const notas = notasDeListado(M.GOBPE_LISTADO, 'https://www.gob.pe/institucion/minjus/noticias', /subast/i);
    expect(notas).toHaveLength(1);
    const bienes = await bienesDeNota(M.GOBPE_NOTA, notas[0].id, notas[0].url, 'pronabi', 'PRONABI', ctxFalso({}));
    expect(bienes[0]).toMatchObject({ fecha_remate: '2026-12-15T00:00:00-05:00', tipo_bien: 'vehiculo' });
    // notas de resultados o de subastas ya pasadas no entran
    const pasada = M.GOBPE_NOTA.replace(/15 de diciembre/g, '29 de abril').replace('18 de noviembre', '18 de abril');
    expect(await bienesDeNota(pasada, '2', notas[0].url, 'pronabi', 'PRONABI', ctxFalso({}))).toEqual([]);
    expect(await bienesDeNota('<h1>PRONABI recaudó S/ 7 millones en subasta</h1>', '3', 'x', 'pronabi', 'PRONABI', ctxFalso({}))).toEqual([]);
  });
  it('SAT Lima: tabla de vehículos', () => {
    const l = parseTablaVehiculos(M.SAT_TABLA, 'https://www.sat.gob.pe/x');
    expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({ clave_externa: 'ABC-123', precio_base: 7777.78, tipo_bien: 'vehiculo', fecha_remate: '2026-10-17T00:00:00-05:00' });
  });
});

describe('fuentes medias', () => {
  it('BBVA: corta por código y toma el precio de oferta', () => {
    const l = porCodigos(M.BBVA_PAGINA, { url: 'x.pdf', tipo: 'casa', zona: 'PROVINCIA' }, { id: 'bbva', entidad: 'BBVA' });
    expect(l.map((r) => r.clave_externa)).toEqual(['BC-440-2-AB', 'IC-1232-4']);
    expect(l[0]).toMatchObject({ precio_base: 36200, moneda: 'USD', departamento: 'PIURA' });
    expect(l[1]).toMatchObject({ precio_base: 355000, moneda: 'PEN', departamento: 'LORETO' });
  });
  it('El Peruano: separa avisos y lee el remate sin IA', () => {
    const avisos = avisosDeRemate(M.BOLETIN);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ codigo: '002-2563565-1', judicial: true });
    const b = porReglas(avisos[0].texto)!;
    expect(b).toMatchObject({ precio_base: 60000, precio_tasacion: 90000, moneda: 'USD', convocatoria: 1, departamento: 'PIURA', fecha_remate: '2026-12-15T10:00:00-05:00' });
    expect(b.expediente).toContain('01234-2024');
    expect(fechaBoletin(new Date('2026-11-30T03:00:00Z'))).toBe('20261129'); // aún 29 en Lima
  });
});

describe('dinero', () => {
  it('oblaje y precio base judicial', () => {
    expect(precioBaseJudicial(90000, 1)).toBe(60000);
    expect(precioBaseJudicial(90000, 2)).toBe(51000);
    const c = costoParticipacion({ fuente: 'remaju', precio_base: 60000, precio_tasacion: 90000, categoria: 'inmueble' });
    expect(c.deposito_previo).toBe(9000);
    const s = costoParticipacion({ fuente: 'sunat_tributos', precio_base: 100000, categoria: 'inmueble' });
    expect(s).toMatchObject({ deposito_previo: 30000, comision_martillero: 1500, igv_comision: 270 });
  });
});

describe('base de datos (migración de Supabase)', () => {
  const guardar = async (db: Awaited<ReturnType<typeof pgLocal>>, fila: Record<string, unknown>) =>
    (await db.query<{ c: string }>('select public.guardar_remate($1::jsonb) as c', [JSON.stringify(fila)])).rows[0].c;

  it('guarda, detecta la rebaja por convocatoria y vence lo pasado', async () => {
    const db = await pgLocal();
    const fila = filaRemate(parseDetalle(M.SUNAT_DETALLE, '2578'));
    expect(await guardar(db, fila)).toBe('nuevo');
    expect(await guardar(db, fila)).toBe('igual');
    const rebajado = filaRemate(parseDetalle(M.SUNAT_DETALLE.replace('43625.55', '37081.72').replace('>Primer<', '>Segundo<'), '2578'));
    expect(await guardar(db, rebajado)).toBe('rebaja');
    const hist = await db.query<{ n: number }>(`select count(*)::int as n from remate_historial where remate_id = $1`, [fila.id]);
    expect(hist.rows[0].n).toBe(2);
    const v = await db.query<{ n: number }>(`select public.vencer_pasados('2026-11-26T12:00:00Z') as n`);
    expect(v.rows[0].n).toBe(1);
  });

  it('una ficha aprobada a mano no vuelve a "por revisar"', async () => {
    const db = await pgLocal();
    const fila = filaRemate({ fuente_id: 'aportes', clave_externa: 'a1', titulo: 'Terreno en Sullana', precio_base: 20000, revisado: false });
    await guardar(db, fila);
    await db.query(`update remates set revisado = true where id = $1`, [fila.id]);
    await guardar(db, fila);
    const r = await db.query<{ revisado: boolean }>(`select revisado from remates where id = $1`, [fila.id]);
    expect(r.rows[0].revisado).toBe(true);
  });

  it('crea el perfil al registrarse', async () => {
    const db = await pgLocal();
    await db.query(`insert into auth.users (email, raw_user_meta_data) values ('nuevo@ejemplo.pe', '{"nombre":"Ana"}')`);
    const p = await db.query<{ email: string; nombre: string; plan: string }>(`select email, nombre, plan from perfiles`);
    expect(p.rows[0]).toEqual({ email: 'nuevo@ejemplo.pe', nombre: 'Ana', plan: 'gratis' });
  });
});

describe('alertas', () => {
  const remate = { id: 'x', titulo: 'Casa en Castilla', tipo_bien: 'casa', departamento: 'PIURA', provincia: 'PIURA', distrito: 'CASTILLA',
    precio_base: 60000, moneda: 'USD', convocatoria: 1, fecha_remate: null, fuente_id: 'el_peruano', url_fuente: null, direccion: null, revisado: true };
  it('cruza tipo, lugar, precio (dólares a soles) y rebajas', () => {
    const f = filtroDeFila({ id: 'f', usuario_id: 'u', nombre: 'x', tipos: ['casa'], departamentos: ['Piura'], precio_max: 250000 });
    expect(coincide(remate, f, 'nuevo')).toBe(true);
    expect(coincide({ ...remate, precio_base: 70000 }, f, 'nuevo')).toBe(false); // US$ 70 000 ≈ S/ 262 500
    expect(coincide(remate, { ...f, solo_rebajas: true }, 'nuevo')).toBe(false);
    expect(coincide(remate, { ...f, solo_rebajas: true }, 'rebaja')).toBe(true);
    expect(coincide({ ...remate, revisado: false }, f, 'nuevo')).toBe(false);
  });
});
