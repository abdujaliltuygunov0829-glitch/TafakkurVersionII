// =============================================================================
// Project TAFAKKUR — OpenAI-Compatible Native `fetch` Client
// Pure Web/Workers compatible (zero `node:*` imports, zero heavy SDKs).
// Enforces provider-specific payload hygiene for Gemini, Groq, OpenRouter, Ollama.
// =============================================================================

import type { AIProviderName } from './types.js';
import type { WireJsonSchema } from './wireSchemas.js';

export interface ChatMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export interface CompatCompletionRequest {
  readonly provider: AIProviderName;
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly model: string;
  readonly schemaName: string;
  readonly wireSchema: WireJsonSchema;
  readonly messages: readonly ChatMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly reasoningEffort?: string;
  readonly timeoutMs?: number;
  readonly openRouterSiteUrl?: string;
  readonly openRouterAppTitle?: string;
  readonly ollamaUseNativeChat?: boolean;
}

export interface CompatCompletionResponse {
  readonly content: string;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly latencyMs: number;
  readonly model: string;
  readonly finishReason?: string | null;
}

export type CompatErrorKind =
  | 'AUTH'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'BAD_REQUEST'
  | 'TRUNCATED'
  | 'TIMEOUT'
  | 'NETWORK';

export class CompatClientError extends Error {
  readonly kind: CompatErrorKind;
  readonly statusCode: number | null;
  readonly retryAfterMs: number | null;

  constructor(
    kind: CompatErrorKind,
    message: string,
    statusCode: number | null = null,
    retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = 'CompatClientError';
    this.kind = kind;
    this.statusCode = statusCode;
    this.retryAfterMs = retryAfterMs;
  }
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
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

function resolveTemperature(
  provider: AIProviderName,
  requested: number | undefined,
): number {
  const temp = requested ?? 0.01;
  // Groq determinism quirk: avoid exact 0, use small positive temperature
  if (provider === 'groq' && temp === 0) {
    return 0.01;
  }
  return temp;
}

function resolveMaxTokens(
  provider: AIProviderName,
  requested: number | undefined,
): number {
  if (provider === 'gemini') {
    // Thinking tokens count toward max_output_tokens on Gemini 3/4 models
    return Math.max(requested ?? 4096, 2048);
  }
  // Ensure comfortable headroom (>= 2048) for Groq gpt-oss and other reasoning models
  return Math.max(requested ?? 2048, 2048);
}

function buildOpenAICompatBody(
  req: CompatCompletionRequest,
  responseFormatMode: 'json_schema' | 'json_object',
): Record<string, unknown> {
  // Strictly sanitize messages: never send `name` (forbidden on Groq)
  const messages = req.messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const body: Record<string, unknown> = {
    model: req.model,
    messages,
    temperature: resolveTemperature(req.provider, req.temperature),
    max_tokens: resolveMaxTokens(req.provider, req.maxTokens),
  };

  if (responseFormatMode === 'json_schema') {
    body['response_format'] = {
      type: 'json_schema',
      json_schema: {
        name: req.schemaName,
        strict: true,
        schema: req.wireSchema,
      },
    };
  } else {
    body['response_format'] = { type: 'json_object' };
  }

  // Groq gpt-oss reasoning headroom: use requested reasoning_effort (e.g., "low" on debate_turn)
  // to avoid hidden reasoning tokens starving JSON output
  if (
    req.provider === 'groq' &&
    req.model.toLowerCase().includes('gpt-oss') &&
    req.reasoningEffort?.trim()
  ) {
    body['reasoning_effort'] = req.reasoningEffort.trim();
  }

  // Gemini-specific reasoning headroom: use "low" where appropriate,
  // NEVER send "minimal" to gemini-4-hydrogen
  if (req.provider === 'gemini' && !req.model.includes('gemini-4-hydrogen')) {
    body['reasoning_effort'] = 'low';
  }

  // Groq hygiene: explicitly never attach logprobs, logit_bias, top_logprobs, or n > 1
  return body;
}

function buildHeaders(req: CompatCompletionRequest): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (req.apiKey) {
    headers['Authorization'] = `Bearer ${req.apiKey}`;
  }
  if (req.provider === 'openrouter') {
    if (req.openRouterSiteUrl) {
      headers['HTTP-Referer'] = req.openRouterSiteUrl;
    }
    if (req.openRouterAppTitle) {
      headers['X-OpenRouter-Title'] = req.openRouterAppTitle;
    }
  }
  return headers;
}

