// =============================================================================
// Project TAFAKKUR — Native Gemini REST `fetch` Client
// Pure Web/Workers compatible (zero `node:*` imports, zero heavy SDKs).
// Supports modern `AQ.`-prefix API keys via `x-goog-api-key` header,
// `ai_studio` and `express_mode` endpoints, Gemini 3/4 REST rules (no deprecated
// sampling params, uppercase `thinkingConfig.thinkingLevel`), `responseJsonSchema`
// with single HTTP 400 fallback, intra-Gemini model fallback on 503/timeout,
// thinking-part filtering, and privacy-safe error metadata.
// =============================================================================

import {
  CompatClientError,
  type ChatMessage,
  type CompatCompletionResponse,
  type FetchLike,
} from './openaiCompatClient.js';
import {
  DEFAULT_AI_CONFIG,
  type GeminiEndpointMode,
  type GeminiThinkingLevel,
} from './types.js';
import type { WireJsonSchema } from './wireSchemas.js';

export interface GeminiAttemptFailureEvent {
  readonly model: string;
  readonly status: 'error' | 'rate_limited';
  readonly latencyMs: number;
  readonly errorCode: string;
}

export interface GeminiNativeRequest {
  readonly apiKey: string;
  readonly model: string;
  readonly fallbackModels?: readonly string[];
  readonly endpointMode?: GeminiEndpointMode;
  readonly wireSchema: WireJsonSchema;
  readonly messages: readonly ChatMessage[];
  readonly temperature?: number;
  readonly thinkingLevel?: GeminiThinkingLevel;
  readonly maxOutputTokens?: number;
  readonly timeoutMs?: number;
  /** Shorter hedged timeout used when another fallback model/provider is still queued. */
  readonly attemptTimeoutMs?: number;
  /** Optional metadata-only telemetry hook for failed internal fallback attempts. */
  readonly onAttemptFailure?: (
    event: GeminiAttemptFailureEvent,
  ) => void | Promise<void>;
  /** Optional callback invoked right before each candidate model request starts. */
  readonly onAttemptStart?: (model: string) => void;
}

interface GeminiContentPart {
  readonly text?: string;
  readonly thought?: boolean;
}

interface GeminiCandidate {
  readonly content?: {
    readonly parts?: readonly GeminiContentPart[];
  };
}

interface GeminiUsageMetadata {
  readonly promptTokenCount?: number;
  readonly candidatesTokenCount?: number;
}

interface GeminiGenerateContentResponse {
  readonly candidates?: readonly GeminiCandidate[];
  readonly usageMetadata?: GeminiUsageMetadata;
  readonly modelVersion?: string;
}

interface GeminiErrorDetail {
  readonly reason?: unknown;
  readonly domain?: unknown;
}

interface GeminiErrorBody {
  readonly error?: {
    readonly code?: unknown;
    readonly status?: unknown;
    readonly details?: readonly GeminiErrorDetail[];
  };
}

export function resolveGeminiEndpointMode(
  raw: string | undefined,
): GeminiEndpointMode {
  return raw?.trim().toLowerCase() === 'express_mode'
    ? 'express_mode'
    : 'ai_studio';
}

export function parseGeminiFallbackModels(
  raw: string | undefined,
): string[] {
  const source =
    raw === undefined ? DEFAULT_AI_CONFIG.GEMINI_FALLBACK_MODELS : raw;
  return source
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
}

/**
 * Gemini 3.5 Flash-Lite, 3.6 Flash, 3.8 Flash, and Gemini 4 / Helium models
 * deprecate `temperature`, `top_p`, and `top_k` sampling fields.
 */
export function isGeminiDeprecatedSamplingModel(model: string): boolean {
  const normalized = model.trim().toLowerCase();
  return (
    normalized.includes('gemini-3.5') ||
    normalized.includes('gemini-3.6') ||
    normalized.includes('gemini-3.8') ||
    normalized.includes('gemini-4') ||
    normalized.includes('helium')
  );
}

export function defaultThinkingLevelForModel(
  model: string,
): GeminiThinkingLevel {
  return model.trim().toLowerCase().includes('gemini-3.5-flash-lite')
    ? 'MINIMAL'
    : 'LOW';
}

function normalizeThinkingLevelForModel(
  model: string,
  level: GeminiThinkingLevel | undefined,
): GeminiThinkingLevel | undefined {
  if (!level) return undefined;
  // MINIMAL is specifically safe on gemini-3.5-flash-lite; promote to LOW on other models
  if (
    level === 'MINIMAL' &&
    !model.trim().toLowerCase().includes('gemini-3.5-flash-lite')
  ) {
    return 'LOW';
  }
  return level;
}

