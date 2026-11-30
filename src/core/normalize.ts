import type { RemateNuevo, TipoBien } from './types';

export const DEPARTAMENTOS = [
  'AMAZONAS', 'ANCASH', 'APURIMAC', 'AREQUIPA', 'AYACUCHO', 'CAJAMARCA', 'CALLAO', 'CUSCO',
  'HUANCAVELICA', 'HUANUCO', 'ICA', 'JUNIN', 'LA LIBERTAD', 'LAMBAYEQUE', 'LIMA', 'LORETO',
  'MADRE DE DIOS', 'MOQUEGUA', 'PASCO', 'PIURA', 'PUNO', 'SAN MARTIN', 'TACNA', 'TUMBES', 'UCAYALI',
] as const;

/** Ciudades y provincias frecuentes en los avisos que no nombran el departamento. */
const CIUDAD_A_DEPARTAMENTO: Record<string, string> = {
  CHICLAYO: 'LAMBAYEQUE', TRUJILLO: 'LA LIBERTAD', CHIMBOTE: 'ANCASH', HUARAZ: 'ANCASH',
  IQUITOS: 'LORETO', MAYNAS: 'LORETO', PUCALLPA: 'UCAYALI', 'CORONEL PORTILLO': 'UCAYALI',
  HUANCAYO: 'JUNIN', HUAMANGA: 'AYACUCHO', JULIACA: 'PUNO', TARAPOTO: 'SAN MARTIN',
  SULLANA: 'PIURA', TALARA: 'PIURA', PAITA: 'PIURA', CATACAOS: 'PIURA', CASTILLA: 'PIURA',
  CHINCHA: 'ICA', PISCO: 'ICA', NASCA: 'ICA', NAZCA: 'ICA', 'PUERTO MALDONADO': 'MADRE DE DIOS',
  HUACHO: 'LIMA', CAÑETE: 'LIMA', CANETE: 'LIMA', CHILCA: 'LIMA', MIRAFLORES: 'LIMA',
  'SAN ISIDRO': 'LIMA', SURCO: 'LIMA', 'SANTIAGO DE SURCO': 'LIMA', 'LA MOLINA': 'LIMA',
  'SAN JUAN DE LURIGANCHO': 'LIMA', 'VILLA EL SALVADOR': 'LIMA', ATE: 'LIMA', CARABAYLLO: 'LIMA',
  CHORRILLOS: 'LIMA', 'LOS OLIVOS': 'LIMA', COMAS: 'LIMA', 'SAN BORJA': 'LIMA', SURQUILLO: 'LIMA',
  'MAGDALENA DEL MAR': 'LIMA', 'SAN MIGUEL': 'LIMA', 'LA VICTORIA': 'LIMA', 'CERCADO DE LIMA': 'LIMA',
  PACHACAMAC: 'LIMA', LURIN: 'LIMA', 'PUENTE PIEDRA': 'LIMA', BARRANCO: 'LIMA', 'JESUS MARIA': 'LIMA',
};

export function sinTildes(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export function limpiar(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, ' ').trim();
}

/** "S/ 1,062,834.09", "USD 36,200", "43625.55", "S/. 3.900,50" → número */
export function parsePrecio(texto: string | null | undefined): { valor: number | null; moneda: 'PEN' | 'USD' } {
  const t = limpiar(texto).toUpperCase();
  const moneda: 'PEN' | 'USD' = /US\$|USD|DÓLAR|DOLAR|\$\s?\d/.test(t) && !/S\/\.?/.test(t) ? 'USD' : 'PEN';
  const m = t.match(/\d[\d.,\s]*\d|\d/);
  if (!m) return { valor: null, moneda };
  let n = m[0].replace(/\s/g, '');
  const ultComa = n.lastIndexOf(',');
  const ultPunto = n.lastIndexOf('.');
  if (ultComa > ultPunto) {
    // formato 3.900,50 o 64,036,42 (catálogos con coma decimal)
    const dec = n.length - ultComa - 1;
    n = dec === 2 ? n.slice(0, ultComa).replace(/[.,]/g, '') + '.' + n.slice(ultComa + 1) : n.replace(/[.,]/g, '');
  } else {
    const dec = ultPunto >= 0 ? n.length - ultPunto - 1 : 0;
    n = dec > 0 && dec <= 2 ? n.slice(0, ultPunto).replace(/[.,]/g, '') + '.' + n.slice(ultPunto + 1) : n.replace(/[.,]/g, '');
  }
  const valor = Number(n);
  return { valor: Number.isFinite(valor) ? valor : null, moneda };
}

