import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ordesaAdjudicados, parseOrdesa } from '../src/fuentes/ordesa';
import { fechaVmc, parseListadoVmc } from '../src/fuentes/vmc';

const muestra = (f: string) => readFileSync(new URL(`./muestras/${f}`, import.meta.url), 'utf8');

describe('Grupo Ordesa (adjudicados)', () => {
  const items = parseOrdesa(muestra('ordesa.json'));
  it('lee precio, rebaja, foto y lugar; omite lo vendido', () => {
    expect(items).toHaveLength(5);
    const gamarra = items.find((i) => i.clave_externa === 'ordesa-8735')!;
    expect(gamarra).toMatchObject({ precio_base: 297843, precio_tasacion: 459000, moneda: 'PEN', departamento: 'LIMA', tipo_bien: 'local', area_m2: 37.87 });
    expect(gamarra.imagen_url).toMatch(/^https:\/\/grupoordesa\.eu\//);
    expect(gamarra.titulo).toBe('Local Comercial en Gamarra- La Victoria');
  });
  it('dólares, terreno en hectáreas y sin posesión', () => {
    const loreto = items.find((i) => i.clave_externa === 'ordesa-8596')!;
    expect(loreto).toMatchObject({ precio_base: 184000, moneda: 'USD', departamento: 'LORETO', area_m2: 363 });
    const catacaos = items.find((i) => i.clave_externa === 'ordesa-8458')!;
    expect(catacaos).toMatchObject({ precio_base: 737000, moneda: 'USD', departamento: 'PIURA', tipo_bien: 'terreno', area_m2: 153500, ocupado: 'si' });
    expect(catacaos.titulo).toMatch(/sin posesión/);
  });
  it('no repite lo que ya publica el BBVA', async () => {
    const quedan = await ordesaAdjudicados.depurar!(items, [
      { fuente_id: 'bbva_adjudicados', departamento: 'AYACUCHO', area_m2: 1139.89, precio_base: 2716000 },
      { fuente_id: 'remaju', departamento: 'LIMA', area_m2: 37.87, precio_base: 1 },
    ]);
    expect(quedan.map((i) => i.clave_externa)).not.toContain('ordesa-8634');
    expect(quedan.map((i) => i.clave_externa)).toContain('ordesa-8735');
  });
});

describe('VMC Subastas', () => {
  const hoy = new Date('2026-12-01T20:00:00Z');
  const items = parseListadoVmc(muestra('vmc-listado.html'), '/en-vivo.html', hoy);
  it('lee las tarjetas con fecha, precio y foto permanente', () => {
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ clave_externa: 'vmc-63973', titulo: 'DFSK Glory 2022', tipo_bien: 'vehiculo', precio_base: 4699, moneda: 'USD', fecha_remate: '2026-12-02T13:00:00-05:00', fecha_limite_inscripcion: null });
    expect(items[0].imagen_url).toBe('https://cdn.vmcsubastas.com/images/auction/63973/s_6ab6950bca62d.jpeg');
    expect(items[1]).toMatchObject({ titulo: 'Buick Skylark 1969', imagen_url: null, fecha_limite_inscripcion: '2026-12-03T20:00:00-05:00' });
    expect(items[2].tipo_bien).toBe('mercaderia');
  });
  it('enero visto en diciembre es del año siguiente', () => {
    expect(fechaVmc('lun. 05 ene.', 'Hasta 06:00 PM', hoy)).toBe('2027-01-05T18:00:00-05:00');
  });
});
