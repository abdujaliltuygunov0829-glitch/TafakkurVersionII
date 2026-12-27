// =============================================================================
// Project TAFAKKUR — Async Checkpointed Evaluation Jobs & Model Routing Tests
// Covers POST /evaluate, GET /evaluate/status, POST /evaluate/advance,
// atomic lease contention, mid-pipeline 429 retry + cap, resume, cache hit,
// rate-limit single-charge, and updated eval_logic/eval_perspective routing.
// =============================================================================

import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AllProvidersFailedError,
  selectModelForStage,
} from '../../ai/fallbackProvider.js';
import type { AICallResult, AIProvider } from '../../ai/types.js';
import { InMemoryTafakkurRepository, LOCAL_DEV_USER_ID } from '../../db/inMemoryRepo.js';
import type { WorkerBindings } from '../../env.js';
import { createApp } from '../../index.js';

const TEST_ENV: WorkerBindings = {
  SUPABASE_URL: 'https://test-project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-secret',
  ALLOWED_ORIGIN: 'http://localhost:5173',
};

let privateKey: CryptoKey;
let localJwks: JSONWebKeySet;

async function signToken(sub: string): Promise<string> {
  return new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'RS256', kid: 'job-key-1' })
    .setIssuer(`${TEST_ENV.SUPABASE_URL}/auth/v1`)
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey);
}

beforeAll(async () => {
  const kp = await generateKeyPair('RS256');
  privateKey = kp.privateKey;
  const pubJwk = await exportJWK(kp.publicKey);
  localJwks = {
    keys: [{ ...pubJwk, kid: 'job-key-1', alg: 'RS256', use: 'sig' }],
  };
});

function wrapAI<T>(data: T): AICallResult<T> {
  return {
    data,
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    promptVersion: 'v1.0.0',
    inputTokens: 50,
    outputTokens: 30,
    latencyMs: 12,
    retries: 0,
    status: 'ok',
  };
}

