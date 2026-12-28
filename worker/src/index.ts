// =============================================================================
// Project TAFAKKUR — Cloudflare Workers + Hono Entrypoint
// Exports `createApp()` factory (for testing) and default `{ fetch, scheduled }`.
// =============================================================================

import type { ExecutionContext, ScheduledEvent } from '@cloudflare/workers-types';
import { Hono } from 'hono';
import { getDefaultEvaluationVersions } from '../../shared/config/versions.js';
import { FallbackAIProvider } from './ai/fallbackProvider.js';
import type { AIProvider, AIUsageLogRecord } from './ai/types.js';
import {
  getSharedLocalInMemoryRepo,
  InMemoryTafakkurRepository,
} from './db/inMemoryRepo.js';
import type { TafakkurRepository } from './db/repository.js';
import { SupabaseRestRepository } from './db/supabaseRest.js';
import {
  listConfiguredProviderNames,
  resolveDevNoDbMode,
  resolveSupabaseSecretKey,
  resolveSupabaseUrl,
  toAIEnvConfig,
  type WorkerBindings,
} from './env.js';
import {
  createAuthMiddleware,
  type AuthContextVariables,
  type AuthMiddlewareOptions,
} from './middleware/auth.js';
import { applyCorsHeaders, createCorsMiddleware } from './middleware/cors.js';
import { createDebatesRoutes } from './routes/debates.js';
import { createMeRoutes } from './routes/me.js';
import { createTopicsRoutes } from './routes/topics.js';

export interface AppFactoryDependencies {
  readonly getRepo?: (env: WorkerBindings) => TafakkurRepository;
  readonly getAIProvider?: (
    env: WorkerBindings,
    execCtx?: { waitUntil(p: Promise<unknown>): void },
    options?: { readonly maxExternalRequests?: number },
  ) => AIProvider;
  readonly authOptions?: AuthMiddlewareOptions;
}

function defaultGetRepo(env: WorkerBindings): TafakkurRepository {
  if (
    env.DEV_NO_DB === 'true' &&
    (!env.SUPABASE_URL?.trim() ||
      env.ENVIRONMENT?.trim().toLowerCase() === 'local')
  ) {
    return getSharedLocalInMemoryRepo();
  }
  return new SupabaseRestRepository({
    supabaseUrl: resolveSupabaseUrl(env),
    serviceRoleKey: resolveSupabaseSecretKey(env),
  });
}

