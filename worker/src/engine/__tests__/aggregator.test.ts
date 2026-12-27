import { describe, expect, it } from 'vitest';
import { getDefaultEvaluationVersions } from '../../../../shared/config/versions.js';
import type { ConfidenceLevel } from '../../../../shared/types/domain.js';
import { aggregateEvaluation, type AggregatorInput } from '../aggregator.js';
import { runPrePass } from '../prePass.js';

function makeAggregatorInput(options?: {
  confidence?: ConfidenceLevel;
  fallacyFlags?: string[];
  onAssignedSide?: boolean;
  goodFaith?: boolean;
  verifiedStructuralPivot?: boolean;
  turn2VerifiedStructuralPivot?: boolean;
  isOriginalInsight?: boolean;
  round2ExitReason?: 'user_normal' | 'user_early_after_warning';
  round2Content?: string;
  doubleStandardDetected?: boolean;
  doubleStandardCitations?: Array<{ turn_id: string; turn_code: string }>;
}): AggregatorInput {
  const confidence = options?.confidence ?? 'high';
  const round2Content =
    options?.round2Content ??
    'Public domain keeps synthetic abundance accessible while human editing remains separately protectable.';

  const prePass = runPrePass({
    round1_exit_reason: 'user_normal',
    round2_exit_reason: options?.round2ExitReason ?? 'user_normal',
    steelman_exit_reason: 'user_normal',
    turns: [
      {
        id: 'turn-1',
        round: 'ROUND_1',
        turn_index: 1,
        speaker: 'user',
        position: 'POSITION_A',
        content:
          'Iterative prompting and aesthetic curation mirror photography and justify threshold-based authorship rights.',
      },
      {
        id: 'turn-2',
        round: 'ROUND_2',
        turn_index: 2,
        speaker: 'user',
        position: 'POSITION_B',
        content: round2Content,
      },
      {
        id: 'turn-3',
        round: 'STEELMAN',
        turn_index: 3,
        speaker: 'user',
        position: 'POSITION_B',
        content:
          'Even if one favors incentives for artists, excluding raw generations prevents registry flooding and preserves shared creative commons.',
      },
    ],
  });

  return {
    evaluation_id: 'eval-1',
    debate_id: 'debate-1',
    created_at: '2026-12-26T12:00:00.000Z',
    versions: getDefaultEvaluationVersions(),
    pre_pass: prePass,
    claim_extraction: {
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
      confidence,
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
        surfaced_hidden_premise: true,
        tested_scope_boundary: true,
        no_major_fallacies: (options?.fallacyFlags ?? []).length === 0,
      },
      move_observations: [
        {
          turn_id: 'turn-1',
          turn_code: 'T1',
          round: 'ROUND_1',
          on_assigned_side: options?.onAssignedSide ?? true,
          good_faith: options?.goodFaith ?? true,
          fallacy_flags: options?.fallacyFlags ?? [],
          has_double_standard: false,
          is_textbook_argument: false,
          is_strong_synthesis: true,
          is_original_insight: options?.isOriginalInsight ?? false,
          verified_structural_pivot: options?.verifiedStructuralPivot ?? false,
          has_minor_imprecision: false,
          has_logical_error: false,
          has_severe_self_contradiction: false,
          quote_excerpt: 'Iterative prompting and aesthetic curation mirror photography',
          explanation: 'Reframed authorship around human selection thresholds.',
          dimension_tags: ['logic', 'clarity'],
        },
        {
          turn_id: 'turn-2',
          turn_code: 'T2',
          round: 'ROUND_2',
          on_assigned_side: true,
          good_faith: true,
          fallacy_flags: [],
          has_double_standard: false,
          is_textbook_argument: true,
          is_strong_synthesis: false,
          is_original_insight: false,
          verified_structural_pivot: options?.turn2VerifiedStructuralPivot ?? false,
          has_minor_imprecision: false,
          has_logical_error: false,
          has_severe_self_contradiction: false,
          quote_excerpt: null,
          explanation: 'Standard public domain rationale.',
          dimension_tags: ['clarity'],
        },
      ],
      cited_turn_codes: ['T1', 'T2'],
      confidence,
    },
    eval_evidence: {
      evidence_flags: {
        provides_concrete_examples_or_mechanisms: true,
        distinguishes_fact_from_value_claim: true,
        avoids_unsupported_sweeping_generalizations: true,
        contextualizes_tradeoffs_with_real_constraints: false,
      },
      unsupported_claim_citations: [],
      strong_evidence_citations: [{ turn_id: 'turn-1', turn_code: 'T1' }],
      cited_turn_codes: ['T1'],
      confidence,
    },
    eval_pushback: {
      pushback_flags: {
        directly_addresses_opponent_objection: true,
        acknowledged_valid_counterpoint: true,
        calibrated_claim_scope: true,
        no_goalpost_shifting: true,
      },
      omissions: [
        {
          round: 'ROUND_2',
          turn_id: null,
          turn_code: null,
          explanation: 'Did not address enforcement costs for hybrid human-AI works.',
          dimension_tags: ['pushback'],
        },
      ],
      cited_turn_codes: ['T1', 'T2'],
      confidence,
    },
    eval_perspective: {
      steelman_flags: {
        no_strawman: true,
        addressed_strongest_opposing_mechanism: true,
        preserved_opposing_values: true,
        distinguished_own_view_from_charitable_case: true,
      },
      steelman_citations: [{ turn_id: 'turn-3', turn_code: 'T3' }],
      cited_turn_codes: ['T3'],
      confidence,
    },
    cross_side: {
      consistency_flags: {
        applied_similar_evidence_standard_both_sides: true,
        avoided_contradicting_own_factual_premises: true,
        engaged_both_sides_in_good_faith: true,
        reconciled_tension_in_reflection_or_steelman: false,
      },
      round1_strength_band: 4,
      round2_strength_band: 3,
      evidential_asymmetry_count: 0,
      double_standard_detected: options?.doubleStandardDetected ?? false,
      double_standard_citations: options?.doubleStandardCitations ?? [],
      cited_turn_codes: ['T1', 'T2', 'T3'],
      confidence,
    },
  };
}

