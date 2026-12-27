// =============================================================================
// src/lib/auth.ts — Frontend Supabase Auth Helper
// Strictly Auth-only (never queries protected tables or calls LLMs).
// Gracefully skips creating a live Supabase client in dev mock mode.
// =============================================================================

import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

export const IS_DEV_MOCK_MODE =
  Boolean(import.meta.env.DEV) &&
  import.meta.env.VITE_USE_MOCK_API === 'true';

export const IS_DEV_NO_DB_MODE =
  Boolean(import.meta.env.DEV) &&
  import.meta.env.VITE_DEV_NO_DB === 'true' &&
  !IS_DEV_MOCK_MODE;

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as
  | string
  | undefined;

let cachedClient: SupabaseClient | null = null;

export function getSupabaseAuthClient(): SupabaseClient | null {
  if (IS_DEV_MOCK_MODE || IS_DEV_NO_DB_MODE) return null;
  if (!supabaseUrl || !supabaseAnonKey) return null;
  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

export async function getAccessToken(): Promise<string | null> {
  if (IS_DEV_MOCK_MODE) return 'dev-mock-token';
  if (IS_DEV_NO_DB_MODE) return null;
  const client = getSupabaseAuthClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function getCurrentSession(): Promise<Session | null> {
  const client = getSupabaseAuthClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session ?? null;
}

export async function signInWithMagicLink(email: string): Promise<{ error: string | null }> {
  const client = getSupabaseAuthClient();
  if (!client) {
    return { error: 'Supabase Auth is not configured in .env.local.' };
  }
  const { error } = await client.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: window.location.origin },
  });
  return { error: error?.message ?? null };
}

export async function signInWithPassword(
  email: string,
  password: string,
): Promise<{ error: string | null }> {
  const client = getSupabaseAuthClient();
  if (!client) {
    return { error: 'Supabase Auth is not configured in .env.local.' };
  }
  const { error } = await client.auth.signInWithPassword({ email, password });
  return { error: error?.message ?? null };
}

export async function signInWithGoogle(): Promise<{ error: string | null }> {
  const client = getSupabaseAuthClient();
  if (!client) {
    return { error: 'Supabase Auth is not configured in .env.local.' };
  }
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });
  return { error: error?.message ?? null };
}

export async function signOut(): Promise<void> {
  const client = getSupabaseAuthClient();
  if (client) {
    await client.auth.signOut();
  }
}