export function createApp(deps?: AppFactoryDependencies) {
  const getRepo = deps?.getRepo ?? defaultGetRepo;
  const getAIProvider =
    deps?.getAIProvider ??
    ((
      env: WorkerBindings,
      execCtx?: { waitUntil(p: Promise<unknown>): void },
      options?: { readonly maxExternalRequests?: number },
    ) => {
      const repo = getRepo(env);
      const bufferedUsage: AIUsageLogRecord[] = [];
      const flush = (): void => {
        if (bufferedUsage.length === 0) return;
        const batch = bufferedUsage.splice(0, bufferedUsage.length);
        const work = repo.insertAIUsageLogsBatch(batch).catch(() => {
          // Non-blocking batched telemetry: never crash or delay user responses
        });
        if (execCtx) {
          execCtx.waitUntil(work);
        }
      };

      return new FallbackAIProvider({
        env: toAIEnvConfig(env),
        maxExternalRequests: options?.maxExternalRequests ?? 30,
        onUsage: (record) => {
          bufferedUsage.push(record);
        },
        onFlushUsage: () => {
          flush();
        },
      });
    });

  const app = new Hono<{
    Bindings: WorkerBindings;
    Variables: AuthContextVariables;
  }>();

  // Global strict CORS
  app.use('/api/*', createCorsMiddleware());

  // Fail closed with HTTP 500 if DEV_NO_DB=true is ever set on a non-loopback host
  app.use('/api/*', async (c, next) => {
    if (resolveDevNoDbMode(c.env, c.req.url) === 'misconfigured') {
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
    await next();
  });

  // Local dev status endpoint (404 unless DEV_NO_DB local loopback mode is active)
  app.get('/api/dev/status', (c) => {
    if (resolveDevNoDbMode(c.env, c.req.url) !== 'active') {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } },
        404,
      );
    }
    const repo = getRepo(c.env);
    const cachedEvaluationsCount =
      repo instanceof InMemoryTafakkurRepository
        ? repo.getCachedEvaluationsCount()
        : getSharedLocalInMemoryRepo().getCachedEvaluationsCount();

    return c.json({
      mode: 'local_no_db',
      providersConfigured: listConfiguredProviderNames(c.env),
      cachedEvaluationsCount,
    });
  });

  // Public health endpoint (zero secrets or internal config)
  app.get('/api/health', (c) => {
    const versions = getDefaultEvaluationVersions();
    return c.json({
      status: 'ok',
      versions: {
        pipeline_version: versions.pipeline_version,
        rubric_version: versions.rubric_version,
        qualification_rules_version: versions.qualification_rules_version,
        scoring_config_version: versions.scoring_config_version,
      },
    });
  });

  // Protected API routes (strict JWT/JWKS verification)
  const authMiddleware = createAuthMiddleware(deps?.authOptions);
  app.use('/api/me', authMiddleware);
  app.use('/api/me/*', authMiddleware);
  app.use('/api/topics/*', authMiddleware);
  app.use('/api/debates', authMiddleware);
  app.use('/api/debates/*', authMiddleware);

  app.route('/api/me', createMeRoutes(getRepo));
  app.route('/api/topics', createTopicsRoutes(getRepo));
  app.route(
    '/api/debates',
    createDebatesRoutes({ getRepo, getAIProvider }),
  );

  // Safe 404 handler (always attach CORS headers for allowed origins)
  app.notFound((c) => {
    applyCorsHeaders(c);
    return c.json(
      { error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } },
      404,
    );
  });

  // Global safe error handler — NEVER leaks stack traces, secrets, or raw prompts to clients
  // Always attaches CORS headers so browsers read the structured 500 JSON instead of `Failed to fetch`.
  app.onError((err, c) => {
    applyCorsHeaders(c);
    const errorName = err instanceof Error ? err.name : 'UnknownError';
    const rawMessage = err instanceof Error ? err.message : String(err);
    const errorMessage = rawMessage
      .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
      .replace(/sb_secret_\S+/gi, 'sb_secret_[REDACTED]')
      .slice(0, 300);
    const stackTop =
      err instanceof Error && typeof err.stack === 'string'
        ? err.stack
            .split('\n')
            .slice(0, 4)
            .map((line) => line.trim())
            .join(' | ')
        : undefined;

    console.error('[worker_error]', {
      method: c.req.method,
      path: c.req.path,
      errorName,
      errorMessage,
      stackTop,
    });

    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred.',
        },
      },
      500,
    );
  });

  return app;
}

const defaultApp = createApp();

export async function handleScheduled(
  env: WorkerBindings,
  getRepoFn: (e: WorkerBindings) => TafakkurRepository = defaultGetRepo,
): Promise<{ deleted_rate_limits: number; deleted_abandoned_debates: number } | null> {
  try {
    const repo = getRepoFn(env);
    const result = await repo.cleanupExpiredData(30);
    console.info(
      `[cron_cleanup] deleted_rate_limits=${result.deleted_rate_limits} deleted_abandoned_debates=${result.deleted_abandoned_debates}`,
    );
    return result;
  } catch (err) {
    console.error(
      `[cron_cleanup] failed: ${err instanceof Error ? err.name : 'Error'}`,
    );
    return null;
  }
}

export default {
  fetch: defaultApp.fetch,
  scheduled(
    _event: ScheduledEvent,
    env: WorkerBindings,
    ctx: ExecutionContext,
  ): void {
    ctx.waitUntil(handleScheduled(env));
  },
};
