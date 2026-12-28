// =============================================================================
// Project TAFAKKUR — Strict CORS Middleware
// Matches exact origins in `ALLOWED_ORIGIN` (no wildcard `*` with credentials).
// Exposes `applyCorsHeaders()` so error/404 boundaries ALWAYS attach CORS
// headers and never cause browsers to mask HTTP 500/503 as `Failed to fetch`.
// =============================================================================

import type { MiddlewareHandler } from 'hono';
import { parseAllowedOrigins, type WorkerBindings } from '../env.js';

export interface CorsContextLike {
  readonly req: { header(name: string): string | undefined };
  readonly env: WorkerBindings;
  header(name: string, value: string): void;
}

export function resolveAllowedOrigin(c: CorsContextLike): string | null {
  const origin = c.req.header('Origin');
  if (!origin) return null;
  const allowedOrigins = parseAllowedOrigins(c.env);
  return allowedOrigins.includes(origin) ? origin : null;
}

export function applyCorsHeaders(c: CorsContextLike): void {
  const origin = resolveAllowedOrigin(c);
  if (!origin) return;
  c.header('Access-Control-Allow-Origin', origin);
  c.header('Vary', 'Origin');
  c.header('Access-Control-Allow-Credentials', 'true');
  c.header('Access-Control-Expose-Headers', 'Retry-After, X-Request-Id');
}

export function createCorsMiddleware(): MiddlewareHandler<{
  Bindings: WorkerBindings;
}> {
  return async (c, next) => {
    const allowedOrigin = resolveAllowedOrigin(c);

    if (c.req.method === 'OPTIONS') {
      if (!allowedOrigin) {
        return c.body(null, 403);
      }
      c.header('Access-Control-Allow-Origin', allowedOrigin);
      c.header('Vary', 'Origin');
      c.header('Access-Control-Allow-Credentials', 'true');
      c.header(
        'Access-Control-Allow-Methods',
        'GET, POST, PATCH, DELETE, OPTIONS',
      );
      c.header(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, X-Request-Id',
      );
      c.header('Access-Control-Expose-Headers', 'Retry-After, X-Request-Id');
      c.header('Access-Control-Max-Age', '600');
      return c.body(null, 204);
    }

    // Set headers proactively AND re-apply after next() so responses built
    // inside handlers or error paths always carry valid CORS headers.
    applyCorsHeaders(c);
    await next();
    applyCorsHeaders(c);
  };
}
