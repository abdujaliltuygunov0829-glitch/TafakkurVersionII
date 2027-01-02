// =============================================================================
// worker/src/routes/__tests__/hardeningV14.test.ts
// Regression tests for backend-v1.4 production hardening:
//   1. Multi-origin CORS via ALLOWED_ORIGINS + ALLOWED_ORIGIN (never wildcard *)
//   2. Global 413 PAYLOAD_TOO_LARGE guard (> 32 KB) with CORS + X-Request-Id
//   3. X-Request-Id propagation on 200, 404, 413, and 500 (onError + request_id)
//   4. Per-user rate limits (429 + Retry-After) on POST /debates, GET /me/export,
//      and PATCH /me/preferences
//   5. Bounded GET /api/debates limit clamping & GET /api/me/export debate cap
//   6. evaluation_cache cross-debate turn_id remapping + quote_excerpt re-grounding
//   7. scheduled() cron handler passes p_abandoned_days=30 to cleanup_expired_data
// =============================================================================

import { describe, expect, it, vi } from 'vitest';
import { getDefaultEvaluationVersions } from '../../../../shared/config/versions.js';
import type { ThinkingReportDTO } from '../../../../shared/types/domain.js';
import {
  InMemoryTafakkurRepository,
  LOCAL_DEV_USER_ID,
} from '../../db/inMemoryRepo.js';
import { runPrePass } from '../../engine/prePass.js';
import type { WorkerBindings } from '../../env.js';
import { createApp, handleScheduled } from '../../index.js';
import {
  restampCachedEvaluationBundle,
  type EvaluationPipelineBundle,
} from '../../pipeline/evaluationPipeline.js';
import { EXPORT_MAX_DEBATES } from '../me.js';

const MULTI_ORIGIN_ENV = {
  ENVIRONMENT: 'local',
  DEV_NO_DB: 'true',
  ALLOWED_ORIGIN: 'http://localhost:5173',
  ALLOWED_ORIGINS:
    'https://tafakkur.pages.dev, https://tafakkur.app , *',
} as WorkerBindings;

