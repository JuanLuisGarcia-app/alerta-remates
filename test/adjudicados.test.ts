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

test('tarjeta con foto', () => {
  const html = '<div class="item-wrap x"><div class="listing-thumb"><a href="#"><img fetchpriority="high" src="https://propiedadesenremate.pe/wp-content/uploads/2-8-584x438.jpg" /></a></div><h2 class="item-title mb-2"><a href="https://propiedadesenremate.pe/propiedad/ic-1-1/">Se Vende Casa en X &#8211; IC-1-1</a></h2><span class="price">S/200,000</span><address class="item-address"><span>A, B, Lima, Perú</span></address>';
  expect(tarjetaAdjudicado(html.split(/<div class="item-wrap\b/)[1])!.imagen_url).toBe('https://propiedadesenremate.pe/wp-content/uploads/2-8-584x438.jpg');
});
