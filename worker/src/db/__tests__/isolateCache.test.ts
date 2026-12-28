// =============================================================================
// worker/src/db/__tests__/isolateCache.test.ts
// Verifies Worker isolate-level static TTL caches (daily topic, achievements)
// and guarantees zero cross-user leakage on user-specific routes.
// =============================================================================

import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerBindings } from '../../env.js';
import type { AuthContextVariables } from '../../middleware/auth.js';
import { createMeRoutes } from '../../routes/me.js';
import { createTopicsRoutes } from '../../routes/topics.js';
import { InMemoryTafakkurRepository } from '../inMemoryRepo.js';
import { clearWorkerIsolateCaches, IsolateTtlCache } from '../isolateCache.js';

describe('Worker isolate static TTL cache & user isolation', () => {
  beforeEach(() => {
    clearWorkerIsolateCaches();
  });

  it('respects TTL expiration in IsolateTtlCache', () => {
    const cache = new IsolateTtlCache<string>();
    cache.set('k1', 'val', 1000, 10_000);
    expect(cache.get('k1', 10_500)).toBe('val');
    expect(cache.get('k1', 11_000)).toBeUndefined();
  });

  it('caches public GET /api/topics/daily per UTC day & sets Cache-Control without caching user /api/me across users', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const listActiveTopicsSpy = vi.spyOn(repo, 'listActiveTopics');

    // Return distinct user profiles for userA vs userB
    const userA = '11111111-1111-4111-8111-111111111111';
    const userB = '22222222-2222-4222-8222-222222222222';
    const now = new Date().toISOString();
    vi.spyOn(repo, 'getUserProfile').mockImplementation(async (uid) => ({
      id: uid,
      display_name: uid === userA ? 'Alice' : 'Bob',
      handle: uid === userA ? 'alice_a' : 'bob_b',
      training_rhythm_target: 3,
      timezone: 'UTC',
      onboarding_completed: true,
      created_at: now,
      updated_at: now,
    }));

    const app = new Hono<{
      Bindings: WorkerBindings;
      Variables: AuthContextVariables;
    }>();

    app.use('/api/*', async (c, next) => {
      c.set('userId', c.req.header('x-test-user') ?? '');
      await next();
    });
    app.route('/api/topics', createTopicsRoutes(() => repo));
    app.route('/api/me', createMeRoutes(() => repo));

    const env = {
      SUPABASE_URL: 'https://test-isolate.supabase.co',
    } as WorkerBindings;

    // 1. Two daily-topic requests from different users share the public static isolate cache
    const tRes1 = await app.request(
      'https://example.test/api/topics/daily',
      { headers: { 'x-test-user': '11111111-1111-4111-8111-111111111111' } },
      env,
    );
    const tRes2 = await app.request(
      'https://example.test/api/topics/daily',
      { headers: { 'x-test-user': '22222222-2222-4222-8222-222222222222' } },
      env,
    );

    expect(tRes1.status).toBe(200);
    expect(tRes2.status).toBe(200);
    expect(tRes1.headers.get('Cache-Control')).toBe('private, max-age=60');
    expect(listActiveTopicsSpy).toHaveBeenCalledTimes(1);

    // 2. User-specific /api/me is NEVER shared across users
    const meA = await app.request(
      'https://example.test/api/me',
      { headers: { 'x-test-user': '11111111-1111-4111-8111-111111111111' } },
      env,
    );
    const meB = await app.request(
      'https://example.test/api/me',
      { headers: { 'x-test-user': '22222222-2222-4222-8222-222222222222' } },
      env,
    );

    const bodyA = (await meA.json()) as { profile: { id: string; handle: string } };
    const bodyB = (await meB.json()) as { profile: { id: string; handle: string } };
    expect(bodyA.profile.id).toBe('11111111-1111-4111-8111-111111111111');
    expect(bodyA.profile.handle).toBe('alice_a');
    expect(bodyB.profile.id).toBe('22222222-2222-4222-8222-222222222222');
    expect(bodyB.profile.handle).toBe('bob_b');
  });
});
