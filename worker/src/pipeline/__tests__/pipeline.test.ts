import { describe, expect, it } from 'vitest';
import type {
  AICallResult,
  AIProvider,
  AIProviderName,
  TopicPromptContext,
} from '../../ai/types.js';
import type { RawTurnInput } from '../../engine/prePass.js';
import { DebateEngineError, runDebateTurn } from '../debateEngine.js';
import {
  runEvaluationPipeline,
  type EvaluationCacheAdapter,
  type EvaluationPipelineBundle,
} from '../evaluationPipeline.js';

function wrapResult<T>(
  data: T,
  provider: AIProviderName = 'gemini',
): AICallResult<T> {
  return {
    data,
    provider,
    model: 'mock-model',
    promptVersion: 'v1.0.0',
    inputTokens: 100,
    outputTokens: 50,
    latencyMs: 12,
    retries: 0,
    status: 'ok',
  };
}

const sampleTopic: TopicPromptContext = {
  title: 'Should AI-generated art qualify for copyright?',
  neutral_context: 'Copyright law balances human authorship with public domain access.',
  position_a_label: 'AI art with human direction should qualify',
  position_b_label: 'AI art should remain in the public domain',
};

const sampleTurns: readonly RawTurnInput[] = [
  {
    id: 'turn-1',
    round: 'ROUND_1',
    turn_index: 1,
    speaker: 'user',
    position: 'POSITION_A',
    content:
      'Iterative prompting and aesthetic curation mirror photography and justify threshold-based authorship.',
  },
  {
    id: 'turn-2',
    round: 'ROUND_2',
    turn_index: 2,
    speaker: 'user',
    position: 'POSITION_B',
    content:
      'Probabilistic generation delegates thousands of aesthetic choices, so outputs belong in the public domain.',
  },
  {
    id: 'turn-3',
    round: 'STEELMAN',
    turn_index: 3,
    speaker: 'user',
    position: 'POSITION_B',
    content:
      'The strongest opposing case protects shared cultural commons and avoids registry flooding.',
  },
];

