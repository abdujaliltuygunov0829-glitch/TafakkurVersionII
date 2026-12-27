// =============================================================================
// Project TAFAKKUR — Cloudflare Worker Bindings & Env Helpers
// =============================================================================

import type { AIEnvConfig, AIProviderName, EvalPipelineMode } from './ai/types.js';

export interface WorkerBindings {
  readonly DEV_NO_DB?: string;
  readonly ENVIRONMENT?: string;

  readonly SUPABASE_URL?: string;
  readonly SUPABASE_SERVICE_ROLE_KEY?: string;
  readonly SUPABASE_SECRET_KEY?: string;
  readonly SUPABASE_JWT_SECRET?: string;
  readonly SUPABASE_JWKS_URL?: string;

  readonly GEMINI_API_KEY?: string;
  readonly GEMINI_ENDPOINT_MODE?: string;
  readonly GEMINI_BASE_URL?: string;
  readonly GEMINI_MODEL_DEBATE?: string;
  readonly GEMINI_MODEL_JUDGE?: string;
  readonly GEMINI_MODEL_FAST?: string;
  readonly GEMINI_FALLBACK_MODELS?: string;

  readonly GROQ_API_KEY?: string;
  readonly GROQ_BASE_URL?: string;
  readonly GROQ_MODEL_PRIMARY?: string;
  readonly GROQ_MODEL_FAST?: string;
  readonly GROQ_MODEL_ALT?: string;
  readonly GROQ_REASONING_EFFORT?: string;

  readonly OPENROUTER_API_KEY?: string;
  readonly OPENROUTER_BASE_URL?: string;
  readonly OPENROUTER_MODEL_PRIMARY?: string;
  readonly OPENROUTER_MODEL_FALLBACK?: string;
  readonly OPENROUTER_FALLBACK_MODELS?: string;
  readonly OPENROUTER_SITE_URL?: string;
  readonly OPENROUTER_APP_TITLE?: string;

  readonly OLLAMA_BASE_URL?: string;
  readonly OLLAMA_MODEL?: string;

  readonly AI_PROVIDER_ORDER?: string;
  readonly EVAL_PIPELINE_MODE?: string;
  readonly AI_REQUEST_TIMEOUT_MS?: string;
  readonly AI_ATTEMPT_TIMEOUT_MS?: string;
  readonly ALLOWED_ORIGIN?: string;
  readonly ALLOWED_ORIGINS?: string;
}

export function resolveSupabaseSecretKey(env: WorkerBindings): string {
  const key =
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() || env.SUPABASE_SECRET_KEY?.trim();
  if (!key) {
    throw new Error(
      'Missing SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) binding.',
    );
  }
  return key;
}

export function normalizeSupabaseUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '')
    .replace(/\/+$/, '');
}

export function resolveSupabaseUrl(env: WorkerBindings): string {
  const url = normalizeSupabaseUrl(env.SUPABASE_URL ?? '');
  if (!url) {
    throw new Error('Missing SUPABASE_URL binding.');
  }
  return url;
}

export function resolveSupabaseJwksUrl(env: WorkerBindings): string {
  const override = env.SUPABASE_JWKS_URL?.trim();
  if (override) return override;
  return `${resolveSupabaseUrl(env)}/auth/v1/.well-known/jwks.json`;
}

export function resolveSupabaseIssuer(env: WorkerBindings): string {
  return `${resolveSupabaseUrl(env)}/auth/v1`;
}

export function parseAllowedOrigins(env: WorkerBindings): readonly string[] {
  const raw = [env.ALLOWED_ORIGINS ?? '', env.ALLOWED_ORIGIN ?? '']
    .filter(Boolean)
    .join(',');
  return [
    ...new Set(
      raw
        .split(',')
        .map((o) => o.trim())
        .filter((o) => o.length > 0 && o !== '*'),
    ),
  ];
}

export function resolveEvalPipelineMode(env: WorkerBindings): EvalPipelineMode {
  return env.EVAL_PIPELINE_MODE === 'sequential_throttled'
    ? 'sequential_throttled'
    : 'parallel';
}