describe('aggregateEvaluation', () => {
  it('is strictly deterministic for identical inputs', () => {
    const input = makeAggregatorInput({
      confidence: 'high',
      turn2VerifiedStructuralPivot: true,
    });
    const first = aggregateEvaluation(input);
    const second = aggregateEvaluation(input);

    expect(first).toEqual(second);
    expect(first.bands.clarity).toBe(4);
    expect(first.bands.evidence).toBe(3);
    expect(first.bands.steelman).toBe(4);
    expect(first.annotations[1]!.qualification).toBe('tricky');
    expect(first.xp_awarded).toBeGreaterThan(0);
  });

  it('caps brilliant and tricky promotions at best when confidence !== high', () => {
    const trickyLowConf = aggregateEvaluation(
      makeAggregatorInput({
        confidence: 'medium',
        verifiedStructuralPivot: true,
      }),
    );
    expect(trickyLowConf.annotations[0]!.qualification).toBe('best');

    const brilliantLowConf = aggregateEvaluation(
      makeAggregatorInput({
        confidence: 'low',
        isOriginalInsight: true,
      }),
    );
    expect(brilliantLowConf.annotations[0]!.qualification).toBe('best');
  });

  it('blocks tricky when any fallacy flag is present or wrong-side is flagged', () => {
    const withFallacy = aggregateEvaluation(
      makeAggregatorInput({
        confidence: 'high',
        verifiedStructuralPivot: true,
        fallacyFlags: ['strawman'],
      }),
    );
    expect(withFallacy.annotations[0]!.qualification).toBe('mistake');

    const wrongSide = aggregateEvaluation(
      makeAggregatorInput({
        confidence: 'high',
        verifiedStructuralPivot: true,
        onAssignedSide: false,
      }),
    );
    expect(wrongSide.annotations[0]!.qualification).toBe('blunder');
  });

  it('always sets is_omission = true for miss annotations', () => {
    const result = aggregateEvaluation(makeAggregatorInput());
    const missAnnotations = result.annotations.filter(
      (a) => a.qualification === 'miss',
    );
    expect(missAnnotations.length).toBe(1);
    expect(missAnnotations[0]!.is_omission).toBe(true);
  });

  it('does not fabricate blunders for unsubmitted ground after user_early_after_warning', () => {
    const result = aggregateEvaluation(
      makeAggregatorInput({
        round2ExitReason: 'user_early_after_warning',
        round2Content: 'Short early exit note.',
      }),
    );
    const r2Anns = result.annotations.filter((a) => a.round === 'ROUND_2');
    expect(r2Anns.some((a) => a.qualification === 'blunder')).toBe(false);
    expect(r2Anns.every((a) => a.qualification === 'miss')).toBe(true);
  });

  it('narrows cross-side double standards strictly to cited turns without blocking unrelated Round 1 tricky/brilliant moves', () => {
    const scoped = aggregateEvaluation(
      makeAggregatorInput({
        confidence: 'high',
        isOriginalInsight: true,
        doubleStandardDetected: true,
        doubleStandardCitations: [{ turn_id: 'turn-2', turn_code: 'T2' }],
      }),
    );

    // T1 is NOT cited -> preserves brilliant (!!)
    expect(scoped.annotations[0]!.turn_code).toBe('T1');
    expect(scoped.annotations[0]!.qualification).toBe('brilliant');
    // T2 IS cited -> downgraded to inaccuracy (?!)
    expect(scoped.annotations[1]!.turn_code).toBe('T2');
    expect(scoped.annotations[1]!.qualification).toBe('inaccuracy');

    // Fallback: when double_standard_detected = true and NO turns are cited, propagate debate-wide
    const unscoped = aggregateEvaluation(
      makeAggregatorInput({
        confidence: 'high',
        isOriginalInsight: true,
        doubleStandardDetected: true,
        doubleStandardCitations: [],
      }),
    );
    expect(unscoped.annotations[0]!.qualification).toBe('inaccuracy');
  });

  it('omits internal confidence and raw flags from client-safe ThinkingReportDTO', () => {
    const result = aggregateEvaluation(makeAggregatorInput());
    const dto = result.client_report as unknown as Record<string, unknown>;
    expect(dto['overall_confidence']).toBeUndefined();
    expect(dto['checklist_flags']).toBeUndefined();

    const firstClientAnn = result.client_report
      .annotations[0] as unknown as Record<string, unknown>;
    expect(firstClientAnn['confidence']).toBeUndefined();
    expect(firstClientAnn['has_fallacy']).toBeUndefined();
    expect(firstClientAnn['good_faith']).toBeUndefined();
  });

  it('caps vacuous consistency (Co4 -> 1) and scales down XP on thin early-exit debates while keeping developed debates eligible for Co4', () => {
    // 1. Developed debate with all 4 consistency flags true + substantive R1/R2 stays eligible for Co4
    const developed = makeAggregatorInput();
    const developedAll4 = aggregateEvaluation({
      ...developed,
      pre_pass: runPrePass({
        round1_exit_reason: 'user_normal',
        round2_exit_reason: 'user_normal',
        steelman_exit_reason: 'user_normal',
        turns: [
          {
            id: 'turn-1',
            round: 'ROUND_1',
            turn_index: 1,
            speaker: 'user',
            position: 'POSITION_A',
            content:
              'Iterative prompting, aesthetic curation, and controlled post-editing mirror photography and justify threshold-based authorship rights for commercial studios and independent creators.',
          },
          {
            id: 'turn-2',
            round: 'ROUND_2',
            turn_index: 2,
            speaker: 'user',
            position: 'POSITION_B',
            content:
              'Keeping raw probabilistic generations in the public domain prevents registry flooding and protects shared creative commons while human post-editing remains separately protectable.',
          },
          {
            id: 'turn-3',
            round: 'STEELMAN',
            turn_index: 3,
            speaker: 'user',
            position: 'POSITION_B',
            content:
              'Even if one favors creator incentives, excluding raw generations preserves the public domain.',
          },
        ],
      }),
      cross_side: {
        ...developed.cross_side,
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: true,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: true,
          reconciled_tension_in_reflection_or_steelman: true,
        },
      },
    });
    expect(developedAll4.bands.consistency).toBe(4);
    expect(developedAll4.xp_awarded).toBeGreaterThanOrEqual(110);

    // 2. Thin early-exit debate (L0/E1, < 15 words) caps vacuous Co4 down to 1 and reduces base XP
    const thinBase = makeAggregatorInput();
    const thinResult = aggregateEvaluation({
      ...thinBase,
      pre_pass: runPrePass({
        round1_exit_reason: 'user_early_after_warning',
        round2_exit_reason: 'user_early_after_warning',
        steelman_exit_reason: 'user_early_after_warning',
        turns: [
          {
            id: 'turn-1',
            round: 'ROUND_1',
            turn_index: 1,
            speaker: 'user',
            position: 'POSITION_A',
            content: 'Phones distract kids so ban them.',
          },
          {
            id: 'turn-2',
            round: 'ROUND_2',
            turn_index: 2,
            speaker: 'user',
            position: 'POSITION_B',
            content: 'Kids need phones for emergencies.',
          },
          {
            id: 'turn-3',
            round: 'STEELMAN',
            turn_index: 3,
            speaker: 'user',
            position: 'POSITION_B',
            content: 'Some parents want to text kids.',
          },
        ],
      }),
      eval_logic: {
        ...thinBase.eval_logic,
        logic_flags: {
          valid_premise_to_conclusion_links: false,
          surfaced_hidden_premise: false,
          tested_scope_boundary: false,
          no_major_fallacies: false,
        },
        move_observations: [],
      },
      eval_evidence: {
        ...thinBase.eval_evidence,
        evidence_flags: {
          provides_concrete_examples_or_mechanisms: false,
          distinguishes_fact_from_value_claim: false,
          avoids_unsupported_sweeping_generalizations: true,
          contextualizes_tradeoffs_with_real_constraints: false,
        },
      },
      cross_side: {
        ...thinBase.cross_side,
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: true,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: true,
          reconciled_tension_in_reflection_or_steelman: true,
        },
      },
    });
    expect(thinResult.bands.consistency).toBe(1);
    expect(thinResult.xp_awarded).toBeLessThan(60);
    expect(thinResult.xp_awarded).toBeGreaterThan(0);
  });
});
