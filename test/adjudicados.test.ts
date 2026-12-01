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

test('lotes del Remate de Aduanas', async () => {
  const { parseListadoAduanas, categoriasAduanas } = await import('../src/fuentes/sunat-aduanas');
  const html = `<a href='JavaScript:GoCategoria( 1, "006")'>x</a><font face=verdana size=2><b><a href='JavaScript:GoProducto(2026, "118", "000332")'>ROLLOS DE TELA</a></b></font><font>...</font>
  <a href='JavaScript:GoProducto(2026, "118", "000332")'><img src='Remate?accion=visualizarImagen&stCodClave=1182026000332'></a>
  <font size=1>Precio Base D&oacute;lares (*) :&nbsp;</font> US$35591 (S/.123323 al T.C 3.465) Cantidad de ofertas:&nbsp; 0 Tiempo restante:&nbsp; 0 dias 13 horas 24 minutos
  <a href='JavaScript:GoProducto(2026, "974", "000044")'>ECOENVASES PARA ALIMENTOS C/TAPA</a> US$100 Tiempo restante: 2 dias 0 horas 0 minutos`;
  const lotes = parseListadoAduanas(html, new Date('2026-11-30T06:00:00Z'));
  expect(lotes).toHaveLength(2);
  expect(lotes[0]).toMatchObject({ clave_externa: '118-2026-000332', titulo: 'Rollos de tela', precio_base: 123323, moneda: 'PEN', departamento: 'CALLAO' });
  expect(lotes[0].fecha_remate).toBe('2026-11-30T19:24:00.000Z');
  expect(lotes[0].imagen_url).toContain('stCodClave=1182026000332');
  expect(lotes[1]).toMatchObject({ precio_base: 100, moneda: 'USD' });
  expect(categoriasAduanas(html)).toEqual(['006']);
});

test('tabla de categoría de Aduanas', async () => {
  const { parseListadoAduanas } = await import('../src/fuentes/sunat-aduanas');
  const html = `<tr><td><a href='JavaScript:GoProducto("2026","118","000296","")'><img src=x></a></td><td>000296</td><td><a href='JavaScript:GoProducto("2026","118","000296","")'>ECOENVASES PARA ALIMENTOS C/TAPA</a></td><td>3467</td><td>0</td><td>30/11/2026</td></tr>
  <tr><td><a href='JavaScript:GoProducto("2026","154","000017","")'>RELOJES DE PULSERA PARA DAMA, VARON Y NIÑO</a></td><td>2438</td><td>0</td><td>03/12/2026</td></tr>`;
  const [a, b] = parseListadoAduanas(html, new Date('2026-11-30T06:00:00Z'));
  expect(a).toMatchObject({ clave_externa: '118-2026-000296', precio_base: 3467, moneda: 'USD', departamento: 'CALLAO' });
  expect(a.fecha_remate?.slice(0, 10)).toBe('2026-12-01');
  expect(b).toMatchObject({ precio_base: 2438, departamento: 'AREQUIPA' });
});