export function toAIEnvConfig(env: WorkerBindings): AIEnvConfig {
  return {
    GEMINI_API_KEY: env.GEMINI_API_KEY,
    GEMINI_ENDPOINT_MODE: env.GEMINI_ENDPOINT_MODE,
    GEMINI_BASE_URL: env.GEMINI_BASE_URL,
    GEMINI_MODEL_DEBATE: env.GEMINI_MODEL_DEBATE,
    GEMINI_MODEL_JUDGE: env.GEMINI_MODEL_JUDGE,
    GEMINI_MODEL_FAST: env.GEMINI_MODEL_FAST,
    GEMINI_FALLBACK_MODELS: env.GEMINI_FALLBACK_MODELS,
    GROQ_API_KEY: env.GROQ_API_KEY,
    GROQ_BASE_URL: env.GROQ_BASE_URL,
    GROQ_MODEL_PRIMARY: env.GROQ_MODEL_PRIMARY,
    GROQ_MODEL_FAST: env.GROQ_MODEL_FAST,
    GROQ_MODEL_ALT: env.GROQ_MODEL_ALT,
    GROQ_REASONING_EFFORT: env.GROQ_REASONING_EFFORT,
    OPENROUTER_API_KEY: env.OPENROUTER_API_KEY,
    OPENROUTER_BASE_URL: env.OPENROUTER_BASE_URL,
    OPENROUTER_MODEL_PRIMARY: env.OPENROUTER_MODEL_PRIMARY,
    OPENROUTER_MODEL_FALLBACK: env.OPENROUTER_MODEL_FALLBACK,
    OPENROUTER_FALLBACK_MODELS: env.OPENROUTER_FALLBACK_MODELS,
    OPENROUTER_SITE_URL: env.OPENROUTER_SITE_URL,
    OPENROUTER_APP_TITLE: env.OPENROUTER_APP_TITLE,
    OLLAMA_BASE_URL: env.OLLAMA_BASE_URL,
    OLLAMA_MODEL: env.OLLAMA_MODEL,
    AI_PROVIDER_ORDER: env.AI_PROVIDER_ORDER,
    EVAL_PIPELINE_MODE: resolveEvalPipelineMode(env),
    AI_REQUEST_TIMEOUT_MS: env.AI_REQUEST_TIMEOUT_MS,
    AI_ATTEMPT_TIMEOUT_MS: env.AI_ATTEMPT_TIMEOUT_MS,
  };
}

export type DevNoDbModeStatus = 'disabled' | 'active' | 'misconfigured';

export function isLoopbackHost(requestUrl: string): boolean {
  try {
    const parsed = new URL(requestUrl);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  } catch {
    return false;
  }
}

/**
 * Strict safety gate for zero-database local dev mode.
 * Activates ONLY when ALL three conditions hold:
 *   1. `env.DEV_NO_DB === 'true'`
 *   2. Incoming request URL host is strictly loopback (`localhost`, `127.0.0.1`, `[::1]`)
 *   3. `SUPABASE_URL` is absent OR `env.ENVIRONMENT === 'local'`
 * If `DEV_NO_DB === 'true'` on any non-loopback host (or with non-local Supabase URL),
 * returns `'misconfigured'` so the Worker fails closed with HTTP 500.
 */
export function resolveDevNoDbMode(
  env: WorkerBindings,
  requestUrl: string,
): DevNoDbModeStatus {
  if (env.DEV_NO_DB !== 'true') {
    return 'disabled';
  }
  if (!isLoopbackHost(requestUrl)) {
    return 'misconfigured';
  }
  const hasSupabaseUrl = Boolean(env.SUPABASE_URL?.trim());
  const isLocalEnvironment = env.ENVIRONMENT?.trim().toLowerCase() === 'local';
  if (hasSupabaseUrl && !isLocalEnvironment) {
    return 'misconfigured';
  }
  return 'active';
}

export function listConfiguredProviderNames(
  env: WorkerBindings,
): AIProviderName[] {
  const configured: AIProviderName[] = [];
  if (env.GEMINI_API_KEY?.trim()) configured.push('gemini');
  if (env.GROQ_API_KEY?.trim()) configured.push('groq');
  if (env.OPENROUTER_API_KEY?.trim()) configured.push('openrouter');
  if (env.OLLAMA_BASE_URL?.trim()) configured.push('ollama');
  return configured;
}

export function validateWorkerBindings(env: WorkerBindings): void {
  resolveSupabaseUrl(env);
  resolveSupabaseSecretKey(env);
}
