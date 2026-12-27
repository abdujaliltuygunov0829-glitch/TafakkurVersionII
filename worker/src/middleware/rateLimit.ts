// =============================================================================
// Project TAFAKKUR — Atomic Rate-Limit Middleware & Bounded JSON Body Guard
// =============================================================================

import type { Context, MiddlewareHandler } from 'hono';
import type { TafakkurRepository } from '../db/repository.js';
import type { WorkerBindings } from '../env.js';
import type { AuthContextVariables } from './auth.js';

export interface RateLimitRule {
  readonly endpoint: string;
  readonly windowSeconds: number;
  readonly maxRequests: number;
}

export function createRateLimitMiddleware(
  getRepo: (env: WorkerBindings) => TafakkurRepository,
  rule: RateLimitRule,
): MiddlewareHandler<{
  Bindings: WorkerBindings;
  Variables: AuthContextVariables;
}> {
  return async (c, next) => {
    const userId = c.get('userId');
    const bucketKey = `user:${userId}:${rule.endpoint}`;
    const repo = getRepo(c.env);

    const allowed = await repo.checkAndIncrementRateLimit({
      bucketKey,
      userId,
      endpoint: rule.endpoint,
      windowSeconds: rule.windowSeconds,
      maxRequests: rule.maxRequests,
    });

    if (!allowed) {
      c.header('Retry-After', String(rule.windowSeconds));
      return c.json(
        {
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many requests. Please try again shortly.',
          },
        },
        429,
      );
    }

    await next();
  };
}

export type BoundedJsonResult =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly status: 400 | 413; readonly code: string; readonly message: string };

/**
 * Reads and parses a JSON request body while enforcing a strict byte limit
 * (default 32 KB) and rejecting malformed JSON cleanly.
 */
export async function parseBoundedJsonBody(
  c: Context,
  maxBytes = 32_768,
): Promise<BoundedJsonResult> {
  const contentLengthHeader = c.req.header('Content-Length');
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Request body exceeds maximum size of ${maxBytes} bytes.`,
      };
    }
  }

  const rawText = await c.req.text();
  const actualBytes = new TextEncoder().encode(rawText).byteLength;
  if (actualBytes > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: `Request body exceeds maximum size of ${maxBytes} bytes.`,
    };
  }

  if (!rawText.trim()) {
    return { ok: true, data: {} };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'MALFORMED_JSON',
      message: 'Request body must be valid JSON.',
    };
  }
}
