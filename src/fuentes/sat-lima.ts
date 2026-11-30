import { doc, tablaAFilas } from '../core/html';
import { idEstable, limpiar, parsePrecio, parseFecha } from '../core/normalize';
import type { Ctx, Recolector, RemateNuevo } from '../core/types';

const URL_REMATES = 'https://www.sat.gob.pe/websitev9/RematesVehicularSAT';

/** SAT de Lima – relación de vehículos a rematar (tabla HTML). */
export const satLima: Recolector = {
  id: 'sat_lima',
  nivel: 'facil',
  async recolectar(ctx: Ctx) {
    let html: string;
    try {
      html = await ctx.fetchText(URL_REMATES);
    } catch (e) {
      // el SAT retira la página entre remates: un 404 significa que no hay remate vehicular vigente
      if (/HTTP 404/.test((e as Error).message)) { ctx.log('sat_lima: sin remate vehicular vigente'); return []; }
      throw e;
    }
    const lista = parseTablaVehiculos(html, URL_REMATES);
    ctx.log(`sat_lima: ${lista.length} vehículos`);
    return lista;
  },
};

export function parseTablaVehiculos(html: string, url: string): RemateNuevo[] {
  const d = doc(html);
  const fechaPagina = parseFecha(d.body?.textContent?.match(/remate[^.]{0,80}?(\d{1,2}\s+de\s+[a-z]+\s+(?:de(?:l)?\s+)?\d{4}|\d{1,2}\/\d{1,2}\/\d{4})/i)?.[1]);
  const out: RemateNuevo[] = [];
  for (const tabla of d.querySelectorAll('table')) {
    for (const f of tablaAFilas(tabla)) {
      const col = (...k: string[]) => { const key = Object.keys(f).find((h) => k.some((x) => h.includes(x))); return key ? f[key] : ''; };
      const placa = col('placa');
      const precio = col('precio base', 'base', 'precio');
      if (!placa && !precio) continue;
      const desc = [col('clase', 'tipo'), col('marca'), col('modelo'), col('año', 'ano'), placa && `placa ${placa}`].filter(Boolean).join(' ');
      out.push({
        fuente_id: 'sat_lima',
        clave_externa: placa || idEstable(desc, precio),
        titulo: limpiar(desc) || `Vehículo ${placa}`,
        tipo_bien: 'vehiculo',
        departamento: 'LIMA', provincia: 'LIMA',
        direccion: col('depósito', 'deposito', 'ubicación') || null,
        precio_base: parsePrecio(precio).valor,
        fecha_remate: parseFecha(col('fecha')) ?? fechaPagina,
        modalidad: 'Viva voz – presencial',
        entidad: 'SAT de Lima',
        url_fuente: url,
      });
    }
  }
  return out;
}
