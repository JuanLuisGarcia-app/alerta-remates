import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { completarDesdeAviso } from '../src/core/avisos';

const texto = readFileSync(new URL('./muestras/aviso-varios-bienes.txt', import.meta.url), 'utf8');

test('aviso con varios bienes: precios de la tabla, fecha y clave por contenido', () => {
  const [d301, e86] = completarDesdeAviso(texto, [
    { titulo: 'Departamento 301', direccion: 'Av. Santa Gertrudis N° 462, Cercado', tipo_bien: 'departamento' },
    { titulo: 'Estacionamiento 86', direccion: null, tipo_bien: 'estacionamiento' },
  ]);
  expect(d301.precio_base).toBe(22862.5);
  expect(d301.precio_tasacion).toBe(34293.76);
  expect(d301.moneda).toBe('USD');
  expect(d301.fecha_remate?.slice(0, 10)).toBe('2026-11-28');
  expect(e86.precio_base).toBe(4701.96);
  // el mismo aviso publicado otro día da la misma clave
  const [otra] = completarDesdeAviso(`Aviso repetido. ${texto}`, [{ titulo: 'Departamento 301' }]);
  expect(otra.clave).toBe(d301.clave);
});

test('decisión automática de avisos', async () => {
  const { decidirAviso } = await import('../src/core/avisos');
  const hoy = new Date('2026-11-30T12:00:00Z');
  const base = { fuente_id: 'el_peruano', clave_externa: 'x', titulo: 't' };
  expect(decidirAviso({ ...base, precio_base: 9000, fecha_remate: '2026-11-28T05:00:00Z', departamento: 'LIMA' }, hoy)).toBe('descartar');
  expect(decidirAviso({ ...base, precio_base: 9000, departamento: 'LIMA' }, hoy)).toBe('publicar');
  expect(decidirAviso({ ...base, departamento: 'LIMA', fecha_remate: '2026-12-10T05:00:00Z' }, hoy)).toBe('publicar');
  expect(decidirAviso({ ...base, precio_base: 14745, fecha_remate: '2027-01-07T05:00:00Z' }, hoy)).toBe('publicar');
  expect(decidirAviso({ ...base, departamento: 'LIMA' }, hoy)).toBe('descartar');
});
