import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { tarjetaAdjudicado } from '../src/fuentes/bbva-adjudicados';

test('tarjeta de propiedadesenremate.pe', () => {
  const html = readFileSync(new URL('./muestras/adjudicado-tarjeta.html', import.meta.url), 'utf8');
  const it = tarjetaAdjudicado(html.split(/<div class="item-wrap\b/)[1])!;
  expect(it.clave_externa).toBe('bbva-adj-IC-1087-2');
  expect(it.titulo).toBe('Departamento Flat en Parque 43 (IC-1087-2)');
  expect(it.precio_base).toBe(109516);
  expect(it.moneda).toBe('PEN');
  expect([it.distrito, it.provincia, it.departamento]).toEqual(['PARIÑAS', 'TALARA', 'PIURA']);
  expect(it.area_m2).toBe(165.5);
  expect(it.tipo_bien).toBe('departamento');
  expect(it.revisado).toBe(true);
});
