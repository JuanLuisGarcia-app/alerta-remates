import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Env } from './types';

/** Cliente con la clave de servicio: solo vive en el Worker, nunca en la web. */
export function supabaseServicio(env: Env): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Lanza el error de Supabase como excepción, para no revisar `error` en cada llamada. */
export function ok<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}
