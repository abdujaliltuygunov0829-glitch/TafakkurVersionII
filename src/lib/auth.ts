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
const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined);

let cachedClient: SupabaseClient | null = null;
let hydrationPromise: Promise<Session | null> | null = null;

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

/**
 * Ensures initial Supabase session hydration completes once before
 * authenticated API requests read tokens (prevents mount-time 401 races).
 */
export function waitForAuthHydration(): Promise<Session | null> {
  if (IS_DEV_MOCK_MODE || IS_DEV_NO_DB_MODE) {
    return Promise.resolve(null);
  }
  const client = getSupabaseAuthClient();
  if (!client) return Promise.resolve(null);
  if (!hydrationPromise) {
    hydrationPromise = client.auth
      .getSession()
      .then(({ data }) => data.session ?? null)
      .catch(() => null);
  }
  return hydrationPromise;
}

export async function getAccessToken(): Promise<string | null> {
  if (IS_DEV_MOCK_MODE) return 'dev-mock-token';
  if (IS_DEV_NO_DB_MODE) return null;
  const client = getSupabaseAuthClient();
  if (!client) return null;

  await waitForAuthHydration();
  const { data } = await client.auth.getSession();
  const session = data.session;
  if (!session?.access_token) return null;

  // Proactively refresh if token is expired or expiring within 15s
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof session.expires_at === 'number' && session.expires_at <= nowSec + 15) {
    const refreshed = await refreshAccessToken();
    return refreshed ?? session.access_token;
  }

  return session.access_token;
}

let inFlightRefresh: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (IS_DEV_MOCK_MODE || IS_DEV_NO_DB_MODE) return null;
  const client = getSupabaseAuthClient();
  if (!client) return null;
  if (!inFlightRefresh) {
    inFlightRefresh = client.auth
      .refreshSession()
      .then(({ data, error }) => {
        if (error || !data.session?.access_token) return null;
        return data.session.access_token;
      })
      .catch(() => null)
      .finally(() => {
        inFlightRefresh = null;
      });
  }
  return inFlightRefresh;
}

export async function getCurrentSession(): Promise<Session | null> {
  return waitForAuthHydration();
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

export async function signUpWithPassword(
  email: string,
  password: string,
): Promise<{ error: string | null; requiresEmailConfirmation: boolean }> {
  const client = getSupabaseAuthClient();
  if (!client) {
    return {
      error: 'Supabase Auth is not configured in .env.local.',
      requiresEmailConfirmation: false,
    };
  }
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: window.location.origin },
  });
  if (error) {
    return { error: error.message, requiresEmailConfirmation: false };
  }
  return {
    error: null,
    requiresEmailConfirmation: !data.session,
  };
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
  hydrationPromise = null;
  const client = getSupabaseAuthClient();
  if (client) {
    await client.auth.signOut();
  }
}