const MESES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Devuelve "YYYY-MM-DDTHH:mm:00-05:00" (hora de Lima) o null. */
export function parseFecha(texto: string | null | undefined): string | null {
  const t = sinTildes(limpiar(texto).toLowerCase());
  if (!t) return null;
  let d: number | undefined, mo: number | undefined, y: number | undefined;
  let m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  if (!m) {
    m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  }
  if (!m) {
    m = t.match(/(\d{1,2})\s+(?:de\s+)?([a-z]+)\s+(?:de(?:l)?\s+)?(\d{4})/);
    if (m && MESES[m[2]]) { d = +m[1]; mo = MESES[m[2]]; y = +m[3]; }
  }
  if (!d || !mo || !y || mo > 12 || d > 31) return null;
  let hh = 0, mm = 0;
  const h = t.match(/(\d{1,2})[:.h](\d{2})\s*(a\.?\s?m\.?|p\.?\s?m\.?|horas|hrs)?/);
  if (h && !(h.index !== undefined && t.slice(h.index - 1, h.index) === '/')) {
    hh = +h[1]; mm = +h[2];
    if (h[3]?.startsWith('p') && hh < 12) hh += 12;
    if (h[3]?.startsWith('a') && hh === 12) hh = 0;
    if (hh > 23 || mm > 59) { hh = 0; mm = 0; }
  }
  return `${y}-${pad(mo)}-${pad(d)}T${pad(hh)}:${pad(mm)}:00-05:00`;
}

const REGLAS_TIPO: [RegExp, TipoBien][] = [
  [/estacionamiento|cochera|aparcamiento/, 'estacionamiento'],
  [/deposito|almacen\b/, 'deposito'],
  [/departamento|dpto|flat|duplex/, 'departamento'],
  [/oficina/, 'oficina'],
  [/local comercial|local industrial|\blocal\b|tienda|galpon|nave industrial/, 'local'],
  [/terreno|lote\b|predio rustico|parcela|fundo|sub ?lote|predio urbano/, 'terreno'],
  [/casa|vivienda|inmueble de \d+ pisos|casa habitacion/, 'casa'],
  [/vehiculo|automovil|camioneta|station wagon|motocicleta|moto\b|trimoto|omnibus|placa\s|minivan|furgon|pick ?up|sedan|bus\b/, 'vehiculo'],
  [/maquina|tractor|excavadora|cargador|retroexcavadora|grupo electrogeno|montacarga/, 'maquinaria'],
  [/mercaderia|lote de|celulares|ropa|accesorios|computo|artefactos/, 'mercaderia'],
];

export function detectarTipo(texto: string): TipoBien {
  // "provincia y departamento de Lima" o "distrito de…" describen el lugar, no el tipo de bien
  const t = sinTildes(texto.toLowerCase())
    .replace(/(provincia\s+y\s+)?departamento\s+(de(l)?\s+)?[a-z ]{3,30}/g, ' ');
  for (const [re, tipo] of REGLAS_TIPO) if (re.test(t)) return tipo;
  if (/inmueble|predio|partida electronica|\bmz\.?\s|manzana|habilitacion|asociacion de vivienda|centro poblado/.test(t)) return 'terreno';
  return 'otro';
}

export function categoriaDe(tipo: TipoBien): 'inmueble' | 'mueble' {
  return ['vehiculo', 'maquinaria', 'mercaderia'].includes(tipo) ? 'mueble'
    : tipo === 'otro' ? 'mueble' : 'inmueble';
}

