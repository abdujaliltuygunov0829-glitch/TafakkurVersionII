// =============================================================================
// Project TAFAKKUR — Curated Topics Route
// Route: GET /api/topics/daily (strictly redacted PublicTopicDTO)
// =============================================================================

import { Hono } from 'hono';
import {
  dailyTopicIsolateCache,
  getUtcDateKey,
  ISOLATE_CACHE_TTLS,
} from '../db/isolateCache.js';
import type { TafakkurRepository } from '../db/repository.js';
import type { WorkerBindings } from '../env.js';
import type { AuthContextVariables } from '../middleware/auth.js';
import {
  pickDailyTopic,
  toPublicTopicDTO,
  type PublicTopicDTO,
} from './dto.js';

export function createTopicsRoutes(
  getRepo: (env: WorkerBindings) => TafakkurRepository,
): Hono<{ Bindings: WorkerBindings; Variables: AuthContextVariables }> {
  const app = new Hono<{
    Bindings: WorkerBindings;
    Variables: AuthContextVariables;
  }>();

  app.get('/daily', async (c) => {
    const scope = (c.env.SUPABASE_URL?.trim() || 'local').toLowerCase();
    const cacheKey = `${scope}:${getUtcDateKey()}`;
    const cached = dailyTopicIsolateCache.get(cacheKey) as
      | PublicTopicDTO
      | undefined;

    c.header('Cache-Control', 'private, max-age=60');

    if (cached) {
      return c.json({ topic: cached });
    }

    const repo = getRepo(c.env);
    const topics = await repo.listActiveTopics();
    const daily = pickDailyTopic(topics);

    if (!daily) {
      return c.json(
        { error: { code: 'NO_TOPICS', message: 'No active topics available.' } },
        404,
      );
    }

    const dto = toPublicTopicDTO(daily);
    dailyTopicIsolateCache.set(
      cacheKey,
      dto,
      ISOLATE_CACHE_TTLS.DAILY_TOPIC_MS,
    );

    return c.json({ topic: dto });
  });

  return app;
}
