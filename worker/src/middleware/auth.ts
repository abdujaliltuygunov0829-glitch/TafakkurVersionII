// =============================================================================
// Project TAFAKKUR — JWT / JWKS Auth Middleware (Web Crypto via `jose`)
// Prefers remote JWKS cached per isolate; supports optional HS256 fallback.
// Never trusts `user_metadata` for roles or authorization.
// =============================================================================

import type { MiddlewareHandler } from 'hono';
import { createRemoteJWKSet, jwtVerify, type JSONWebKeySet, createLocalJWKSet } from 'jose';
import { LOCAL_DEV_USER_ID } from '../db/inMemoryRepo.js';
import {
  resolveDevNoDbMode,
  resolveSupabaseIssuer,
  resolveSupabaseJwksUrl,
  type WorkerBindings,
} from '../env.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function getCachedRemoteJwks(jwksUrl: string): ReturnType<typeof createRemoteJWKSet> {
  let jwks = jwksCache.get(jwksUrl);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(jwksUrl), {
      cacheMaxAge: 600_000,
      cooldownDuration: 30_000,
      timeoutDuration: 5_000,
    });
    jwksCache.set(jwksUrl, jwks);
  }
  return jwks;
}

export interface AuthContextVariables {
  userId: string;
}

export interface AuthMiddlewareOptions {
  /** Optional local JWKS for deterministic offline unit tests (zero network). */
  readonly localJwks?: JSONWebKeySet;
}

/**
 * Verifies a Supabase Bearer JWT using JWKS (preferred) or optional HS256 secret.
 * Validates `exp`, `iss` (`${SUPABASE_URL}/auth/v1`), and `sub` (UUID).
 */
export async function verifySupabaseJwt(
  token: string,
  env: WorkerBindings,
  options?: AuthMiddlewareOptions,
): Promise<string | null> {
  const issuer = resolveSupabaseIssuer(env);

  try {
    let payload: { sub?: unknown };

    if (options?.localJwks) {
      const localSet = createLocalJWKSet(options.localJwks);
      const verified = await jwtVerify(token, localSet, { issuer });
      payload = verified.payload;
    } else {
      try {
        const jwks = getCachedRemoteJwks(resolveSupabaseJwksUrl(env));
        const verified = await jwtVerify(token, jwks, { issuer });
        payload = verified.payload;
      } catch (jwksErr) {
        const hsSecret = env.SUPABASE_JWT_SECRET?.trim();
        if (!hsSecret) {
          throw jwksErr;
        }
        const secretBytes = new TextEncoder().encode(hsSecret);
        const verified = await jwtVerify(token, secretBytes, {
          issuer,
          algorithms: ['HS256'],
        });
        payload = verified.payload;
      }
    }

    if (typeof payload.sub !== 'string' || !UUID_REGEX.test(payload.sub)) {
      return null;
    }

    return payload.sub;
  } catch {
    return null;
  }
}

export function createAuthMiddleware(
  options?: AuthMiddlewareOptions,
): MiddlewareHandler<{ Bindings: WorkerBindings; Variables: AuthContextVariables }> {
  return async (c, next) => {
    const devMode = resolveDevNoDbMode(c.env, c.req.url);
    if (devMode === 'misconfigured') {
      return c.json(
        {
          error: {
            code: 'MISCONFIGURED_DEV_MODE',
            message: 'DEV_NO_DB is forbidden outside local loopback development.',
          },
        },
        500,
      );
    }
    if (devMode === 'active') {
      c.set('userId', LOCAL_DEV_USER_ID);
      await next();
      return;
    }

    const authHeader = c.req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json(
        { error: { code: 'UNAUTHORIZED', message: 'Missing Bearer token.' } },
        401,
      );
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return c.json(
        { error: { code: 'UNAUTHORIZED', message: 'Empty Bearer token.' } },
        401,
      );
    }

    const userId = await verifySupabaseJwt(token, c.env, options);
    if (!userId) {
      return c.json(
        {
          error: {
            code: 'UNAUTHORIZED',
            message: 'Invalid or expired authentication token.',
          },
        },
        401,
      );
    }

    c.set('userId', userId);
    await next();
  };
}