function createMockAIProvider(options?: {
  onStep2Start?: () => void;
  onStep2End?: () => void;
  step2DelayMs?: number;
  providerName?: AIProviderName;
}): { provider: AIProvider; callCount: () => number } {
  let calls = 0;
  const prov = options?.providerName ?? 'gemini';

  const runStep2 = async <T>(data: T): Promise<AICallResult<T>> => {
    calls += 1;
    options?.onStep2Start?.();
    if (options?.step2DelayMs) {
      await new Promise((r) => setTimeout(r, options.step2DelayMs));
    }
    options?.onStep2End?.();
    return wrapResult(data, prov);
  };

  const provider: AIProvider = {
    async generateDebateTurn() {
      calls += 1;
      return wrapResult(
        {
          opponent_reply: 'Where exactly do you draw the authorship threshold?',
          readiness_flag: 'developed',
          missed_point: null,
          cited_turn_codes: ['T1'],
          probe_focus: 'threshold boundary',
        },
        prov,
      );
    },
    async extractClaims() {
      calls += 1;
      return wrapResult(
        {
          claims: [
            {
              claim_id: 'c1',
              round: 'ROUND_1',
              position: 'POSITION_A',
              turn_id: 'turn-1',
              turn_code: 'T1',
              claim_text: 'Iterative curation mirrors photography.',
              is_central_thesis: true,
              matches_common_argument: true,
            },
          ],
          cited_turn_codes: ['T1'],
          confidence: 'high',
        },
        prov,
      );
    },
    evaluateLogic() {
      return runStep2({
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
            turn_id: 'turn-1',
            turn_code: 'T1',
            round: 'ROUND_1',
            on_assigned_side: true,
            good_faith: true,
            fallacy_flags: [],
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: true,
            is_original_insight: true,
            verified_structural_pivot: false,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            quote_excerpt: 'Iterative prompting and aesthetic curation mirror photography',
            explanation: 'Grounded analogy with clear threshold framing.',
            dimension_tags: ['logic', 'clarity'],
          },
        ],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      });
    },
    evaluateEvidence() {
      return runStep2({
        evidence_flags: {
          provides_concrete_examples_or_mechanisms: true,
          distinguishes_fact_from_value_claim: true,
          avoids_unsupported_sweeping_generalizations: true,
          contextualizes_tradeoffs_with_real_constraints: false,
        },
        unsupported_claim_citations: [],
        strong_evidence_citations: [{ turn_id: 'turn-1', turn_code: 'T1' }],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      });
    },
    evaluatePushback() {
      return runStep2({
        pushback_flags: {
          directly_addresses_opponent_objection: true,
          acknowledged_valid_counterpoint: true,
          calibrated_claim_scope: true,
          no_goalpost_shifting: true,
        },
        omissions: [],
        cited_turn_codes: ['T1', 'T2'],
        confidence: 'high',
      });
    },
    evaluatePerspective() {
      return runStep2({
        steelman_flags: {
          no_strawman: true,
          addressed_strongest_opposing_mechanism: true,
          preserved_opposing_values: true,
          distinguished_own_view_from_charitable_case: true,
        },
        steelman_citations: [{ turn_id: 'turn-3', turn_code: 'T3' }],
        cited_turn_codes: ['T3'],
        confidence: 'high',
      });
    },
    async compareSides() {
      calls += 1;
      return wrapResult(
        {
          consistency_flags: {
            applied_similar_evidence_standard_both_sides: true,
            avoided_contradicting_own_factual_premises: true,
            engaged_both_sides_in_good_faith: true,
            reconciled_tension_in_reflection_or_steelman: true,
          },
          round1_strength_band: 4,
          round2_strength_band: 3,
          evidential_asymmetry_count: 0,
          double_standard_detected: false,
          double_standard_citations: [],
          cited_turn_codes: ['T1', 'T2', 'T3'],
          confidence: 'high',
        },
        prov,
      );
    },
    async generateReflection() {
      calls += 1;
      return wrapResult(
        {
          headline: 'Sharp synthesis across both authorship and public-domain trade-offs.',
          dimension_summaries: {
            clarity: 'Clear thesis and consistent definitions.',
            evidence: 'Concrete photography analogy grounded the claim.',
            logic: 'Sound premise links without fallacies.',
            pushback: 'Engaged counter-mechanisms directly.',
            steelman: 'Charitably preserved opposing public-domain values.',
            consistency: 'Applied equal standards on both sides.',
          },
          strongest_round1_point: 'Photography curation analogy in T1.',
          strongest_round2_point: 'Probabilistic delegation argument in T2.',
          steelman_takeaway: 'Strong registry-flooding rationale in T3.',
          next_practice_focus: 'Test edge-case enforcement thresholds.',
          cited_turn_codes: ['T1', 'T2', 'T3'],
        },
        prov,
      );
    },
  };

  return { provider, callCount: () => calls };
}

describe('debateEngine', () => {
  it('validates active status, switches position in ROUND_2, and rejects invalid states', async () => {
    const { provider } = createMockAIProvider();

    await expect(
      runDebateTurn({
        debate: {
          id: 'd1',
          user_id: 'u1',
          topic_id: 't1',
          assigned_round1_position: 'POSITION_A',
          status: 'INTRO',
          round1_exit_reason: null,
          round2_exit_reason: null,
          steelman_exit_reason: null,
          completed_at: null,
          abandoned_at: null,
          abandoned_from_status: null,
        },
        topic: sampleTopic,
        history: [],
        incomingUserMessage: 'Hello',
        aiProvider: provider,
      }),
    ).rejects.toThrow(DebateEngineError);

    const r2Res = await runDebateTurn({
      debate: {
        id: 'd1',
        user_id: 'u1',
        topic_id: 't1',
        assigned_round1_position: 'POSITION_A',
        status: 'ROUND_2',
        round1_exit_reason: 'user_normal',
        round2_exit_reason: null,
        steelman_exit_reason: null,
        completed_at: null,
        abandoned_at: null,
        abandoned_from_status: null,
      },
      topic: sampleTopic,
      history: [],
      incomingUserMessage: 'Now arguing Position B.',
      aiProvider: provider,
    });

    expect(r2Res.round).toBe('ROUND_2');
    expect(r2Res.user_position).toBe('POSITION_B');
    expect(r2Res.readiness_flag).toBe('developed');
  });
});

