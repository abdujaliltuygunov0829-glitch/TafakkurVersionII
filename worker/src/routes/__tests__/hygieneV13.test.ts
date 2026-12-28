// =============================================================================
// worker/src/routes/__tests__/hygieneV13.test.ts
// Regression tests for backend-v1.3 hygiene fixes:
//   1. GET /api/debates returns additive `topic_title` with zero redacted leaks
//   2. POST /api/debates/:id/complete is strictly idempotent on COMPLETE
//   3. Off-topic STEELMAN guard prevents positive move credit when band === 0
//   4. Intra-Gemini failed fallback attempts emit metadata-only ai_usage_logs
// =============================================================================

import { describe, expect, it, vi } from 'vitest';
import { getDefaultEvaluationVersions } from '../../../../shared/config/versions.js';
import { FallbackAIProvider } from '../../ai/fallbackProvider.js';
import type { AIUsageLogRecord } from '../../ai/types.js';
import {
  InMemoryTafakkurRepository,
  LOCAL_DEV_USER_ID,
} from '../../db/inMemoryRepo.js';
import { aggregateEvaluation } from '../../engine/aggregator.js';
import { runPrePass } from '../../engine/prePass.js';
import type { WorkerBindings } from '../../env.js';
import { createApp } from '../../index.js';

const DEV_ENV = {
  ENVIRONMENT: 'local',
  DEV_NO_DB: 'true',
  ALLOWED_ORIGIN: 'http://localhost:5173',
} as WorkerBindings;