function createStageControlledProvider(opts?: {
  failLogicCount?: number;
  onLogicStart?: () => Promise<void>;
}) {
  let remainingLogicFails = opts?.failLogicCount ?? 0;
  let totalStageCalls = 0;
  let logicCalls = 0;

  const provider: AIProvider = {
    async generateDebateTurn(input) {
      return wrapAI({
        opponent_reply: 'Challenge your premise?',
        readiness_flag: 'developed',
        missed_point: null,
        cited_turn_codes: [input.incoming_turn_code],
        probe_focus: 'premise',
      });
    },
    async extractClaims(input) {
      totalStageCalls += 1;
      const first = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        claims: [
          {
            claim_id: 'c1',
            round: first.round,
            position: first.position,
            turn_id: first.id,
            turn_code: first.turn_code,
            claim_text: 'Core claim.',
            is_central_thesis: true,
            matches_common_argument: false,
          },
        ],
        cited_turn_codes: [first.turn_code],
        confidence: 'high',
      });
    },
    async evaluateLogic(input) {
      totalStageCalls += 1;
      logicCalls += 1;
      if (opts?.onLogicStart) {
        await opts.onLogicStart();
      }
      if (remainingLogicFails > 0) {
        remainingLogicFails -= 1;
        throw new AllProvidersFailedError('eval_logic', [
          { provider: 'gemini', errorCode: 'HTTP_429' },
        ]);
      }
      const first = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        clarity_flags: {
          clear_thesis_stated: true,
          terms_defined_consistently: true,
          structured_line_of_reasoning: true,
          minimal_ambiguity_or_ramblings: true,
        },
        logic_flags: {
          valid_premise_to_conclusion_links: true,
          surfaced_hidden_premise: true,
          tested_scope_boundary: false,
          no_major_fallacies: true,
        },
        move_observations: [
          {
            turn_id: first.id,
            turn_code: first.turn_code,
            round: first.round,
            on_assigned_side: true,
            good_faith: true,
            fallacy_flags: [],
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: true,
            is_original_insight: false,
            verified_structural_pivot: false,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            quote_excerpt: 'Core claim.',
            explanation: 'Sound structure.',
            dimension_tags: ['clarity', 'logic'],
          },
        ],
        cited_turn_codes: [first.turn_code],
        confidence: 'high',
      });
    },
    async evaluateEvidence(input) {
      totalStageCalls += 1;
      const first = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        evidence_flags: {
          provides_concrete_examples_or_mechanisms: true,
          distinguishes_fact_from_value_claim: true,
          avoids_unsupported_sweeping_generalizations: true,
          contextualizes_tradeoffs_with_real_constraints: false,
        },
        unsupported_claim_citations: [],
        strong_evidence_citations: [{ turn_id: first.id, turn_code: first.turn_code }],
        cited_turn_codes: [first.turn_code],
        confidence: 'high',
      });
    },
    async evaluatePushback(input) {
      totalStageCalls += 1;
      const first = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        pushback_flags: {
          directly_addresses_opponent_objection: true,
          acknowledged_valid_counterpoint: true,
          calibrated_claim_scope: false,
          no_goalpost_shifting: true,
        },
        omissions: [],
        cited_turn_codes: [first.turn_code],
        confidence: 'high',
      });
    },
    async evaluatePerspective(input) {
      totalStageCalls += 1;
      const last = [...input.indexed_turns].reverse().find((t) => t.speaker === 'user')!;
      return wrapAI({
        steelman_flags: {
          no_strawman: true,
          addressed_strongest_opposing_mechanism: true,
          preserved_opposing_values: true,
          distinguished_own_view_from_charitable_case: false,
        },
        steelman_citations: [{ turn_id: last.id, turn_code: last.turn_code }],
        cited_turn_codes: [last.turn_code],
        confidence: 'high',
      });
    },
    async compareSides(input) {
      totalStageCalls += 1;
      const first = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: true,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: true,
          reconciled_tension_in_reflection_or_steelman: false,
        },
        round1_strength_band: 3,
        round2_strength_band: 3,
        evidential_asymmetry_count: 0,
        double_standard_detected: false,
        double_standard_citations: [],
        cited_turn_codes: [first.turn_code],
        confidence: 'high',
      });
    },
    async generateReflection(input) {
      totalStageCalls += 1;
      const first = input.pre_pass.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        headline: 'Balanced reasoning across assigned sides.',
        dimension_summaries: {
          clarity: 'Clear.',
          evidence: 'Concrete.',
          logic: 'Valid.',
          pushback: 'Direct.',
          steelman: 'Fair.',
          consistency: 'Consistent.',
        },
        strongest_round1_point: 'Round 1 core point.',
        strongest_round2_point: 'Round 2 core point.',
        steelman_takeaway: 'Charitable synthesis.',
        next_practice_focus: 'Calibrate scope.',
        cited_turn_codes: [first.turn_code],
      });
    },
  };

  return {
    provider,
    getTotalStageCalls: () => totalStageCalls,
    getLogicCalls: () => logicCalls,
  };
}

async function seedEvaluatingDebate(repo: InMemoryTafakkurRepository) {
  const topics = await repo.listActiveTopics();
  const topic = topics[0]!;
  const debate = await repo.createDebate({
    userId: LOCAL_DEV_USER_ID,
    topicId: topic.id,
    assignedRound1Position: 'POSITION_A',
  });
  await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, { status: 'ROUND_1' });
  await repo.appendDebateTurn({
    debateId: debate.id,
    userId: LOCAL_DEV_USER_ID,
    round: 'ROUND_1',
    speaker: 'user',
    position: 'POSITION_A',
    content: 'Concrete Round 1 argument with clear causal reasoning.',
    wordCount: 8,
  });
  await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, {
    status: 'ROUND_2',
    round1_exit_reason: 'user_normal',
  });
  await repo.appendDebateTurn({
    debateId: debate.id,
    userId: LOCAL_DEV_USER_ID,
    round: 'ROUND_2',
    speaker: 'user',
    position: 'POSITION_B',
    content: 'Concrete Round 2 counter-argument addressing tradeoffs.',
    wordCount: 7,
  });
  await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, {
    status: 'STEELMAN',
    round2_exit_reason: 'user_normal',
  });
  await repo.appendDebateTurn({
    debateId: debate.id,
    userId: LOCAL_DEV_USER_ID,
    round: 'STEELMAN',
    speaker: 'user',
    position: 'POSITION_B',
    content: 'Charitable steelman preserving opposing values.',
    wordCount: 6,
  });
  await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, {
    status: 'EVALUATING',
    steelman_exit_reason: 'user_normal',
  });
  return debate;
}

