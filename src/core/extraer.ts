import {
  detectarArea, detectarConvocatoria, detectarTipo, detectarUbicacion, limpiar, parseFecha, parsePrecio,
} from './normalize';
import type { AiLike, RemateNuevo, TipoBien } from './types';

export const MODELO_IA = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

const TIPOS: TipoBien[] = ['casa', 'departamento', 'terreno', 'local', 'oficina', 'estacionamiento', 'deposito', 'vehiculo', 'maquinaria', 'mercaderia', 'otro'];

const ESQUEMA = {
  type: 'object',
  properties: {
    bienes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          titulo: { type: 'string' },
          tipo_bien: { type: 'string', enum: TIPOS },
          direccion: { type: 'string' },
          distrito: { type: 'string' },
          provincia: { type: 'string' },
          departamento: { type: 'string' },
          area_m2: { type: 'number' },
          precio_base: { type: 'number' },
          precio_tasacion: { type: 'number' },
          moneda: { type: 'string', enum: ['PEN', 'USD'] },
          convocatoria: { type: 'integer' },
          fecha_remate: { type: 'string', description: 'YYYY-MM-DD HH:mm' },
          modalidad: { type: 'string' },
          entidad: { type: 'string', description: 'juzgado, entidad o banco que remata' },
          expediente: { type: 'string' },
          gravamenes: { type: 'string' },
        },
        required: ['titulo', 'tipo_bien'],
      },
    },
  },
  required: ['bienes'],
};

const INSTRUCCIONES = `Eres un asistente que lee avisos de remates y subastas del Perú.
Del texto, saca SOLO los bienes que se rematan o venden. Un aviso puede tener varios bienes.
No inventes datos: si un campo no aparece, déjalo fuera. Precios como número sin separadores de miles.
Departamento en MAYÚSCULAS sin tildes (ej. PIURA, LA LIBERTAD). Si el texto no es un remate, devuelve {"bienes": []}.
Responde solo JSON con la forma {"bienes": [...]}.`;

export type BienExtraido = Omit<RemateNuevo, 'fuente_id' | 'clave_externa'>;

/** Extrae bienes de un texto libre. Usa Workers AI si está; si no, reglas. */
export async function extraerBienes(texto: string, ai?: AiLike): Promise<{ bienes: BienExtraido[]; metodo: 'ia' | 'reglas' }> {
  const recorte = texto.slice(0, 12000);
  if (ai) {
    try {
      const salida = await ai.run(MODELO_IA, {
        messages: [
          { role: 'system', content: INSTRUCCIONES },
          { role: 'user', content: recorte },
        ],
        response_format: { type: 'json_schema', json_schema: ESQUEMA },
        max_tokens: 2500,
        temperature: 0,
      }) as { response?: unknown };
      const crudo = salida?.response;
      const json = typeof crudo === 'string' ? JSON.parse(recortarJson(crudo)) : crudo;
      const bienes = (json as { bienes?: unknown[] })?.bienes;
      if (Array.isArray(bienes)) {
        return { bienes: bienes.map((b) => limpiarBien(b as Record<string, unknown>, recorte)).filter(Boolean) as BienExtraido[], metodo: 'ia' };
      }
    } catch {
      // seguimos con reglas
    }
  }
  const unico = porReglas(recorte);
  return { bienes: unico ? [unico] : [], metodo: 'reglas' };
}

function recortarJson(s: string): string {
  const a = s.indexOf('{'); const b = s.lastIndexOf('}');
  return a >= 0 && b > a ? s.slice(a, b + 1) : s;
}

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') return parsePrecio(v).valor;
  return null;
}

