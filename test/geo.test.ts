import { expect, test } from 'vitest';
import { consultas, limpiarDireccion } from '../src/core/geo';

test('dirección limpia y consultas de lo preciso a lo general', () => {
  expect(limpiarDireccion('Av. Santa Gertrudis N° 462, Cercado, inscrito en la PE N° 40508201')).toBe('Av. Santa Gertrudis N° 462, Cercado');
  expect(limpiarDireccion('San Sebastián, Villa Aeronáutica, Talara Alta, Talara, Pariñas, Talara, Piura, 20811, Perú')).toBeNull();
  const q = consultas({ id: 'x', titulo: '', direccion: 'Mz. Q Lote 11, centro poblado Lomo Largo', distrito: 'SUNAMPE', provincia: 'CHINCHA', departamento: 'ICA' });
  expect(q.map((x) => x[1])).toEqual(['direccion', 'distrito', 'provincia', 'departamento']);
  expect(q[1][0]).toBe('SUNAMPE, CHINCHA, ICA');
});

test('sin ubicación: la sede del juzgado', () => {
  const q = consultas({ id: 'y', titulo: 'Remate judicial de inmueble (simple) – YURIMAGUAS', entidad: 'Corte Superior de Justicia – YURIMAGUAS', direccion: null, distrito: null, provincia: null, departamento: null });
  expect(q).toEqual([['YURIMAGUAS, Perú', 'provincia']]);
});

test('foto principal de una página', async () => {
  const { fotoDePagina } = await import('../src/core/html');
  expect(fotoDePagina('<meta property="og:image" content="https://cdn.www.gob.pe/uploads/foto-subasta.jpg">', 'https://www.gob.pe/x')).toBe('https://cdn.www.gob.pe/uploads/foto-subasta.jpg');
  expect(fotoDePagina('<img src="/sites/logo.png"><img src="/sites/default/files/casa.jpg">', 'https://rematestributarios.sunat.gob.pe/node/1')).toBe('https://rematestributarios.sunat.gob.pe/sites/default/files/casa.jpg');
  expect(fotoDePagina('<p>sin fotos</p>', 'https://a.pe')).toBeNull();
});
