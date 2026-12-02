export type Nivel = 'facil' | 'medio' | 'dificil';

export type TipoBien =
  | 'casa' | 'departamento' | 'terreno' | 'local' | 'oficina'
  | 'estacionamiento' | 'deposito' | 'vehiculo' | 'maquinaria'
  | 'mercaderia' | 'otro';

/** Ficha unificada que produce cada recolector antes de guardarse. */
export interface RemateNuevo {
  fuente_id: string;
  clave_externa: string;
  titulo: string;
  tipo_bien?: TipoBien;
  departamento?: string | null;
  provincia?: string | null;
  distrito?: string | null;
  direccion?: string | null;
  area_m2?: number | null;
  precio_base?: number | null;
  precio_tasacion?: number | null;
  moneda?: 'PEN' | 'USD';
  convocatoria?: number | null;
  fecha_remate?: string | null;
  fecha_limite_inscripcion?: string | null;
  modalidad?: string | null;
  entidad?: string | null;
  expediente?: string | null;
  gravamenes?: string | null;
  ocupado?: 'si' | 'no' | 'desconocido';
  url_fuente?: string | null;
  url_documento?: string | null;
  imagen_url?: string | null;
  confianza?: number;
  revisado?: boolean;
  texto_original?: string | null;
}

export interface Remate extends Required<Omit<RemateNuevo, 'revisado'>> {
  id: string;
  categoria: 'inmueble' | 'mueble';
  estado: 'vigente' | 'vencido' | 'retirado';
  revisado: number;
  creado_en: string;
  actualizado_en: string;
}

export interface Filtro {
  id: string;
  usuario_id: string;
  nombre: string;
  tipos: string[];
  departamentos: string[];
  provincias: string[];
  distritos: string[];
  precio_min: number | null;
  precio_max: number | null;
  palabras: string[];
  solo_rebajas: boolean;
}

/** Contexto que recibe cada recolector. `fetchText` permite inyectar respuestas en las pruebas. */
export interface Ctx {
  fetchText: (url: string, init?: RequestInit) => Promise<string>;
  fetchBytes: (url: string) => Promise<Uint8Array>;
  ai?: AiLike;
  hoy: Date;
  log: (msg: string) => void;
}

export interface AiLike {
  run(model: string, input: unknown): Promise<unknown>;
}

export interface Recolector {
  id: string;
  nivel: Nivel;
  /** Devuelve los remates encontrados. Lanza error si la fuente cambió de formato. */
  recolectar(ctx: Ctx): Promise<RemateNuevo[]>;
  /** Catálogo de venta: lo que deja de aparecer en la lista se da de baja. */
  listaCompleta?: boolean;
  /** Quita lo que ya está publicado por otra fuente (vigentes de la base). */
  depurar?: (items: RemateNuevo[], existentes: Existente[]) => RemateNuevo[] | Promise<RemateNuevo[]>;
}

export interface Existente {
  fuente_id: string; departamento: string | null; area_m2: number | null; precio_base: number | null;
}

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;          // pública: la usa la web para iniciar sesión
  SUPABASE_SERVICE_ROLE_KEY: string;  // secreta: solo el Worker
  AI?: AiLike;
  ASSETS?: Fetcher;
  ADMIN_TOKEN?: string;
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  APP_URL?: string;
  CONTACTO?: string;
  IMG?: KVNamespace; // fotos referenciales
  MAPBOX_TOKEN?: string;
  MP_ACCESS_TOKEN?: string; // secreta: Access Token de producción de Mercado Pago // pública (pk.…): imágenes satelitales de la zona
  ROBOT_TOKEN?: string; // clave compartida con el robot de Perú   // correo o web de contacto que va en el User-Agent de los robots
}
