// =============================================================================
// Project TAFAKKUR — Curated Topics Routes
// Routes:
//   - GET /api/topics       (full active catalog, strictly redacted PublicTopicDTO[])
//   - GET /api/topics/daily (today's featured topic, strictly redacted PublicTopicDTO)
// =============================================================================

import { Hono } from 'hono';
import { isSupportedLocale, type Locale } from '../../../shared/types/domain.js';
import {
  activeTopicsIsolateCache,
  dailyTopicIsolateCache,
  getUtcDateKey,
  ISOLATE_CACHE_TTLS,
} from '../db/isolateCache.js';
import type { TafakkurRepository, TopicRecord } from '../db/repository.js';
import type { WorkerBindings } from '../env.js';
import type { AuthContextVariables } from '../middleware/auth.js';
import {
  applyTopicTranslation,
  pickDailyTopic,
  toPublicTopicDTO,
  type PublicTopicDTO,
} from './dto.js';

function resolveQueryLocale(raw: string | undefined): Locale {
  return isSupportedLocale(raw) ? raw : 'en';
}

export function createTopicsRoutes(
  getRepo: (env: WorkerBindings) => TafakkurRepository,
): Hono<{ Bindings: WorkerBindings; Variables: AuthContextVariables }> {
  const app = new Hono<{
    Bindings: WorkerBindings;
    Variables: AuthContextVariables;
  }>();

  app.get('/', async (c) => {
    const locale = resolveQueryLocale(c.req.query('locale'));
    const scope = (c.env.SUPABASE_URL?.trim() || 'local').toLowerCase();
    const cacheKey = `${scope}:active_records:${locale}`;
    let records = activeTopicsIsolateCache.get(cacheKey) as
      | readonly TopicRecord[]
      | undefined;

    c.header('Cache-Control', 'private, max-age=60');

    if (!records) {
      const repo = getRepo(c.env);
      const baseRecords = await repo.listActiveTopics();
      if (locale !== 'en' && repo.listTopicTranslations) {
        const translations = await repo.listTopicTranslations(locale);
        records = baseRecords.map((topic) =>
          applyTopicTranslation(topic, translations.get(topic.id)),
        );
      } else {
        records = baseRecords;
      }
      activeTopicsIsolateCache.set(
        cacheKey,
        records,
        ISOLATE_CACHE_TTLS.ACTIVE_TOPICS_MS,
      );
    }

    const daily = pickDailyTopic(records, getUtcDateKey());
    const topics: PublicTopicDTO[] = records.map(toPublicTopicDTO);

    return c.json({
      topics,
      daily_topic_id: daily?.id ?? null,
      locale,
    });
  });

  app.get('/daily', async (c) => {
    const locale = resolveQueryLocale(c.req.query('locale'));
    const scope = (c.env.SUPABASE_URL?.trim() || 'local').toLowerCase();
    const cacheKey = `${scope}:${getUtcDateKey()}:${locale}`;
    const cached = dailyTopicIsolateCache.get(cacheKey) as
      | PublicTopicDTO
      | undefined;

    c.header('Cache-Control', 'private, max-age=60');

    if (cached) {
      return c.json({ topic: cached, locale });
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

    const localizedDaily =
      locale !== 'en' && repo.getTopicTranslation
        ? applyTopicTranslation(
            daily,
            await repo.getTopicTranslation(daily.id, locale),
          )
        : locale !== 'en' && repo.listTopicTranslations
          ? applyTopicTranslation(
              daily,
              (await repo.listTopicTranslations(locale)).get(daily.id),
            )
          : daily;

    const dto = toPublicTopicDTO(localizedDaily);
    dailyTopicIsolateCache.set(
      cacheKey,
      dto,
      ISOLATE_CACHE_TTLS.DAILY_TOPIC_MS,
    );

    return c.json({ topic: dto, locale });
  });

  return app;
}
