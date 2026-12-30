import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import type { MissingConfig } from '../types';

const supabaseUrl = (import.meta.env?.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const supabaseAnonKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export function getMissingSupabaseVars(): MissingConfig[] {
  const missing: MissingConfig[] = [];
  if (!supabaseUrl) {
    missing.push({
      key: 'VITE_SUPABASE_URL',
      purpose: 'Conexión con Supabase (cuenta y sincronización en la nube)',
    });
  }
  if (!supabaseAnonKey) {
    missing.push({
      key: 'VITE_SUPABASE_ANON_KEY',
      purpose: 'Autenticación y acceso autorizado a la base de datos',
    });
  }
  return missing;
}

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'kora-supabase-auth',
      },
    });
  }
  return client;
}

/** Helper: error legible a partir de un error de Supabase o red. */
export function describeSupabaseError(error: unknown): string {
  if (!error) return 'Error desconocido';
  const message =
    typeof error === 'string' ? error : ((error as { message?: string }).message ?? 'Error desconocido');
  if (/invalid login credentials/i.test(message)) return 'Correo o contraseña incorrectos.';
  if (/email not confirmed/i.test(message)) return 'Debes confirmar tu correo antes de iniciar sesión.';
  if (/user already registered/i.test(message)) return 'Ya existe una cuenta con este correo.';
  if (/password should be at least/i.test(message)) return 'La contraseña debe tener al menos 6 caracteres.';
  if (/network|fetch/i.test(message)) return 'Sin conexión con Supabase. Se usará el modo local.';
  return message;
}
