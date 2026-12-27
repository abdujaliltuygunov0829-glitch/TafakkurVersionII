// =============================================================================
// Project TAFAKKUR — Strict CORS Middleware
// Matches exact origins in `ALLOWED_ORIGIN` (no wildcard `*` with credentials).
// =============================================================================

import type { MiddlewareHandler } from 'hono';
import { parseAllowedOrigins, type WorkerBindings } from '../env.js';

export function createCorsMiddleware(): MiddlewareHandler<{
  Bindings: WorkerBindings;
}> {
  return async (c, next) => {
    const origin = c.req.header('Origin');
    const allowedOrigins = parseAllowedOrigins(c.env);
    const isAllowed = Boolean(origin && allowedOrigins.includes(origin));

    if (c.req.method === 'OPTIONS') {
      if (!isAllowed || !origin) {
        return c.body(null, 403);
      }
      c.header('Access-Control-Allow-Origin', origin);
      c.header('Vary', 'Origin');
      c.header('Access-Control-Allow-Credentials', 'true');
      c.header(
        'Access-Control-Allow-Methods',
        'GET, POST, PATCH, DELETE, OPTIONS',
      );
      c.header(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type',
      );
      c.header('Access-Control-Expose-Headers', 'Retry-After');
      c.header('Access-Control-Max-Age', '600');
      return c.body(null, 204);
    }

    await next();

    if (isAllowed && origin) {
      c.header('Access-Control-Allow-Origin', origin);
      c.header('Vary', 'Origin');
      c.header('Access-Control-Allow-Credentials', 'true');
      c.header('Access-Control-Expose-Headers', 'Retry-After');
    }
  };
}