describe('backend-v1.4 hardening', () => {
  it('supports multi-origin ALLOWED_ORIGINS alongside ALLOWED_ORIGIN, never reflects wildcard or evil origins, and exposes X-Request-Id', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const app = createApp({ getRepo: () => repo });

    for (const allowedOrigin of [
      'http://localhost:5173',
      'https://tafakkur.pages.dev',
      'https://tafakkur.app',
    ]) {
      const preflight = await app.request(
        'http://127.0.0.1:8787/api/health',
        {
          method: 'OPTIONS',
          headers: { Origin: allowedOrigin },
        },
        MULTI_ORIGIN_ENV,
      );
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(
        allowedOrigin,
      );
      expect(preflight.headers.get('Access-Control-Expose-Headers')).toContain(
        'X-Request-Id',
      );
      expect(preflight.headers.get('X-Request-Id')).toBeTruthy();

      const res = await app.request(
        'http://127.0.0.1:8787/api/health',
        { method: 'GET', headers: { Origin: allowedOrigin } },
        MULTI_ORIGIN_ENV,
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(allowedOrigin);
      expect(res.headers.get('Access-Control-Expose-Headers')).toContain(
        'X-Request-Id',
      );
    }

    const evilPreflight = await app.request(
      'http://127.0.0.1:8787/api/health',
      { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } },
      MULTI_ORIGIN_ENV,
    );
    expect(evilPreflight.status).toBe(403);
    expect(evilPreflight.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const evilGet = await app.request(
      'http://127.0.0.1:8787/api/health',
      { method: 'GET', headers: { Origin: 'https://evil.example' } },
      MULTI_ORIGIN_ENV,
    );
    expect(evilGet.status).toBe(200);
    expect(evilGet.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('allows single-label Cloudflare Pages deployment preview subdomains when explicitly configured, and rejects spoofed or overly broad wildcards', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const app = createApp({ getRepo: () => repo });
    const previewEnv = {
      ENVIRONMENT: 'local',
      DEV_NO_DB: 'true',
      ALLOWED_ORIGINS:
        'https://tafakkur-app-4fe.pages.dev,https://*.tafakkur-app-4fe.pages.dev,https://*.pages.dev,http://localhost:5173',
    } as WorkerBindings;

    const previewOrigin = 'https://5a2bcd45.tafakkur-app-4fe.pages.dev';
    const optOk = await app.request(
      'http://127.0.0.1:8787/api/topics/daily',
      { method: 'OPTIONS', headers: { Origin: previewOrigin } },
      previewEnv,
    );
    expect(optOk.status).toBe(204);
    expect(optOk.headers.get('Access-Control-Allow-Origin')).toBe(previewOrigin);

    const getOk = await app.request(
      'http://127.0.0.1:8787/api/health',
      { method: 'GET', headers: { Origin: previewOrigin } },
      previewEnv,
    );
    expect(getOk.status).toBe(200);
    expect(getOk.headers.get('Access-Control-Allow-Origin')).toBe(previewOrigin);

    for (const badOrigin of [
      'https://evil-tafakkur-app-4fe.pages.dev',
      'https://a.b.tafakkur-app-4fe.pages.dev',
      'http://5a2bcd45.tafakkur-app-4fe.pages.dev',
      'https://other-project.pages.dev',
      'https://evil.example',
    ]) {
      const optBad = await app.request(
        'http://127.0.0.1:8787/api/topics/daily',
        { method: 'OPTIONS', headers: { Origin: badOrigin } },
        previewEnv,
      );
      expect(optBad.status).toBe(403);
      expect(optBad.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
  });

  it('rejects oversized mutating requests (> 32 KB) with HTTP 413, CORS, and X-Request-Id (with or without Content-Length)', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const app = createApp({ getRepo: () => repo });
    const oversizedPayload = JSON.stringify({ topic_id: 'a'.repeat(40_000) });

    // With explicit Content-Length header
    const withLengthRes = await app.request(
      'http://127.0.0.1:8787/api/debates',
      {
        method: 'POST',
        headers: {
          Origin: 'https://tafakkur.pages.dev',
          'Content-Type': 'application/json',
          'Content-Length': String(oversizedPayload.length),
        },
        body: oversizedPayload,
      },
      MULTI_ORIGIN_ENV,
    );
    expect(withLengthRes.status).toBe(413);
    expect(withLengthRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://tafakkur.pages.dev',
    );
    expect(withLengthRes.headers.get('X-Request-Id')).toBeTruthy();
    const body1 = (await withLengthRes.json()) as { error: { code: string } };
    expect(body1.error.code).toBe('PAYLOAD_TOO_LARGE');

    // Streaming body without Content-Length header
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(oversizedPayload));
        controller.close();
      },
    });
    const streamReq = new Request('http://127.0.0.1:8787/api/debates', {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:5173',
        'Content-Type': 'application/json',
      },
      body: stream,
      // @ts-expect-error Node fetch requires duplex for streaming Request bodies
      duplex: 'half',
    });
    const withoutLengthRes = await app.fetch(streamReq, MULTI_ORIGIN_ENV);
    expect(withoutLengthRes.status).toBe(413);
    expect(withoutLengthRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://localhost:5173',
    );
    expect(withoutLengthRes.headers.get('X-Request-Id')).toBeTruthy();
  });

  it('attaches X-Request-Id on 200, 404, and 500 responses and includes request_id in 500 JSON', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const throwingRepo = Object.create(repo) as InMemoryTafakkurRepository;
    throwingRepo.getUserProfile = vi.fn().mockRejectedValue(
      new Error('Simulated DB boom'),
    );
    const consoleSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    try {
      const app = createApp({ getRepo: () => throwingRepo });

      // 200 reusing safe caller X-Request-Id
      const okRes = await app.request(
        'http://127.0.0.1:8787/api/health',
        {
          method: 'GET',
          headers: { 'X-Request-Id': 'req-client-12345' },
        },
        MULTI_ORIGIN_ENV,
      );
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get('X-Request-Id')).toBe('req-client-12345');

      // 404 rejecting unsafe X-Request-Id and generating a fresh UUID
      const notFoundRes = await app.request(
        'http://127.0.0.1:8787/api/does-not-exist',
        {
          method: 'GET',
          headers: {
            Origin: 'http://localhost:5173',
            'X-Request-Id': 'bad header with spaces!',
          },
        },
        MULTI_ORIGIN_ENV,
      );
      expect(notFoundRes.status).toBe(404);
      const nfId = notFoundRes.headers.get('X-Request-Id');
      expect(nfId).toBeTruthy();
      expect(nfId).not.toContain(' ');
      expect(notFoundRes.headers.get('Access-Control-Allow-Origin')).toBe(
        'http://localhost:5173',
      );

      // 500 onError includes CORS, X-Request-Id header, and error.request_id
      const errRes = await app.request(
        'http://127.0.0.1:8787/api/me',
        {
          method: 'GET',
          headers: { Origin: 'https://tafakkur.app' },
        },
        MULTI_ORIGIN_ENV,
      );
      expect(errRes.status).toBe(500);
      expect(errRes.headers.get('Access-Control-Allow-Origin')).toBe(
        'https://tafakkur.app',
      );
      const errReqId = errRes.headers.get('X-Request-Id');
      expect(errReqId).toBeTruthy();
      const errBody = (await errRes.json()) as {
        error: { code: string; request_id?: string };
      };
      expect(errBody.error.code).toBe('INTERNAL_ERROR');
      expect(errBody.error.request_id).toBe(errReqId);
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('enforces 429 RATE_LIMITED with Retry-After on POST /api/debates, GET /api/me/export, and PATCH /api/me/preferences', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const app = createApp({ getRepo: () => repo });
    const topics = await repo.listActiveTopics();
    const topicId = topics[0]!.id;

    // POST /api/debates: 10 allowed, 11th returns 429 + Retry-After
    for (let i = 0; i < 10; i += 1) {
      const r = await app.request(
        'http://127.0.0.1:8787/api/debates',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic_id: topicId }),
        },
        MULTI_ORIGIN_ENV,
      );
      expect(r.status).toBe(201);
    }
    const blockedDebate = await app.request(
      'http://127.0.0.1:8787/api/debates',
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ topic_id: topicId }),
      },
      MULTI_ORIGIN_ENV,
    );
    expect(blockedDebate.status).toBe(429);
    expect(blockedDebate.headers.get('Retry-After')).toBe('60');
    expect(blockedDebate.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://localhost:5173',
    );

    // GET /api/me/export: 5 allowed, 6th returns 429 + Retry-After
    for (let i = 0; i < 5; i += 1) {
      const r = await app.request(
        'http://127.0.0.1:8787/api/me/export',
        { method: 'GET' },
        MULTI_ORIGIN_ENV,
      );
      expect(r.status).toBe(200);
    }
    const blockedExport = await app.request(
      'http://127.0.0.1:8787/api/me/export',
      { method: 'GET', headers: { Origin: 'http://localhost:5173' } },
      MULTI_ORIGIN_ENV,
    );
    expect(blockedExport.status).toBe(429);
    expect(blockedExport.headers.get('Retry-After')).toBe('60');

    // PATCH /api/me/preferences: 15 allowed, 16th returns 429 + Retry-After
    for (let i = 0; i < 15; i += 1) {
      const r = await app.request(
        'http://127.0.0.1:8787/api/me/preferences',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ weekly_goal: 3 }),
        },
        MULTI_ORIGIN_ENV,
      );
      expect(r.status).toBe(200);
    }
    const blockedPref = await app.request(
      'http://127.0.0.1:8787/api/me/preferences',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekly_goal: 4 }),
      },
      MULTI_ORIGIN_ENV,
    );
    expect(blockedPref.status).toBe(429);
    expect(blockedPref.headers.get('Retry-After')).toBe('60');
  });

  it('bounds GET /api/debates limit to <= 50 and caps GET /api/me/export at EXPORT_MAX_DEBATES with truncated flag', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const app = createApp({ getRepo: () => repo });
    const topics = await repo.listActiveTopics();
    const topicId = topics[0]!.id;

    // Seed 31 debates directly in repo (bypassing create rate limit)
    for (let i = 0; i < EXPORT_MAX_DEBATES + 1; i += 1) {
      await repo.createDebate({
        userId: LOCAL_DEV_USER_ID,
        topicId,
        assignedRound1Position: i % 2 === 0 ? 'POSITION_A' : 'POSITION_B',
      });
    }

    const listRes = await app.request(
      'http://127.0.0.1:8787/api/debates?limit=999&offset=-5',
      { method: 'GET' },
      MULTI_ORIGIN_ENV,
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      debates: unknown[];
      pagination: { limit: number; offset: number; count: number };
    };
    expect(listBody.pagination.limit).toBe(50);
    expect(listBody.pagination.offset).toBe(0);
    expect(listBody.debates.length).toBe(EXPORT_MAX_DEBATES + 1);

    const exportRes = await app.request(
      'http://127.0.0.1:8787/api/me/export',
      { method: 'GET' },
      MULTI_ORIGIN_ENV,
    );
    expect(exportRes.status).toBe(200);
    const exportBody = (await exportRes.json()) as {
      export_limit: number;
      truncated: boolean;
      debates: unknown[];
    };
    expect(exportBody.export_limit).toBe(EXPORT_MAX_DEBATES);
    expect(exportBody.truncated).toBe(true);
    expect(exportBody.debates.length).toBe(EXPORT_MAX_DEBATES);
  });

  it('remaps turn_id and re-grounds quote_excerpt on cross-debate evaluation_cache hits when cache stripped quote_excerpt to null', () => {
    const versions = getDefaultEvaluationVersions();
    const debateBId = '22222222-2222-4222-8222-222222222222';
    const turnB1Id = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
    const turnB2Id = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
    const turnB3Id = 'bbbbbbbb-3333-4333-8333-bbbbbbbbbbbb';

    const prePassB = runPrePass({
      turns: [
        {
          id: turnB1Id,
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content:
            'Iterative prompting and human curation establish genuine authorship. Courts already evaluate creative selection in photography.',
        },
        {
          id: turnB2Id,
          round: 'ROUND_1',
          turn_index: 2,
          speaker: 'ai',
          position: 'POSITION_B',
          content: 'Does probabilistic sampling weaken direct authorship?',
        },
        {
          id: turnB3Id,
          round: 'ROUND_2',
          turn_index: 3,
          speaker: 'user',
          position: 'POSITION_B',
          content:
            'Keeping autonomous synthetic works in the public domain protects human artists from automated monopoly flooding.',
        },
      ],
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
    });

    // Cached bundle stored from an earlier Debate A with Debate A turn UUIDs & quote_excerpt: null
    const cachedReport: ThinkingReportDTO = {
      evaluation_id: '11111111-0000-4000-8000-111111111111',
      debate_id: '11111111-1111-4111-8111-111111111111',
      versions: {
        rubric_version: versions.rubric_version,
        pipeline_version: versions.pipeline_version,
        qualification_rules_version: versions.qualification_rules_version,
        scoring_config_version: versions.scoring_config_version,
      },
      dimensions: {
        clarity: { dimension: 'clarity', band: 3, label: 'Sharp', summary: 'Clear.' },
        evidence: { dimension: 'evidence', band: 3, label: 'Sharp', summary: 'Grounded.' },
        logic: { dimension: 'logic', band: 3, label: 'Sharp', summary: 'Sound.' },
        pushback: { dimension: 'pushback', band: 2, label: 'Solid', summary: 'Adequate.' },
        steelman: { dimension: 'steelman', band: 3, label: 'Sharp', summary: 'Fair.' },
        consistency: { dimension: 'consistency', band: 3, label: 'Sharp', summary: 'Balanced.' },
      },
      annotations: [
        {
          turn_id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
          turn_code: 'T1',
          round: 'ROUND_1',
          qualification: 'good',
          symbol: '✓',
          is_primary: true,
          is_omission: false,
          quote_excerpt: null,
          explanation: 'Well-structured opening analogy.',
          dimension_tags: ['clarity', 'logic'],
        },
        {
          turn_id: null,
          turn_code: null,
          round: 'ROUND_1',
          qualification: 'miss',
          symbol: 'MS',
          is_primary: false,
          is_omission: true,
          quote_excerpt: null,
          explanation: 'Missed opportunity to address enforcement.',
          dimension_tags: ['pushback'],
        },
      ],
      cross_side_summary: {
        headline: 'Balanced shift across positions.',
        strongest_round1_point: 'Photography analogy for creative curation.',
        strongest_round2_point: 'Public domain protection against synthetic flooding.',
        steelman_takeaway: 'Good causal symmetry.',
        next_practice_focus: 'Quantify enforcement trade-offs.',
      },
      xp_awarded: 65,
      newly_unlocked_achievements: [],
      created_at: '2026-01-01T00:00:00.000Z',
    };

    const cachedBundle: EvaluationPipelineBundle = {
      evaluationRow: {
        id: cachedReport.evaluation_id,
        debate_id: cachedReport.debate_id,
        user_id: '',
        is_active: true,
        provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        prompt_version: versions.prompt_version,
        rubric_version: versions.rubric_version,
        pipeline_version: versions.pipeline_version,
        qualification_rules_version: versions.qualification_rules_version,
        scoring_config_version: versions.scoring_config_version,
        clarity_band: 3,
        evidence_band: 3,
        logic_band: 3,
        pushback_band: 2,
        steelman_band: 3,
        consistency_band: 3,
        overall_confidence: 'high',
        checklist_flags_json: {},
        cross_side_analysis_json: {},
        report_json: cachedReport,
        input_hash: 'a'.repeat(64),
      },
      annotationRows: [
        {
          turn_id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
          turn_code: 'T1',
          round: 'ROUND_1',
          qualification: 'good',
          confidence: 'high',
          is_primary: true,
          is_omission: false,
          has_fallacy: false,
          good_faith: true,
          quote_excerpt: null,
          explanation: 'Well-structured opening analogy.',
          dimension_tags: ['clarity', 'logic'],
        },
        {
          turn_id: null,
          turn_code: null,
          round: 'ROUND_1',
          qualification: 'miss',
          confidence: 'high',
          is_primary: false,
          is_omission: true,
          has_fallacy: false,
          good_faith: true,
          quote_excerpt: null,
          explanation: 'Missed opportunity to address enforcement.',
          dimension_tags: ['pushback'],
        },
      ],
      clientReport: cachedReport,
      inputHash: 'a'.repeat(64),
      servedFromCache: true,
      stageUsage: [],
    };

    const restamped = restampCachedEvaluationBundle(cachedBundle, {
      evaluationId: '33333333-3333-4333-8333-333333333333',
      debateId: debateBId,
      userId: LOCAL_DEV_USER_ID,
      inputHash: 'a'.repeat(64),
      turns: prePassB.indexed_turns,
    });

    // Non-omission annotation must remap turn_id to Debate B's T1 and re-ground verbatim quote
    expect(restamped.annotationRows[0]!.turn_id).toBe(turnB1Id);
    expect(restamped.annotationRows[0]!.quote_excerpt).toBe(
      'Iterative prompting and human curation establish genuine authorship.',
    );
    expect(restamped.clientReport.annotations[0]!.turn_id).toBe(turnB1Id);
    expect(restamped.clientReport.annotations[0]!.quote_excerpt).toBe(
      'Iterative prompting and human curation establish genuine authorship.',
    );

    // Omission annotation keeps turn_id=null and quote_excerpt=null
    expect(restamped.annotationRows[1]!.turn_id).toBeNull();
    expect(restamped.annotationRows[1]!.quote_excerpt).toBeNull();
    expect(restamped.clientReport.debate_id).toBe(debateBId);
    expect(restamped.evaluationRow.user_id).toBe(LOCAL_DEV_USER_ID);
  });

  it('calls cleanupExpiredData(30) in handleScheduled and logs all 006 TTL pruning counters', async () => {
    const cleanupSpy = vi.fn().mockResolvedValue({
      deleted_rate_limits: 4,
      deleted_abandoned_debates: 1,
      deleted_evaluation_jobs: 2,
      deleted_ai_usage_logs: 10,
      deleted_evaluation_cache: 3,
    });
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const mockRepo = Object.create(repo) as InMemoryTafakkurRepository;
    mockRepo.cleanupExpiredData = cleanupSpy;

    const infoSpy = vi
      .spyOn(console, 'info')
      .mockImplementation(() => undefined);
    try {
      const result = await handleScheduled(MULTI_ORIGIN_ENV, () => mockRepo);
      expect(cleanupSpy).toHaveBeenCalledWith(30);
      expect(result).toEqual({
        deleted_rate_limits: 4,
        deleted_abandoned_debates: 1,
        deleted_evaluation_jobs: 2,
        deleted_ai_usage_logs: 10,
        deleted_evaluation_cache: 3,
      });
      expect(infoSpy).toHaveBeenCalledWith(
        expect.stringContaining('deleted_ai_usage_logs=10'),
      );
      expect(infoSpy).toHaveBeenCalledWith(
        expect.stringContaining('deleted_evaluation_cache=3'),
      );
    } finally {
      infoSpy.mockRestore();
    }
  });
});
