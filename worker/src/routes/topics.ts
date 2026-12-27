// =============================================================================
// Project TAFAKKUR — Curated Topics Route
// Route: GET /api/topics/daily (strictly redacted PublicTopicDTO)
// =============================================================================

import { Hono } from 'hono';
import type { TafakkurRepository } from '../db/repository.js';
import type { WorkerBindings } from '../env.js';
import type { AuthContextVariables } from '../middleware/auth.js';
import { pickDailyTopic, toPublicTopicDTO } from './dto.js';

export function createTopicsRoutes(
  getRepo: (env: WorkerBindings) => TafakkurRepository,
): Hono<{ Bindings: WorkerBindings; Variables: AuthContextVariables }> {
  const app = new Hono<{
    Bindings: WorkerBindings;
    Variables: AuthContextVariables;
  }>();

  app.get('/daily', async (c) => {
    const repo = getRepo(c.env);
    const topics = await repo.listActiveTopics();
    const daily = pickDailyTopic(topics);

    if (!daily) {
      return c.json(
        { error: { code: 'NO_TOPICS', message: 'No active topics available.' } },
        404,
      );
    }

    return c.json({ topic: toPublicTopicDTO(daily) });
  });

  return app;
}