describe('backend-v1.3 hygiene fixes', () => {
  it('returns topic_title in GET /api/debates without leaking server-only topic fields', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const app = createApp({ getRepo: () => repo });

    const topics = await repo.listActiveTopics();
    const targetTopic = topics[0]!;

    const createRes = await app.request(
      'http://127.0.0.1:8787/api/debates',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic_id: targetTopic.id }),
      },
      DEV_ENV,
    );
    expect(createRes.status).toBe(201);

    const listRes = await app.request(
      'http://127.0.0.1:8787/api/debates',
      { method: 'GET' },
      DEV_ENV,
    );
    expect(listRes.status).toBe(200);
    const body = (await listRes.json()) as {
      debates: Array<Record<string, unknown>>;
    };
    expect(body.debates.length).toBe(1);
    const item = body.debates[0]!;
    expect(item['topic_title']).toBe(targetTopic.title);
    expect(item['common_args_json']).toBeUndefined();
    expect(item['counterargs_json']).toBeUndefined();
    expect(item['eval_guidance_json']).toBeUndefined();
  });

  it('makes POST /api/debates/:id/complete strictly idempotent on COMPLETE while keeping 409 on invalid states', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const app = createApp({ getRepo: () => repo });
    const topics = await repo.listActiveTopics();

    const createRes = await app.request(
      'http://127.0.0.1:8787/api/debates',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic_id: topics[0]!.id }),
      },
      DEV_ENV,
    );
    const { debate } = (await createRes.json()) as { debate: { id: string } };

    // Invalid state (INTRO) -> 409
    const invalidRes = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/complete`,
      { method: 'POST' },
      DEV_ENV,
    );
    expect(invalidRes.status).toBe(409);

    // Move debate into REFLECTION cleanly in repo
    await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, {
      status: 'REFLECTION',
    });

    // First POST /complete -> 200 COMPLETE
    const comp1 = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/complete`,
      { method: 'POST' },
      DEV_ENV,
    );
    expect(comp1.status).toBe(200);
    const body1 = (await comp1.json()) as {
      status: string;
      completed_at: string;
    };
    expect(body1.status).toBe('COMPLETE');
    expect(body1.completed_at).toBeTruthy();

    // Second POST /complete -> 200 idempotent_hit: true (NOT 409 DEBATE_FROZEN)
    const comp2 = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/complete`,
      { method: 'POST' },
      DEV_ENV,
    );
    expect(comp2.status).toBe(200);
    const body2 = (await comp2.json()) as {
      status: string;
      completed_at: string;
      idempotent_hit?: boolean;
    };
    expect(body2.status).toBe('COMPLETE');
    expect(body2.completed_at).toBe(body1.completed_at);
    expect(body2.idempotent_hit).toBe(true);
  });

  it('prevents positive move credit on off-topic STEELMAN turns while leaving valid on-topic steelmans untouched', () => {
    const prePass = runPrePass({
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
      turns: [
        {
          id: 't1',
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content:
            'Personal data should remain a non-tradable fundamental right because coercive markets exploit economically vulnerable citizens.',
        },
        {
          id: 't2',
          round: 'ROUND_2',
          turn_index: 2,
          speaker: 'user',
          position: 'POSITION_B',
          content:
            'Allowing explicit licensed data sales gives citizens direct economic agency over value platforms already harvest silently.',
        },
        {
          id: 't3',
          round: 'STEELMAN',
          turn_index: 3,
          speaker: 'user',
          position: 'POSITION_B',
          content:
            'Broad tort liability for social media apps chills speech and hurts small platforms because teen mental health is multi-causal.',
        },
      ],
    });

    const baseInput = {
      evaluation_id: 'eval-st-1',
      debate_id: 'deb-st-1',
      created_at: '2026-12-28T10:00:00Z',
      versions: getDefaultEvaluationVersions(),
      pre_pass: prePass,
      claim_extraction: {
        claims: [],
        cited_turn_codes: ['T1', 'T2', 'T3'],
        confidence: 'high' as const,
      },
      eval_logic: {
        clarity_flags: {
          clear_thesis_stated: true,
          terms_defined_consistently: true,
          structured_line_of_reasoning: true,
          minimal_ambiguity_or_ramblings: true,
        },
        logic_flags: {
          valid_premise_to_conclusion_links: true,
          surfaced_hidden_premise: false,
          tested_scope_boundary: false,
          no_major_fallacies: true,
        },
        move_observations: [
          {
            turn_id: 't3',
            turn_code: 'T3',
            round: 'STEELMAN' as const,
            on_assigned_side: true, // model mistakenly left true despite off-topic explanation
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
            quote_excerpt: 'Broad tort liability for social media apps chills speech',
            explanation:
              'Coherent structure, though framed around platform liability rather than the personal data debate.',
            dimension_tags: ['steelman' as const],
          },
        ],
        cited_turn_codes: ['T3'],
        confidence: 'high' as const,
      },
      eval_evidence: {
        evidence_flags: {
          provides_concrete_examples_or_mechanisms: true,
          distinguishes_fact_from_value_claim: true,
          avoids_unsupported_sweeping_generalizations: true,
          contextualizes_tradeoffs_with_real_constraints: false,
        },
        unsupported_claim_citations: [],
        strong_evidence_citations: [],
        cited_turn_codes: ['T1'],
        confidence: 'high' as const,
      },
      eval_pushback: {
        pushback_flags: {
          directly_addresses_opponent_objection: false,
          acknowledged_valid_counterpoint: false,
          calibrated_claim_scope: false,
          no_goalpost_shifting: true,
        },
        omissions: [],
        cited_turn_codes: ['T1'],
        confidence: 'high' as const,
      },
      cross_side: {
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: true,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: true,
          reconciled_tension_in_reflection_or_steelman: false,
        },
        round1_strength_band: 3 as const,
        round2_strength_band: 3 as const,
        evidential_asymmetry_count: 0,
        double_standard_detected: false,
        double_standard_citations: [],
        cited_turn_codes: ['T1', 'T2'],
        confidence: 'high' as const,
      },
    };

    // Case 1: Off-topic STEELMAN (bands.steelman === 0) -> downgraded to blunder (never best/good)
    const offTopicResult = aggregateEvaluation({
      ...baseInput,
      eval_perspective: {
        steelman_flags: {
          no_strawman: false,
          addressed_strongest_opposing_mechanism: false,
          preserved_opposing_values: false,
          distinguished_own_view_from_charitable_case: false,
        },
        steelman_citations: [],
        cited_turn_codes: ['T3'],
        confidence: 'high',
      },
    });
    expect(offTopicResult.bands.steelman).toBe(0);
    expect(offTopicResult.annotations[0]!.qualification).toBe('blunder');

    // Case 2: Valid on-topic STEELMAN (bands.steelman >= 1) -> preserves `best`
    const onTopicResult = aggregateEvaluation({
      ...baseInput,
      eval_perspective: {
        steelman_flags: {
          no_strawman: true,
          addressed_strongest_opposing_mechanism: true,
          preserved_opposing_values: true,
          distinguished_own_view_from_charitable_case: true,
        },
        steelman_citations: [{ turn_id: 't3', turn_code: 'T3' }],
        cited_turn_codes: ['T3'],
        confidence: 'high',
      },
    });
    expect(onTopicResult.bands.steelman).toBe(4);
    expect(onTopicResult.annotations[0]!.qualification).toBe('best');
  });

  it('logs failed intra-Gemini fallback model attempts in ai_usage_logs without leaking transcript text', async () => {
    const usageLogs: AIUsageLogRecord[] = [];
    const secretUserLine = 'UNIQUE_SENSITIVE_TRANSCRIPT_PHRASE_XYZ';

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      // 1st Gemini candidate returns 503
      if (url.includes('gemini-3.5-flash-lite')) {
        return new Response(
          JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        );
      }
      // 2nd Gemini fallback succeeds
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      opponent_reply: 'How does that mechanism scale in practice?',
                      readiness_flag: 'partial',
                      missed_point: null,
                      cited_turn_codes: ['T1'],
                      probe_focus: 'scope',
                    }),
                  },
                ],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30 },
          modelVersion: 'gemini-3.6-flash',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const provider = new FallbackAIProvider({
      env: {
        AI_PROVIDER_ORDER: 'gemini',
        GEMINI_API_KEY: 'AQ.fake-key-for-test',
        GEMINI_MODEL_DEBATE: 'gemini-3.5-flash-lite',
        GEMINI_FALLBACK_MODELS: 'gemini-3.6-flash',
      },
      fetchImpl: fetchMock,
      onUsage: (rec) => {
        usageLogs.push(rec);
      },
      sleepFn: async () => undefined,
    });

    const res = await provider.generateDebateTurn({
      round: 'ROUND_1',
      assigned_round1_position: 'POSITION_A',
      user_current_position: 'POSITION_A',
      topic: {
        title: 'Should AI art be copyrighted?',
        neutral_context: 'Context',
        position_a_label: 'Yes',
        position_b_label: 'No',
        common_args_json: {},
        counterargs_json: {},
      },
      history: [],
      incoming_user_message: secretUserLine,
      incoming_turn_code: 'T1',
      context: { userId: 'u-1', debateId: 'd-1' },
    });

    expect(res.model).toBe('gemini-3.6-flash');
    expect(usageLogs.length).toBe(2);
    // First log is the failed intra-Gemini attempt
    expect(usageLogs[0]!.provider).toBe('gemini');
    expect(usageLogs[0]!.model).toBe('gemini-3.5-flash-lite');
    expect(usageLogs[0]!.status).toBe('error');
    expect(usageLogs[0]!.error_code).toBe('HTTP_503');
    // Second log is the winning fallback attempt
    expect(usageLogs[1]!.provider).toBe('gemini');
    expect(usageLogs[1]!.model).toBe('gemini-3.6-flash');
    expect(usageLogs[1]!.status).toBe('ok');
    // Strictly metadata-only: zero transcript text anywhere
    expect(JSON.stringify(usageLogs)).not.toContain(secretUserLine);
  });
});