function limpiarBien(b: Record<string, unknown>, texto: string): BienExtraido | null {
  const titulo = limpiar(String(b.titulo ?? ''));
  if (!titulo) return null;
  const tipo = TIPOS.includes(b.tipo_bien as TipoBien) ? (b.tipo_bien as TipoBien) : detectarTipo(titulo);
  const fecha = typeof b.fecha_remate === 'string' ? parseFecha(b.fecha_remate.replace(/^(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1')) : null;
  const dep = typeof b.departamento === 'string' ? limpiar(b.departamento).toUpperCase() : null;
  return {
    titulo,
    tipo_bien: tipo,
    direccion: str(b.direccion), distrito: str(b.distrito)?.toUpperCase() ?? null,
    provincia: str(b.provincia)?.toUpperCase() ?? null, departamento: dep || null,
    area_m2: num(b.area_m2), precio_base: num(b.precio_base), precio_tasacion: num(b.precio_tasacion),
    moneda: b.moneda === 'USD' ? 'USD' : 'PEN',
    convocatoria: Number.isInteger(b.convocatoria) ? (b.convocatoria as number) : null,
    fecha_remate: fecha, modalidad: str(b.modalidad), entidad: str(b.entidad),
    expediente: str(b.expediente), gravamenes: str(b.gravamenes),
    confianza: 0.75, revisado: false, texto_original: texto,
  };
}

const str = (v: unknown) => (typeof v === 'string' && limpiar(v) ? limpiar(v) : null);

/** Respaldo sin IA: un bien por aviso, con lo que se pueda leer por patrones. */
export function porReglas(texto: string): BienExtraido | null {
  // quitamos el punto de abreviaturas de dirección para no cortar "Av. Grau" como fin de frase
  const t = limpiar(texto).replace(/\b(Av|Jr|Mz|Mza|Lt|Urb|Psje|Prolong|Nro|Dpto|Int|Sr|Sra|Dr)\./gi, '$1');
  if (!/remat|subasta|adjudicad|venta/i.test(t)) return null;
  const mBase = t.match(/precio\s+base[^\dS$U]{0,30}((?:S\/\.?|US\$|USD|\$)?\s?[\d.,]+)/i);
  const mTas = t.match(/(?:valor\s+de\s+)?tasaci[oó]n[^\dS$U]{0,30}((?:S\/\.?|US\$|USD|\$)?\s?[\d.,]+)/i);
  const mFecha = t.match(/(\d{1,2}\s+de\s+[a-záéíóú]+\s+(?:de(?:l)?\s+)?\d{4}[^.;]{0,25}|\d{1,2}\/\d{1,2}\/\d{4}[^.;]{0,15})/i);
  const mExp = t.match(/exp(?:ediente)?\.?\s*(?:n[°º.]?\s*)?([\d]{3,}[-\d A-Z]*)/i);
  const mJuz = t.match(/((?:\d+°?\s*)?juzgado[^,.;]{3,80})/i);
  const mDir = t.match(/(?:ubicad[oa]\s+en|sito\s+en|inmueble\s+(?:ubicado\s+)?en)\s+([^.;]{8,200})/i);
  const base = mBase ? parsePrecio(mBase[1]) : null;
  const tas = mTas ? parsePrecio(mTas[1]) : null;
  const dir = mDir ? limpiar(mDir[1]) : null;
  const ub = detectarUbicacion(dir ?? t);
  const tipo = detectarTipo(dir ?? t.slice(0, 600));
  return {
    titulo: (dir ?? t.slice(0, 140)).slice(0, 200),
    tipo_bien: tipo,
    direccion: dir,
    ...ub,
    area_m2: detectarArea(t),
    precio_base: base?.valor ?? null,
    precio_tasacion: tas?.valor ?? null,
    moneda: base?.moneda ?? tas?.moneda ?? 'PEN',
    convocatoria: detectarConvocatoria(t),
    fecha_remate: mFecha ? parseFecha(mFecha[1]) : null,
    expediente: mExp ? limpiar(mExp[1]) : null,
    entidad: mJuz ? limpiar(mJuz[1]) : null,
    confianza: 0.5, revisado: false, texto_original: texto,
  };
}
