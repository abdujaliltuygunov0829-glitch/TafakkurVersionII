// =============================================================================
// src/lib/api/__tests__/clientReliability.test.ts
// Verifies idempotent GET retry, silent AbortError handling, single-flight
// 401 token refresh, SWR cache hit/dedupe, and mutation/auth invalidation.
// =============================================================================

import { describe, expect, it, vi } from 'vitest';
import { ApiSwrCache, isAbortError } from '../cache.js';
import { createLiveApiClient } from '../client.js';
import { reconcileFailedTurnSend } from '../turnRecovery.js';
import { ApiClientError, type ClientDebateView } from '../types.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Live API client reliability & SWR cache', () => {
  it('retries idempotent GET once on 503 and transient network error, but never auto-retries POST', async () => {
    let getCalls = 0;
    let postCalls = 0;

    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/topics/daily')) {
        getCalls += 1;
        if (getCalls === 1) {
          return jsonResponse({ error: { code: 'TEMP', message: 'Busy' } }, 503);
        }
        return jsonResponse({ topic: { id: 't1', slug: 's1', question: 'Q?' } });
      }
      if (url.endsWith('/api/health')) {
        getCalls += 1;
        if (getCalls === 3) {
          throw new TypeError('network blip');
        }
        return jsonResponse({ status: 'ok' });
      }
      if (method === 'POST' && url.endsWith('/api/debates')) {
        postCalls += 1;
        return jsonResponse({ error: { code: 'AI_DOWN', message: 'Down' } }, 503);
      }
      return jsonResponse({}, 404);
    });

    const client = createLiveApiClient({
      apiBase: 'https://example.test',
      fetchImpl: fetchMock,
      getToken: async () => 'tok-1',
      refreshToken: async () => null,
      cache: new ApiSwrCache(),
      retryDelayMs: 5,
    });

    const topic = await client.getDailyTopic();
    expect(topic.topic.id).toBe('t1');
    expect(getCalls).toBe(2); // 1 failed 503 + 1 retry

    const health = await client.getHealth();
    expect(health.status).toBe('ok');
    expect(getCalls).toBe(4); // 1 network blip + 1 retry

    await expect(client.createDebate('t1')).rejects.toThrow('Down');
    expect(postCalls).toBe(1); // POST must never auto-retry
  });

  it('aborts silently with AbortError without triggering retries or error banners', async () => {
    let calls = 0;
    const fetchMock: typeof fetch = vi.fn(async () => {
      calls += 1;
      return jsonResponse({ status: 'ok' });
    });

    const client = createLiveApiClient({
      apiBase: 'https://example.test',
      fetchImpl: fetchMock,
      getToken: async () => 'tok-1',
      refreshToken: async () => null,
      cache: new ApiSwrCache(),
      retryDelayMs: 5,
    });

    const controller = new AbortController();
    controller.abort();

    let caught: unknown;
    try {
      await client.getDailyTopic({ signal: controller.signal });
    } catch (err) {
      caught = err;
    }

    expect(isAbortError(caught)).toBe(true);
    expect(calls).toBe(0);
  });

  it('deduplicates concurrent 401 token refreshes behind one single-flight refreshSession call', async () => {
    let currentToken = 'expired-tok';
    let refreshCount = 0;

    const refreshToken = vi.fn(async () => {
      refreshCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      currentToken = 'fresh-tok';
      return currentToken;
    });

    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const headers = new Headers(init?.headers);
      const auth = headers.get('Authorization');
      if (auth !== 'Bearer fresh-tok') {
        return jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401);
      }
      const url = String(input);
      if (url.endsWith('/api/me')) {
        return jsonResponse({ profile: { id: 'u1', weekly_goal: 3, timezone: 'UTC' }, thinking_profile: null, achievements: [] });
      }
      return jsonResponse({ topic: { id: 't1', slug: 's1', question: 'Q?' } });
    });

    const client = createLiveApiClient({
      apiBase: 'https://example.test',
      fetchImpl: fetchMock,
      getToken: async () => currentToken,
      refreshToken,
      cache: new ApiSwrCache(),
      retryDelayMs: 5,
    });

    const [meRes, topicRes] = await Promise.all([
      client.getMe(),
      client.getDailyTopic(),
    ]);

    expect(meRes.profile.id).toBe('u1');
    expect(topicRes.topic.id).toBe('t1');
    expect(refreshCount).toBe(1);
  });

  it('serves SWR cache hits, deduplicates concurrent GETs (even when one caller aborts), and invalidates on mutations & auth expiry', async () => {
    let meFetches = 0;
    let debatesFetches = 0;
    const cache = new ApiSwrCache();

    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/me') && method === 'GET') {
        meFetches += 1;
        await new Promise((r) => setTimeout(r, 15));
        return jsonResponse({
          profile: { id: 'u1', handle: `h${meFetches}`, weekly_goal: 3, timezone: 'UTC' },
          thinking_profile: null,
          achievements: [],
        });
      }
      if (url.endsWith('/api/me/preferences') && method === 'PATCH') {
        return jsonResponse({
          profile: { id: 'u1', handle: 'updated', weekly_goal: 4, timezone: 'UTC' },
        });
      }
      if (url.includes('/api/debates?limit=') && method === 'GET') {
        debatesFetches += 1;
        return jsonResponse({ debates: [] });
      }
      if (url.endsWith('/api/debates') && method === 'POST') {
        return jsonResponse({ debate: { id: 'deb-1' } }, 201);
      }
      return jsonResponse({}, 404);
    });

    const client = createLiveApiClient({
      apiBase: 'https://example.test',
      fetchImpl: fetchMock,
      getToken: async () => 'tok-1',
      refreshToken: async () => null,
      cache,
      retryDelayMs: 5,
    });

    // StrictMode simulation: mount 1 starts fetch and aborts; mount 2 shares the same in-flight fetch
    const ctrl1 = new AbortController();
    const p1 = client.getMe({ signal: ctrl1.signal });
    const p2 = client.getMe();
    ctrl1.abort();

    await expect(p1).rejects.toSatisfy((err: unknown) => isAbortError(err));
    const me1 = await p2;
    expect(me1.profile.handle).toBe('h1');
    expect(meFetches).toBe(1);

    // Subsequent read hits SWR cache immediately (0 extra fetches)
    const me2 = await client.getMe();
    expect(me2.profile.handle).toBe('h1');
    expect(meFetches).toBe(1);

    // Mutation invalidates `me` cache
    await client.updatePreferences({ weekly_goal: 4 });
    const me3 = await client.getMe();
    expect(me3.profile.handle).toBe('h2');
    expect(meFetches).toBe(2);

    // Debates list cached then invalidated on createDebate
    await client.listDebates(50, 0);
    await client.listDebates(50, 0);
    expect(debatesFetches).toBe(1);
    await client.createDebate('t1');
    await client.listDebates(50, 0);
    expect(debatesFetches).toBe(2);

    // Cache clear wipes all entries (simulating sign-out)
    cache.clear();
    expect(cache.peek('me')).toBeNull();
    expect(cache.peek('debates:50:0')).toBeNull();
  });

  it('maps generic Failed to fetch TypeError on POST /turns cleanly without auto-retry and reconciles server state without duplicating turns', async () => {
    let postCalls = 0;
    const fetchMock: typeof fetch = vi.fn(async () => {
      postCalls += 1;
      throw new TypeError('Failed to fetch');
    });

    const client = createLiveApiClient({
      apiBase: 'https://example.test',
      fetchImpl: fetchMock,
      getToken: async () => 'tok-1',
      refreshToken: async () => null,
      cache: new ApiSwrCache(),
      retryDelayMs: 5,
    });

    let caught: unknown;
    try {
      await client.submitTurn('deb-1', 'My reasoned argument.');
    } catch (err) {
      caught = err;
    }

    expect(postCalls).toBe(1); // Must NOT auto-retry POST /turns
    expect(caught).toBeInstanceOf(ApiClientError);
    expect((caught as ApiClientError).code).toBe('NETWORK_ERROR');
    expect((caught as ApiClientError).message).not.toContain('Failed to fetch');

    const baseDebate = {
      id: 'deb-1',
      status: 'ROUND_1',
      turns: [],
    } as unknown as ClientDebateView;

    // Case 1: Turn was NOT saved on server -> not_saved (caller keeps draft intact)
    const notSaved = await reconcileFailedTurnSend(
      { getDebate: vi.fn().mockResolvedValue({ debate: baseDebate }) },
      {
        debateId: 'deb-1',
        round: 'ROUND_1',
        submittedContent: 'My reasoned argument.',
        previousTurnCount: 0,
      },
    );
    expect(notSaved.outcome).toBe('not_saved');

    // Case 2: User turn saved without AI reply -> saved_without_reply (prevents duplicate send)
    const savedNoReplyDebate = {
      ...baseDebate,
      turns: [
        {
          id: 'u1',
          debate_id: 'deb-1',
          round: 'ROUND_1',
          turn_index: 1,
          turn_code: 'T1',
          speaker: 'user',
          position: 'POSITION_A',
          content: 'My reasoned argument.',
          word_count: 3,
          created_at: '2026-12-27T00:00:00Z',
        },
      ],
    } as unknown as ClientDebateView;
    const savedNoReply = await reconcileFailedTurnSend(
      { getDebate: vi.fn().mockResolvedValue({ debate: savedNoReplyDebate }) },
      {
        debateId: 'deb-1',
        round: 'ROUND_1',
        submittedContent: 'My reasoned argument.',
        previousTurnCount: 0,
      },
    );
    expect(savedNoReply.outcome).toBe('saved_without_reply');

    // Case 3: Both user turn AND AI reply already saved -> saved_with_reply (seamless sync)
    const savedWithReplyDebate = {
      ...savedNoReplyDebate,
      turns: [
        ...savedNoReplyDebate.turns,
        {
          id: 'a2',
          debate_id: 'deb-1',
          round: 'ROUND_1',
          turn_index: 2,
          turn_code: 'T2',
          speaker: 'ai',
          position: 'POSITION_B',
          content: 'Counterpoint?',
          word_count: 1,
          created_at: '2026-12-27T00:00:02Z',
        },
      ],
    } as unknown as ClientDebateView;
    const savedWithReply = await reconcileFailedTurnSend(
      { getDebate: vi.fn().mockResolvedValue({ debate: savedWithReplyDebate }) },
      {
        debateId: 'deb-1',
        round: 'ROUND_1',
        submittedContent: 'My reasoned argument.',
        previousTurnCount: 0,
      },
    );
    expect(savedWithReply.outcome).toBe('saved_with_reply');
  });
});