/** Saca departamento / provincia / distrito de un texto libre de dirección. */
export function detectarUbicacion(texto: string): { departamento: string | null; provincia: string | null; distrito: string | null } {
  const t = sinTildes(limpiar(texto).toUpperCase());
  let departamento: string | null = null, provincia: string | null = null, distrito: string | null = null;

  const corte = '(?=\\s*(?:,|\\.|;|-|\\bPROVINCIA\\b|\\bDEPARTAMENTO\\b|\\bREGION\\b|$))';
  const mDist = t.match(new RegExp('DISTRITO\\s+(?:DE\\s+)?([A-Z ]+?)' + corte));
  if (mDist) distrito = limpiar(mDist[1]);
  const mProvDep = t.match(/PROVINCIA\s+Y\s+DEPARTAMENTO\s+(?:DE\s+)?([A-Z ]+?)(?=\s*(?:,|\.|;|$))/);
  if (mProvDep) { provincia = limpiar(mProvDep[1]); departamento = provincia; }
  const mProv = !mProvDep && t.match(new RegExp('PROVINCIA\\s+(?:CONSTITUCIONAL\\s+)?(?:DE(?:L)?\\s+)?([A-Z ]+?)' + corte));
  if (mProv) provincia = limpiar(mProv[1]);
  const mDep = !mProvDep && t.match(/(?:DEPARTAMENTO|REGION)\s+(?:DE\s+)?([A-Z ]+?)(?=\s*(?:,|\.|;|-|$))/);
  if (mDep && (DEPARTAMENTOS as readonly string[]).includes(limpiar(mDep[1]))) departamento = limpiar(mDep[1]);

  if (!departamento) {
    // nombres de departamento sueltos, el más largo primero (LA LIBERTAD antes que LIMA)
    const ordenados = [...DEPARTAMENTOS].sort((a, b) => b.length - a.length);
    for (const d of ordenados) {
      if (new RegExp(`(^|[^A-Z])${d}([^A-Z]|$)`).test(t)) { departamento = d; break; }
    }
  }
  if (!departamento) {
    for (const [ciudad, dep] of Object.entries(CIUDAD_A_DEPARTAMENTO)) {
      if (new RegExp(`(^|[^A-Z])${sinTildes(ciudad)}([^A-Z]|$)`).test(t)) {
        departamento = dep;
        if (!distrito && !provincia) distrito = sinTildes(ciudad);
        break;
      }
    }
  }
  if (departamento === 'CALLAO') provincia = provincia ?? 'CALLAO';
  return { departamento, provincia, distrito };
}

export function detectarConvocatoria(texto: string): number | null {
  const t = sinTildes(texto.toLowerCase()).trim();
  // valor suelto de un campo ("Primer", "Segunda")
  if (t.length < 25) {
    if (/^(tercer[oa]?|3(ra|ro|°|º)?)\b/.test(t)) return 3;
    if (/^(segund[oa]|2(da|do|°|º)?)\b/.test(t)) return 2;
    if (/^(primer[oa]?|1(ra|er|ro|°|º)?)\b/.test(t)) return 1;
  }
  if (/tercer[ao]?\s+(remate|convocatoria)|3(ra|°|º)\s*convocatoria/.test(t)) return 3;
  if (/segund[ao]\s+(remate|convocatoria)|2(da|°|º)\s*convocatoria/.test(t)) return 2;
  if (/primer[ao]?\s+(remate|convocatoria)|1(ra|er|°|º)\s*convocatoria/.test(t)) return 1;
  return null;
}

export function detectarArea(texto: string): number | null {
  const t = sinTildes(texto.toLowerCase());
  const m = t.match(/area\s*(?:de\s*)?(?:terreno|total)?\s*:?\s*([\d.,]+)\s*m(?:2|²|ts2)/) ?? t.match(/([\d.,]+)\s*m(?:2|²)/);
  return m ? parsePrecio(m[1]).valor : null;
}

/** FNV-1a de 64 bits: id estable sin depender de crypto async. */
export function idEstable(...partes: string[]): string {
  let h = 0xcbf29ce484222325n;
  const s = partes.join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(36);
}

/** Completa los campos que se pueden deducir del texto y deja la ficha lista para guardar. */
export function completar(r: RemateNuevo): RemateNuevo & { tipo_bien: TipoBien } {
  const base = `${r.titulo} ${r.direccion ?? ''} ${r.texto_original ?? ''}`;
  const tipo = r.tipo_bien ?? detectarTipo(`${r.titulo} ${r.texto_original ?? ''}`);
  const variasRegiones = (r.direccion ?? '').startsWith('Varias regiones');
  const ub = (r.departamento && r.provincia) || variasRegiones ? null : detectarUbicacion(`${r.direccion ?? ''} ${r.titulo}`);
  // un precio base mayor que la tasación casi siempre es un error de lectura (ej. "19632229" por 19,632.29)
  const baseDudosa = r.precio_base != null && r.precio_tasacion != null && r.precio_base > r.precio_tasacion * 1.2;
  return {
    ...r,
    precio_base: baseDudosa ? null : r.precio_base,
    titulo: limpiar(r.titulo).slice(0, 300),
    tipo_bien: tipo,
    departamento: r.departamento ?? ub?.departamento ?? null,
    provincia: r.provincia ?? ub?.provincia ?? null,
    distrito: r.distrito ?? ub?.distrito ?? null,
    convocatoria: r.convocatoria ?? detectarConvocatoria(base),
    area_m2: r.area_m2 ?? detectarArea(base),
    moneda: r.moneda ?? 'PEN',
    confianza: r.confianza ?? 1,
    revisado: r.revisado ?? true,
  };
}
