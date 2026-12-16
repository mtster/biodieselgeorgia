import { createClient } from '@supabase/supabase-js';
import { persistentAuthStorage } from './persistentAuth';

// Detect Supabase credentials
const RAW_SUPABASE_URL = (import.meta as any).env?.VITE_SUPABASE_URL || (typeof process !== 'undefined' ? process.env?.VITE_SUPABASE_URL : '') || '';
export const SUPABASE_URL = String(RAW_SUPABASE_URL).trim().replace(/\/+$/, '');
export const SUPABASE_ANON_KEY = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY || (typeof process !== 'undefined' ? process.env?.VITE_SUPABASE_ANON_KEY : '') || '';

export const isSupabaseConfigured = SUPABASE_URL !== '' && SUPABASE_ANON_KEY !== '';

// Initialize Supabase Client with persistent multi-tier PWA storage
export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: persistentAuthStorage as any,
      },
    })
  : null;

// Isolated stateless anon client strictly for public QR capability RPCs (never touches logged-in staff sessions)
export const qrAnonSupabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : null;