describe('evaluationPipeline', () => {
  it('runs Steps 0-5 happy path, caches by SHA-256 on duplicate run (0 AI calls), and locks Step 4 scores against Step 5', async () => {
    const store = new Map<string, EvaluationPipelineBundle>();
    const cache: EvaluationCacheAdapter = {
      async get(hash) {
        return store.get(hash) ?? null;
      },
      async set(hash, bundle) {
        store.set(hash, bundle);
      },
    };

    const mock = createMockAIProvider();

    const first = await runEvaluationPipeline({
      evaluationId: 'eval-1',
      debateId: 'debate-1',
      userId: 'user-1',
      topicId: 'topic-1',
      topic: sampleTopic,
      assignedRound1Position: 'POSITION_A',
      turns: sampleTurns,
      round1ExitReason: 'user_normal',
      round2ExitReason: 'user_normal',
      steelmanExitReason: 'user_normal',
      aiProvider: mock.provider,
      cache,
      nowIso: '2026-12-26T12:00:00.000Z',
    });

    expect(first.servedFromCache).toBe(false);
    expect(mock.callCount()).toBe(7); // Step 1 + 4x Step 2 + Step 3 + Step 5
    expect(first.evaluationRow.clarity_band).toBe(4);
    expect(first.evaluationRow.logic_band).toBe(3);
    expect(first.annotationRows[0]!.qualification).toBe('brilliant');
    expect(first.clientReport.dimensions.clarity.band).toBe(
      first.evaluationRow.clarity_band,
    );
    expect(first.clientReport.cross_side_summary.headline).toContain(
      'Sharp synthesis',
    );

    // Exact duplicate second run hits cache with 0 additional AI calls
    const second = await runEvaluationPipeline({
      evaluationId: 'eval-1',
      debateId: 'debate-1',
      userId: 'user-1',
      topicId: 'topic-1',
      topic: sampleTopic,
      assignedRound1Position: 'POSITION_A',
      turns: sampleTurns,
      round1ExitReason: 'user_normal',
      round2ExitReason: 'user_normal',
      steelmanExitReason: 'user_normal',
      aiProvider: mock.provider,
      cache,
      nowIso: '2026-12-26T12:00:00.000Z',
    });

    expect(second.servedFromCache).toBe(true);
    expect(mock.callCount()).toBe(7); // unchanged -> 0 new AI calls
    expect(second.clientReport).toEqual(first.clientReport);
    expect(second.evaluationRow).toEqual(first.evaluationRow);
  });

  it('enforces max concurrency = 1 in sequential_throttled mode and <= 2 in parallel mode', async () => {
    // 1. sequential_throttled
    let activeSeq = 0;
    let peakSeq = 0;
    const seqSleeps: number[] = [];
    const seqMock = createMockAIProvider({
      step2DelayMs: 10,
      onStep2Start: () => {
        activeSeq += 1;
        peakSeq = Math.max(peakSeq, activeSeq);
      },
      onStep2End: () => {
        activeSeq -= 1;
      },
    });

    await runEvaluationPipeline({
      evaluationId: 'eval-seq',
      debateId: 'debate-1',
      userId: 'user-1',
      topicId: 'topic-1',
      topic: sampleTopic,
      assignedRound1Position: 'POSITION_A',
      turns: sampleTurns,
      round1ExitReason: 'user_normal',
      round2ExitReason: 'user_normal',
      steelmanExitReason: 'user_normal',
      aiProvider: seqMock.provider,
      pipelineMode: 'sequential_throttled',
      interCallDelayMs: 25,
      sleepFn: async (ms) => {
        seqSleeps.push(ms);
      },
    });

    expect(peakSeq).toBe(1);
    expect(seqSleeps).toEqual([25, 25, 25]);

    // 2. parallel (capped at max 2)
    let activePar = 0;
    let peakPar = 0;
    const parMock = createMockAIProvider({
      step2DelayMs: 15,
      onStep2Start: () => {
        activePar += 1;
        peakPar = Math.max(peakPar, activePar);
      },
      onStep2End: () => {
        activePar -= 1;
      },
    });

    await runEvaluationPipeline({
      evaluationId: 'eval-par',
      debateId: 'debate-1',
      userId: 'user-1',
      topicId: 'topic-1',
      topic: sampleTopic,
      assignedRound1Position: 'POSITION_A',
      turns: sampleTurns,
      round1ExitReason: 'user_normal',
      round2ExitReason: 'user_normal',
      steelmanExitReason: 'user_normal',
      aiProvider: parMock.provider,
      pipelineMode: 'parallel',
    });

    expect(peakPar).toBeLessThanOrEqual(2);
    expect(peakPar).toBe(2);
  });
});