export function buildGeminiNativeUrl(
  model: string,
  endpointMode: GeminiEndpointMode,
): string {
  const cleanModel = encodeURIComponent(model.trim());
  if (endpointMode === 'express_mode') {
    return `https://aiplatform.googleapis.com/v1/publishers/google/models/${cleanModel}:generateContent`;
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent`;
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }
  const dateMs = Date.parse(headerVal);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

function redactKey(text: string, apiKey: string): string {
  if (!apiKey) return text;
  return text.split(apiKey).join('[REDACTED]');
}

function extractSafeErrorMetadata(
  rawBody: unknown,
  apiKey: string,
): string {
  if (typeof rawBody !== 'object' || rawBody === null) return '';
  const body = rawBody as GeminiErrorBody;
  const err = body.error;
  if (!err || typeof err !== 'object') return '';

  const parts: string[] = [];
  if (typeof err.code === 'number' || typeof err.code === 'string') {
    parts.push(`code=${String(err.code)}`);
  }
  if (typeof err.status === 'string' && err.status.trim()) {
    parts.push(`status=${err.status.trim()}`);
  }
  if (Array.isArray(err.details)) {
    const reasons = err.details
      .map((d) => (typeof d?.reason === 'string' ? d.reason.trim() : ''))
      .filter(Boolean);
    if (reasons.length > 0) {
      parts.push(`reasons=${reasons.join(',')}`);
    }
  }
  return parts.length > 0 ? redactKey(` (${parts.join(', ')})`, apiKey) : '';
}

function buildGeminiNativePayload(
  req: GeminiNativeRequest,
  includeJsonSchema: boolean,
): Record<string, unknown> {
  const systemParts: string[] = [];
  const contents: Array<{
    role: 'user' | 'model';
    parts: Array<{ text: string }>;
  }> = [];

  for (const msg of req.messages) {
    if (msg.role === 'system') {
      systemParts.push(msg.content);
    } else {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      });
    }
  }

  // Thinking tokens count toward maxOutputTokens on Gemini 3/4 models.
  // Keep generous headroom (4096-8192).
  const maxOutputTokens = Math.min(
    8192,
    Math.max(req.maxOutputTokens ?? 4096, 4096),
  );

  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    maxOutputTokens,
  };

  // Never send deprecated temperature / top_p / top_k on Gemini 3.5/3.6/3.8/4/Helium
  if (
    req.temperature !== undefined &&
    !isGeminiDeprecatedSamplingModel(req.model)
  ) {
    generationConfig['temperature'] = req.temperature;
  }

  // Optional uppercase thinkingLevel (NEVER send thinkingBudget alongside thinkingLevel)
  const resolvedLevel = normalizeThinkingLevelForModel(
    req.model,
    req.thinkingLevel,
  );
  if (resolvedLevel) {
    generationConfig['thinkingConfig'] = {
      thinkingLevel: resolvedLevel,
    };
  }

  // Use `responseJsonSchema` (NEVER `responseSchema`) so `type: ["string", "null"]`
  // and `additionalProperties: false` work natively. Never send both together.
  if (includeJsonSchema) {
    generationConfig['responseJsonSchema'] = req.wireSchema;
  }

  const payload: Record<string, unknown> = {
    contents:
      contents.length > 0
        ? contents
        : [{ role: 'user', parts: [{ text: '' }] }],
    generationConfig,
  };

  if (systemParts.length > 0) {
    payload['systemInstruction'] = {
      parts: [{ text: systemParts.join('\n\n') }],
    };
  }

  return payload;
}

function extractVisibleText(response: GeminiGenerateContentResponse): string {
  const parts = response.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p) => p && p.thought !== true && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('')
    .trim();
}

async function executeGeminiRequest(
  req: GeminiNativeRequest,
  includeJsonSchema: boolean,
  fetchImpl: FetchLike,
): Promise<CompatCompletionResponse> {
  const startedAt = Date.now();
  const timeoutMs = req.timeoutMs ?? DEFAULT_AI_CONFIG.AI_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const endpointMode = req.endpointMode ?? 'ai_studio';
  const url = buildGeminiNativeUrl(req.model, endpointMode);
  const payload = buildGeminiNativePayload(req, includeJsonSchema);

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // ALWAYS use x-goog-api-key on native Gemini endpoints (supports AQ. keys)
        // NEVER send Authorization: Bearer
        'x-goog-api-key': req.apiKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const latencyMs = Math.max(0, Date.now() - startedAt);

    if (!response.ok) {
      const retryAfterMs = parseRetryAfterMs(
        response.headers.get('retry-after'),
      );
      let errorBody: unknown = null;
      try {
        errorBody = await response.json();
      } catch {
        errorBody = null;
      }
      const safeMeta = extractSafeErrorMetadata(errorBody, req.apiKey);

      if (response.status === 401 || response.status === 403) {
        throw new CompatClientError(
          'AUTH',
          `HTTP ${response.status} auth error from gemini${safeMeta}`,
          response.status,
          null,
        );
      }
      if (response.status === 429) {
        throw new CompatClientError(
          'RATE_LIMITED',
          `HTTP 429 rate limited by gemini${safeMeta}`,
          429,
          retryAfterMs,
        );
      }
      if (response.status === 400) {
        throw new CompatClientError(
          'BAD_REQUEST',
          `HTTP 400 bad request from gemini${safeMeta}`,
          400,
          null,
        );
      }
      throw new CompatClientError(
        'SERVER_ERROR',
        `HTTP ${response.status} server error from gemini${safeMeta}`,
        response.status,
        retryAfterMs,
      );
    }

    const json = (await response.json()) as GeminiGenerateContentResponse;
    const content = extractVisibleText(json);
    const usage = json.usageMetadata;

    return {
      content,
      inputTokens:
        typeof usage?.promptTokenCount === 'number'
          ? usage.promptTokenCount
          : null,
      outputTokens:
        typeof usage?.candidatesTokenCount === 'number'
          ? usage.candidatesTokenCount
          : null,
      latencyMs,
      model:
        typeof json.modelVersion === 'string' && json.modelVersion.trim()
          ? json.modelVersion
          : req.model,
    };
  } catch (err) {
    if (err instanceof CompatClientError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new CompatClientError(
        'TIMEOUT',
        `Request to gemini timed out after ${timeoutMs}ms`,
      );
    }
    throw new CompatClientError(
      'NETWORK',
      redactKey(
        err instanceof Error ? err.message : 'Network error',
        req.apiKey,
      ),
    );
  } finally {
    clearTimeout(timer);
  }
}

async function executeGeminiWithSchemaFallback(
  req: GeminiNativeRequest,
  fetchImpl: FetchLike,
): Promise<CompatCompletionResponse> {
  try {
    return await executeGeminiRequest(req, true, fetchImpl);
  } catch (err) {
    if (err instanceof CompatClientError && err.kind === 'BAD_REQUEST') {
      return await executeGeminiRequest(req, false, fetchImpl);
    }
    throw err;
  }
}

/**
 * Calls the native Gemini `generateContent` REST endpoint with `x-goog-api-key`.
 * - On HTTP 400 schema compilation errors, retries once with `responseMimeType: "application/json"`
 *   only (omitting `responseJsonSchema`), then lets callers validate locally with Zod.
 * - On HTTP 503 or timeout, iterates through `req.fallbackModels` (deduped) before throwing
 *   so callers can fail over to the next provider in `AI_PROVIDER_ORDER`.
 */
export async function callGeminiNative(
  req: GeminiNativeRequest,
  fetchImpl: FetchLike = (input, init) => globalThis.fetch(input, init),
): Promise<CompatCompletionResponse> {
  const candidates: string[] = [req.model.trim()];
  for (const fallback of req.fallbackModels ?? []) {
    const trimmed = fallback.trim();
    if (trimmed && !candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  }

  let lastError: unknown;
  const fullTimeoutMs = req.timeoutMs ?? DEFAULT_AI_CONFIG.AI_REQUEST_TIMEOUT_MS;
  const hedgedTimeoutMs = Math.min(
    req.attemptTimeoutMs ?? DEFAULT_AI_CONFIG.AI_ATTEMPT_TIMEOUT_MS,
    fullTimeoutMs,
  );

  for (let i = 0; i < candidates.length; i += 1) {
    const model = candidates[i]!;
    const hasMoreGeminiModels = i < candidates.length - 1;
    const effectiveTimeoutMs = hasMoreGeminiModels
      ? hedgedTimeoutMs
      : fullTimeoutMs;
    const attemptStartedAt = Date.now();
    req.onAttemptStart?.(model);
    try {
      return await executeGeminiWithSchemaFallback(
        { ...req, model, timeoutMs: effectiveTimeoutMs },
        fetchImpl,
      );
    } catch (err) {
      lastError = err;
      const isRetryableIntraGemini =
        err instanceof CompatClientError &&
        (err.kind === 'TIMEOUT' ||
          err.kind === 'RATE_LIMITED' ||
          (err.kind === 'SERVER_ERROR' && err.statusCode === 503));
      if (!isRetryableIntraGemini || i === candidates.length - 1) {
        throw err;
      }
      // Surface failed intra-Gemini attempt (metadata only; never blocks or throws)
      if (req.onAttemptFailure) {
        const latencyMs = Math.max(0, Date.now() - attemptStartedAt);
        const status: 'error' | 'rate_limited' =
          err.kind === 'RATE_LIMITED' ? 'rate_limited' : 'error';
        const errorCode =
          err.kind === 'RATE_LIMITED'
            ? 'HTTP_429'
            : err.kind === 'SERVER_ERROR'
              ? `HTTP_${err.statusCode ?? 503}`
              : err.kind;
        try {
          await req.onAttemptFailure({
            model,
            status,
            latencyMs,
            errorCode,
          });
        } catch {
          // Telemetry must never interrupt failover
        }
      }
    }
  }

  throw lastError;
}