describe('Async Checkpointed Evaluation Jobs (v1.1)', () => {
  it('enqueues with 0 AI calls, charges rate limit once, progresses 7 stages to 200, and serves idempotent + cache hits', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    let rateLimitCharges = 0;
    const origRateLimit = repo.checkAndIncrementRateLimit.bind(repo);
    repo.checkAndIncrementRateLimit = async (input) => {
      if (input.endpoint === 'debate_evaluate') rateLimitCharges += 1;
      return origRateLimit(input);
    };

    const ai = createStageControlledProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });
    const token = await signToken(LOCAL_DEV_USER_ID);
    const headers = { Authorization: `Bearer ${token}` };

    const debate = await seedEvaluatingDebate(repo);

    // Status before job exists -> 404
    const status404 = await app.request(
      `/api/debates/${debate.id}/evaluate/status`,
      { headers },
      TEST_ENV,
    );
    expect(status404.status).toBe(404);

    // POST /evaluate -> 202 queued, 0 AI calls, 1 rate-limit charge
    const start1 = await app.request(
      `/api/debates/${debate.id}/evaluate`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    expect(start1.status).toBe(202);
    const start1Body = (await start1.json()) as {
      status: string;
      current_stage: string;
      total_stages: number;
      next_action: string;
    };
    expect(start1Body.status).toBe('queued');
    expect(start1Body.current_stage).toBe('claim_extraction');
    expect(start1Body.total_stages).toBe(7);
    expect(start1Body.next_action).toBe('advance');
    expect(ai.getTotalStageCalls()).toBe(0);
    expect(rateLimitCharges).toBe(1);

    // Calling POST /evaluate again while unfinished does NOT double-charge rate limit
    const startDup = await app.request(
      `/api/debates/${debate.id}/evaluate`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    expect(startDup.status).toBe(202);
    expect(rateLimitCharges).toBe(1);

    // GET /evaluate/status -> 200 queued (read-only)
    const statusQueued = await app.request(
      `/api/debates/${debate.id}/evaluate/status`,
      { headers },
      TEST_ENV,
    );
    expect(statusQueued.status).toBe(200);
    const statusQueuedJson = (await statusQueued.json()) as {
      status: string;
      evaluation: unknown;
    };
    expect(statusQueuedJson.status).toBe('queued');
    expect(statusQueuedJson.evaluation).toBeNull();

    // Advance all 7 stages
    let finalBody: { status: string; idempotent_hit: boolean; evaluation: { evaluation_id: string } } | null = null;
    for (let i = 0; i < 7; i += 1) {
      const adv = await app.request(
        `/api/debates/${debate.id}/evaluate/advance`,
        { method: 'POST', headers },
        TEST_ENV,
      );
      if (i < 6) {
        expect(adv.status).toBe(202);
        const body = (await adv.json()) as { completed_stages: string[]; next_action: string };
        expect(body.completed_stages.length).toBe(i + 1);
        expect(body.next_action).toBe('advance');
      } else {
        expect(adv.status).toBe(200);
        finalBody = (await adv.json()) as {
          status: string;
          idempotent_hit: boolean;
          evaluation: { evaluation_id: string };
        };
      }
    }
    expect(finalBody?.status).toBe('completed');
    expect(finalBody?.idempotent_hit).toBe(false);
    expect(ai.getTotalStageCalls()).toBe(7);
    expect(rateLimitCharges).toBe(1);

    // GET /evaluate/status -> 200 completed with evaluation
    const statusDone = await app.request(
      `/api/debates/${debate.id}/evaluate/status`,
      { headers },
      TEST_ENV,
    );
    expect(statusDone.status).toBe(200);
    const statusDoneJson = (await statusDone.json()) as {
      status: string;
      progress_pct: number;
      evaluation: { evaluation_id: string };
    };
    expect(statusDoneJson.status).toBe('completed');
    expect(statusDoneJson.progress_pct).toBe(100);
    expect(statusDoneJson.evaluation.evaluation_id).toBe(finalBody?.evaluation.evaluation_id);

    // Idempotent replay on POST /evaluate and POST /evaluate/advance -> 200, 0 extra AI calls
    const replayEval = await app.request(
      `/api/debates/${debate.id}/evaluate`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    expect(replayEval.status).toBe(200);
    expect(((await replayEval.json()) as { idempotent_hit: boolean }).idempotent_hit).toBe(true);
    expect(ai.getTotalStageCalls()).toBe(7);

    // Second identical debate hits evaluation_cache directly on POST /evaluate -> 200, 0 AI calls
    const debate2 = await seedEvaluatingDebate(repo);
    const cacheHitRes = await app.request(
      `/api/debates/${debate2.id}/evaluate`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    expect(cacheHitRes.status).toBe(200);
    const cacheHitJson = (await cacheHitRes.json()) as {
      status: string;
      cache_hit: boolean;
      evaluation: { evaluation_id: string };
    };
    expect(cacheHitJson.status).toBe('completed');
    expect(cacheHitJson.cache_hit).toBe(true);
    expect(ai.getTotalStageCalls()).toBe(7);
  });

  it('prevents double AI execution under concurrent /advance lease contention', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    let releaseLogic!: () => void;
    let logicStarted!: () => void;
    const logicGate = new Promise<void>((r) => {
      releaseLogic = r;
    });
    const startedPromise = new Promise<void>((r) => {
      logicStarted = r;
    });

    const ai = createStageControlledProvider({
      onLogicStart: async () => {
        logicStarted();
        await logicGate;
      },
    });
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });
    const token = await signToken(LOCAL_DEV_USER_ID);
    const headers = { Authorization: `Bearer ${token}` };

    const debate = await seedEvaluatingDebate(repo);
    await app.request(`/api/debates/${debate.id}/evaluate`, { method: 'POST', headers }, TEST_ENV);
    // Step 1: claim_extraction
    expect(
      (await app.request(`/api/debates/${debate.id}/evaluate/advance`, { method: 'POST', headers }, TEST_ENV)).status,
    ).toBe(202);

    // Step 2: start eval_logic in flight
    const inFlight = app.request(
      `/api/debates/${debate.id}/evaluate/advance`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    await startedPromise;

    // Concurrent /advance while lease is held -> 202 is_leased=true, next_action=poll_status
    const contended = await app.request(
      `/api/debates/${debate.id}/evaluate/advance`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    expect(contended.status).toBe(202);
    const contendedJson = (await contended.json()) as {
      status: string;
      is_leased: boolean;
      next_action: string;
    };
    expect(contendedJson.status).toBe('running');
    expect(contendedJson.is_leased).toBe(true);
    expect(contendedJson.next_action).toBe('poll_status');

    // GET /evaluate/status while running -> is_leased=true
    const statusRunning = await app.request(
      `/api/debates/${debate.id}/evaluate/status`,
      { headers },
      TEST_ENV,
    );
    expect(statusRunning.status).toBe(200);
    expect(((await statusRunning.json()) as { is_leased: boolean }).is_leased).toBe(true);

    releaseLogic();
    const firstDone = await inFlight;
    expect(firstDone.status).toBe(202);
    expect(ai.getLogicCalls()).toBe(1);
  });

  it('retries mid-pipeline 429 preserving completed_stages, marks failed after 3 attempts, and resumes cleanly via POST /evaluate', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const ai = createStageControlledProvider({ failLogicCount: 3 });
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });
    const token = await signToken(LOCAL_DEV_USER_ID);
    const headers = { Authorization: `Bearer ${token}` };

    const debate = await seedEvaluatingDebate(repo);
    await app.request(`/api/debates/${debate.id}/evaluate`, { method: 'POST', headers }, TEST_ENV);

    // Stage 1 succeeds
    const s1 = await app.request(
      `/api/debates/${debate.id}/evaluate/advance`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    expect(s1.status).toBe(202);

    // Stage 2 (eval_logic) fails attempt 1 & 2 -> 202 + Retry-After, preserving claim_extraction
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const retryRes = await app.request(
        `/api/debates/${debate.id}/evaluate/advance`,
        { method: 'POST', headers },
        TEST_ENV,
      );
      expect(retryRes.status).toBe(202);
      expect(retryRes.headers.get('Retry-After')).toBe('5');
      const retryJson = (await retryRes.json()) as {
        status: string;
        current_stage: string;
        completed_stages: string[];
      };
      expect(retryJson.status).toBe('queued');
      expect(retryJson.current_stage).toBe('eval_logic');
      expect(retryJson.completed_stages).toEqual(['claim_extraction']);
    }

    // Attempt 3 hits cap -> 503 + status=failed
    const failRes = await app.request(
      `/api/debates/${debate.id}/evaluate/advance`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    expect(failRes.status).toBe(503);
    const failJson = (await failRes.json()) as {
      status: string;
      completed_stages: string[];
    };
    expect(failJson.status).toBe('failed');
    expect(failJson.completed_stages).toEqual(['claim_extraction']);

    // GET /status shows failed; /advance returns 409 while failed
    const statusFailed = await app.request(
      `/api/debates/${debate.id}/evaluate/status`,
      { headers },
      TEST_ENV,
    );
    expect(statusFailed.status).toBe(200);
    expect(((await statusFailed.json()) as { status: string }).status).toBe('failed');

    const advWhileFailed = await app.request(
      `/api/debates/${debate.id}/evaluate/advance`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    expect(advWhileFailed.status).toBe(409);

    // Resume via POST /evaluate -> resets failed job to queued preserving claim_extraction
    const resumeRes = await app.request(
      `/api/debates/${debate.id}/evaluate`,
      { method: 'POST', headers },
      TEST_ENV,
    );
    expect(resumeRes.status).toBe(202);
    const resumeJson = (await resumeRes.json()) as {
      status: string;
      current_stage: string;
      completed_stages: string[];
    };
    expect(resumeJson.status).toBe('queued');
    expect(resumeJson.current_stage).toBe('eval_logic');
    expect(resumeJson.completed_stages).toEqual(['claim_extraction']);

    // Remaining 6 stages succeed without re-running claim_extraction
    let lastStatus = 0;
    for (let i = 0; i < 6; i += 1) {
      const r = await app.request(
        `/api/debates/${debate.id}/evaluate/advance`,
        { method: 'POST', headers },
        TEST_ENV,
      );
      lastStatus = r.status;
    }
    expect(lastStatus).toBe(200);
  });

  it('routes debate_turn, eval_logic, and eval_perspective to fast reliable defaults while preserving env overrides', () => {
    expect(selectModelForStage('gemini', 'debate_turn', {})).toBe(
      'gemini-3.5-flash-lite',
    );
    expect(
      selectModelForStage('gemini', 'debate_turn', {
        GEMINI_MODEL_DEBATE: 'custom-debate-model',
      }),
    ).toBe('custom-debate-model');
    expect(selectModelForStage('gemini', 'eval_logic', {})).toBe(
      'gemini-3.5-flash-lite',
    );
    expect(selectModelForStage('gemini', 'eval_perspective', {})).toBe(
      'gemini-3.5-flash-lite',
    );
    expect(selectModelForStage('gemini', 'eval_evidence', {})).toBe(
      'gemini-3.5-flash-lite',
    );
    expect(selectModelForStage('openrouter', 'eval_logic', {})).toBe(
      'openrouter/free',
    );
    expect(
      selectModelForStage('gemini', 'eval_logic', {
        GEMINI_MODEL_FAST: 'custom-fast-model',
      }),
    ).toBe('custom-fast-model');
    expect(
      selectModelForStage('openrouter', 'eval_perspective', {
        OPENROUTER_MODEL_PRIMARY: 'custom/or-model',
      }),
    ).toBe('custom/or-model');
  });

  it('increments current_rhythm_weeks when weekly_sessions_completed hits weekly goal and never double-increments on replay', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    await repo.updateUserPreferences(LOCAL_DEV_USER_ID, { weekly_goal: 1 });
    const ai = createStageControlledProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });
    const token = await signToken(LOCAL_DEV_USER_ID);
    const headers = { Authorization: `Bearer ${token}` };

    const debate = await seedEvaluatingDebate(repo);
    await app.request(`/api/debates/${debate.id}/evaluate`, { method: 'POST', headers }, TEST_ENV);
    for (let i = 0; i < 7; i += 1) {
      await app.request(`/api/debates/${debate.id}/evaluate/advance`, { method: 'POST', headers }, TEST_ENV);
    }

    const tpAfter = await repo.getThinkingProfile(LOCAL_DEV_USER_ID);
    expect(tpAfter?.weekly_sessions_completed).toBe(1);
    expect(tpAfter?.current_rhythm_weeks).toBe(1);

    // Replay must not double-increment current_rhythm_weeks
    await app.request(`/api/debates/${debate.id}/evaluate`, { method: 'POST', headers }, TEST_ENV);
    const tpReplay = await repo.getThinkingProfile(LOCAL_DEV_USER_ID);
    expect(tpReplay?.current_rhythm_weeks).toBe(1);
  });
});
