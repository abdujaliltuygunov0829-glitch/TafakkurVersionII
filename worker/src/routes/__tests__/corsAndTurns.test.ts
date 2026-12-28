// =============================================================================
// worker/src/routes/__tests__/corsAndTurns.test.ts
// Verifies Access-Control-Allow-Origin is preserved on 500 onError, 404,
// and 503 POST /turns failures (never masked as `Failed to fetch` in Chrome).
// =============================================================================

import { describe, expect, it, vi } from 'vitest';
import { AllProvidersFailedError } from '../../ai/fallbackProvider.js';
import type { AIProvider } from '../../ai/types.js';
import { InMemoryTafakkurRepository } from '../../db/inMemoryRepo.js';
import type { WorkerBindings } from '../../env.js';
import { createApp } from '../../index.js';

const DEV_ENV = {
  ENVIRONMENT: 'local',
  DEV_NO_DB: 'true',
  ALLOWED_ORIGIN: 'http://localhost:5173',
} as WorkerBindings;

describe('Worker CORS preservation on 500, 404, and 503 POST /turns errors', () => {
  it('attaches Access-Control-Allow-Origin on uncaught 500 errors (app.onError) and 404 responses', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    vi.spyOn(repo, 'listUserDebates').mockRejectedValueOnce(
      new Error('Simulated unexpected DB crash'),
    );

    const app = createApp({ getRepo: () => repo });

    // Uncaught 500 via app.onError
    const res500 = await app.request(
      'http://127.0.0.1:8787/api/debates',
      {
        method: 'GET',
        headers: { Origin: 'http://localhost:5173' },
      },
      DEV_ENV,
    );
    expect(res500.status).toBe(500);
    expect(res500.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://localhost:5173',
    );
    const body500 = (await res500.json()) as { error: { code: string } };
    expect(body500.error.code).toBe('INTERNAL_ERROR');

    // 404 via app.notFound
    const res404 = await app.request(
      'http://127.0.0.1:8787/api/does-not-exist',
      {
        method: 'GET',
        headers: { Origin: 'http://localhost:5173' },
      },
      DEV_ENV,
    );
    expect(res404.status).toBe(404);
    expect(res404.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://localhost:5173',
    );

    // Disallowed origin gets NO ACAO header on 500
    vi.spyOn(repo, 'listUserDebates').mockRejectedValueOnce(
      new Error('Another crash'),
    );
    const resEvil = await app.request(
      'http://127.0.0.1:8787/api/debates',
      {
        method: 'GET',
        headers: { Origin: 'https://evil.example' },
      },
      DEV_ENV,
    );
    expect(resEvil.status).toBe(500);
    expect(resEvil.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('preserves CORS headers and savedUserTurn on 503 POST /turns AI failure', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const failingAi = {
      generateDebateTurn: vi.fn().mockRejectedValue(
        new AllProvidersFailedError('debate_turn', [
          { provider: 'gemini', errorCode: 'TIMEOUT' },
          { provider: 'groq', errorCode: 'TIMEOUT' },
        ]),
      ),
      flushUsageLogs: vi.fn().mockResolvedValue(undefined),
    } as unknown as AIProvider;

    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => failingAi,
    });

    const topics = await repo.listActiveTopics();
    const createRes = await app.request(
      'http://127.0.0.1:8787/api/debates',
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ topic_id: topics[0]!.id }),
      },
      DEV_ENV,
    );
    const { debate } = (await createRes.json()) as { debate: { id: string } };

    await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/start`,
      {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173' },
      },
      DEV_ENV,
    );

    // OPTIONS preflight
    const optRes = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/turns`,
      {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:5173' },
      },
      DEV_ENV,
    );
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://localhost:5173',
    );

    // POST /turns when AI fails -> 503 with CORS + savedUserTurn
    const turnRes = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/turns`,
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          content: 'Scoped audits create real incentives for safety.',
        }),
      },
      DEV_ENV,
    );
    expect(turnRes.status).toBe(503);
    expect(turnRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://localhost:5173',
    );
    const body = (await turnRes.json()) as {
      error: { code: string };
      savedUserTurn?: { content: string };
    };
    expect(body.error.code).toBe('AI_UNAVAILABLE');
    expect(body.savedUserTurn?.content).toBe(
      'Scoped audits create real incentives for safety.',
    );
  });
});