async function executeSingleRequest(
  req: CompatCompletionRequest,
  responseFormatMode: 'json_schema' | 'json_object',
  fetchImpl: FetchLike,
): Promise<CompatCompletionResponse> {
  const startedAt = Date.now();
  const timeoutMs = req.timeoutMs ?? 25_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const base = normalizeBaseUrl(req.baseUrl);
  const useOllamaNative =
    req.provider === 'ollama' && req.ollamaUseNativeChat === true;

  const url = useOllamaNative
    ? `${base}/api/chat`
    : req.provider === 'ollama' && !base.endsWith('/v1')
      ? `${base}/v1/chat/completions`
      : `${base}/chat/completions`;

  const payload = useOllamaNative
    ? {
        model: req.model,
        stream: false,
        format: req.wireSchema,
        messages: req.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      }
    : buildOpenAICompatBody(req, responseFormatMode);

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: buildHeaders(req),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const latencyMs = Math.max(0, Date.now() - startedAt);

    if (!response.ok) {
      const retryAfterMs = parseRetryAfterMs(
        response.headers.get('retry-after'),
      );
      if (response.status === 401 || response.status === 403) {
        throw new CompatClientError(
          'AUTH',
          `HTTP ${response.status} auth error from ${req.provider}`,
          response.status,
          null,
        );
      }
      if (response.status === 429) {
        throw new CompatClientError(
          'RATE_LIMITED',
          `HTTP 429 rate limited by ${req.provider}`,
          429,
          retryAfterMs,
        );
      }
      if (response.status === 400) {
        throw new CompatClientError(
          'BAD_REQUEST',
          `HTTP 400 bad request from ${req.provider}`,
          400,
          null,
        );
      }
      throw new CompatClientError(
        'SERVER_ERROR',
        `HTTP ${response.status} server error from ${req.provider}`,
        response.status,
        retryAfterMs,
      );
    }

    const json = (await response.json()) as Record<string, unknown>;

    if (useOllamaNative) {
      const message = json['message'] as Record<string, unknown> | undefined;
      const content =
        typeof message?.['content'] === 'string' ? message['content'] : '';
      return {
        content,
        inputTokens:
          typeof json['prompt_eval_count'] === 'number'
            ? json['prompt_eval_count']
            : null,
        outputTokens:
          typeof json['eval_count'] === 'number' ? json['eval_count'] : null,
        latencyMs,
        model: req.model,
      };
    }

    const choices = json['choices'] as
      | Array<{ message?: { content?: string }; finish_reason?: string | null }>
      | undefined;
    const firstChoice = choices?.[0];
    const content = firstChoice?.message?.content ?? '';
    const finishReason =
      typeof firstChoice?.finish_reason === 'string'
        ? firstChoice.finish_reason
        : null;

    if (finishReason === 'length') {
      throw new CompatClientError(
        'TRUNCATED',
        `Response from ${req.provider} truncated (finish_reason=length)`,
        200,
        null,
      );
    }

    const usage = json['usage'] as
      | { prompt_tokens?: number; completion_tokens?: number }
      | undefined;

    return {
      content,
      inputTokens:
        typeof usage?.prompt_tokens === 'number' ? usage.prompt_tokens : null,
      outputTokens:
        typeof usage?.completion_tokens === 'number'
          ? usage.completion_tokens
          : null,
      latencyMs,
      model: typeof json['model'] === 'string' ? json['model'] : req.model,
      finishReason,
    };
  } catch (err) {
    if (err instanceof CompatClientError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new CompatClientError(
        'TIMEOUT',
        `Request to ${req.provider} timed out after ${timeoutMs}ms`,
      );
    }
    throw new CompatClientError(
      'NETWORK',
      err instanceof Error ? err.message : 'Network error',
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls an OpenAI-compatible (or Ollama native) chat completion endpoint with
 * automatic single fallback from `json_schema` -> `json_object` on HTTP 400.
 */
export async function callOpenAICompat(
  req: CompatCompletionRequest,
  fetchImpl: FetchLike = (input, init) => globalThis.fetch(input, init),
): Promise<CompatCompletionResponse> {
  try {
    return await executeSingleRequest(req, 'json_schema', fetchImpl);
  } catch (err) {
    if (
      err instanceof CompatClientError &&
      err.kind === 'BAD_REQUEST' &&
      !(req.provider === 'ollama' && req.ollamaUseNativeChat)
    ) {
      // Single graceful fallback to json_object if endpoint rejects strict json_schema
      return await executeSingleRequest(req, 'json_object', fetchImpl);
    }
    throw err;
  }
}
