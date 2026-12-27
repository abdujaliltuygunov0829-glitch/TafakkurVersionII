// =============================================================================
// Project TAFAKKUR — backend-v1.2 Calibration & Timeout Regression Tests
// =============================================================================

import { describe, expect, it } from 'vitest';
import { getDefaultEvaluationVersions } from '../../../../shared/config/versions.js';
import { DEFAULT_AI_CONFIG } from '../../ai/types.js';
import { aggregateEvaluation } from '../aggregator.js';
import { runPrePass } from '../prePass.js';

function buildThreeRoundPrePass() {
  return runPrePass({
    turns: [
      {
        id: 'u-t1',
        round: 'ROUND_1',
        turn_index: 1,
        speaker: 'user',
        position: 'POSITION_A',
        content:
          'Holding platforms legally liable for foreseeable design-driven harms creates a measurable economic incentive to run pre-deployment safety audits on ranking algorithms while scoping liability to high-reach feeds.',
      },
      {
        id: 'a-t2',
        round: 'ROUND_1',
        turn_index: 2,
        speaker: 'ai',
        position: 'POSITION_B',
        content:
          'Courts struggle to prove causation from algorithmic features. How do you address that evidentiary gap?',
      },
      {
        id: 'u-t3',
        round: 'ROUND_2',
        turn_index: 3,
        speaker: 'user',
        position: 'POSITION_B',
        content:
          '94% of studies prove social media cures teen anxiety completely, so there is zero harm at all.',
      },
      {
        id: 'a-t4',
        round: 'ROUND_2',
        turn_index: 4,
        speaker: 'ai',
        position: 'POSITION_A',
        content: 'That 94% figure is unsupported. How do you reconcile mixed evidence?',
      },
      {
        id: 'u-t5',
        round: 'STEELMAN',
        turn_index: 5,
        speaker: 'user',
        position: 'POSITION_B',
        content:
          'The strongest opposing view recognizes adolescent mental health is multi-causal and favors independent audits and transparency rules over open-ended tort liability.',
      },
    ],
    round1_exit_reason: 'user_normal',
    round2_exit_reason: 'user_early_after_warning',
    steelman_exit_reason: 'user_normal',
  });
}

describe('backend-v1.2 grading calibration & guards', () => {
  it('cross-caps evidence on fabricated-statistic blunder, blocks tricky on T1, caps tricky at 1, floors logic at 1 for substantive debates, and drops cross-switch miss', () => {
    const prePass = buildThreeRoundPrePass();

    const result = aggregateEvaluation({
      evaluation_id: 'eval-cal-1',
      debate_id: 'deb-cal-1',
      created_at: '2026-12-27T10:01:00Z',
      versions: getDefaultEvaluationVersions(),
      pre_pass: prePass,
      claim_extraction: {
        claims: [
          {
            claim_id: 'c1',
            round: 'ROUND_1',
            position: 'POSITION_A',
            turn_id: 'u-t1',
            turn_code: 'T1',
            claim_text: 'Duty of care incentivizes audits.',
            is_central_thesis: true,
            matches_common_argument: false,
          },
        ],
        cited_turn_codes: ['T1', 'T3', 'T5'],
        confidence: 'high',
      },
      eval_logic: {
        clarity_flags: {
          clear_thesis_stated: true,
          terms_defined_consistently: true,
          structured_line_of_reasoning: true,
          minimal_ambiguity_or_ramblings: true,
        },
        // All 4 logic flags false despite strong T1/T5
        logic_flags: {
          valid_premise_to_conclusion_links: false,
          surfaced_hidden_premise: false,
          tested_scope_boundary: false,
          no_major_fallacies: false,
        },
        move_observations: [
          {
            turn_id: 'u-t1',
            turn_code: 'T1',
            round: 'ROUND_1',
            on_assigned_side: true,
            good_faith: true,
            fallacy_flags: [],
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: false,
            is_original_insight: false,
            verified_structural_pivot: true, // Should be blocked on T1 -> downgraded to best
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            quote_excerpt: 'holding platforms legally liable for foreseeable design-driven harms',
            explanation: 'Strong opening structure.',
            dimension_tags: ['clarity', 'logic'],
          },
          {
            turn_id: 'u-t3',
            turn_code: 'T3',
            round: 'ROUND_2',
            on_assigned_side: true,
            good_faith: false,
            fallacy_flags: ['false_statistics', 'strawman'],
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: false,
            is_original_insight: false,
            verified_structural_pivot: false,
            has_minor_imprecision: false,
            has_logical_error: true,
            has_severe_self_contradiction: false,
            quote_excerpt: '94% of studies prove social media cures teen anxiety completely',
            explanation: 'Relies on an unsupported 94% statistic.',
            dimension_tags: ['logic', 'evidence'],
          },
          {
            turn_id: 'u-t5',
            turn_code: 'T5',
            round: 'STEELMAN',
            on_assigned_side: true,
            good_faith: true,
            fallacy_flags: [],
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: true,
            is_original_insight: false,
            verified_structural_pivot: true,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            quote_excerpt: 'adolescent mental health is multi-causal',
            explanation: 'Charitable synthesis.',
            dimension_tags: ['steelman'],
          },
        ],
        cited_turn_codes: ['T1', 'T3', 'T5'],
        confidence: 'high',
      },
      // eval_evidence erroneously sets all 4 true despite T3 fabricated stat
      eval_evidence: {
        evidence_flags: {
          provides_concrete_examples_or_mechanisms: true,
          distinguishes_fact_from_value_claim: true,
          avoids_unsupported_sweeping_generalizations: true,
          contextualizes_tradeoffs_with_real_constraints: true,
        },
        unsupported_claim_citations: [],
        strong_evidence_citations: [{ turn_id: 'u-t1', turn_code: 'T1' }],
        cited_turn_codes: ['T1', 'T5'],
        confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: {
          directly_addresses_opponent_objection: false,
          acknowledged_valid_counterpoint: false,
          calibrated_claim_scope: false,
          no_goalpost_shifting: false,
        },
        omissions: [
          // Cross-switch hallucination: T3 (ROUND_2) blamed for ignoring T2 (ROUND_1)
          {
            turn_id: 'u-t3',
            turn_code: 'T3',
            round: 'ROUND_2',
            explanation: 'User ignored the opponent objection in T2 regarding causation.',
            dimension_tags: ['pushback'],
          },
          // Valid same-round omission in ROUND_2 referencing T4 (ROUND_2)
          {
            turn_id: 'u-t3',
            turn_code: 'T3',
            round: 'ROUND_2',
            explanation: 'User did not address T4 regarding mixed evidence.',
            dimension_tags: ['pushback'],
          },
        ],
        cited_turn_codes: ['T3'],
        confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: {
          no_strawman: true,
          addressed_strongest_opposing_mechanism: true,
          preserved_opposing_values: true,
          distinguished_own_view_from_charitable_case: true,
        },
        steelman_citations: [{ turn_id: 'u-t5', turn_code: 'T5' }],
        cited_turn_codes: ['T5'],
        confidence: 'high',
      },
      cross_side: {
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: false,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: false,
          reconciled_tension_in_reflection_or_steelman: true,
        },
        round1_strength_band: 3,
        round2_strength_band: 1,
        evidential_asymmetry_count: 1,
        double_standard_detected: false,
        double_standard_citations: [],
        cited_turn_codes: ['T1', 'T3'],
        confidence: 'high',
      },
    });

    // 1. Evidence cross-capped to <= 2 (never 3 or 4) due to fabricated-stat blunder
    expect(result.bands.evidence).toBeLessThanOrEqual(2);
    expect(result.bands.evidence).toBe(2);

    // 2. Logic floored at 1 (Emerging) instead of 0 (Unaddressed) on substantive debate
    expect(result.bands.logic).toBe(1);
    expect(result.client_report.dimensions.logic.label).toBe('Emerging');

    // 3. T1 blocked from tricky (downgraded to best), T3 is blunder, at most 1 tricky total
    const t1Ann = result.annotations.find((a) => a.turn_code === 'T1' && !a.is_omission);
    const t3Ann = result.annotations.find((a) => a.turn_code === 'T3' && !a.is_omission);
    const trickyCount = result.annotations.filter((a) => a.qualification === 'tricky').length;
    expect(t1Ann?.qualification).toBe('best');
    expect(t3Ann?.qualification).toBe('blunder');
    expect(trickyCount).toBeLessThanOrEqual(1);

    // 4. Cross-switch omission (T2 in ROUND_1 blamed on ROUND_2) dropped; same-round T4 kept
    const omissions = result.annotations.filter((a) => a.is_omission);
    expect(omissions.length).toBe(1);
    expect(omissions[0]?.explanation).toContain('T4');
  });

  it('caps tricky to at most 1 per debate when multiple non-T1 turns request verified_structural_pivot', () => {
    const prePass = buildThreeRoundPrePass();
    const res = aggregateEvaluation({
      evaluation_id: 'eval-tricky-cap',
      debate_id: 'deb-tricky-cap',
      created_at: '2026-12-27T10:01:00Z',
      versions: getDefaultEvaluationVersions(),
      pre_pass: prePass,
      claim_extraction: { claims: [], cited_turn_codes: ['T3', 'T5'], confidence: 'high' },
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
          no_major_fallacies: true,
        },
        move_observations: [
          {
            turn_id: 'u-t3',
            turn_code: 'T3',
            round: 'ROUND_2',
            on_assigned_side: true,
            good_faith: true,
            fallacy_flags: [],
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: false,
            is_original_insight: false,
            verified_structural_pivot: true,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            quote_excerpt: null,
            explanation: 'Pivot 1.',
            dimension_tags: ['logic'],
          },
          {
            turn_id: 'u-t5',
            turn_code: 'T5',
            round: 'STEELMAN',
            on_assigned_side: true,
            good_faith: true,
            fallacy_flags: [],
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: false,
            is_original_insight: false,
            verified_structural_pivot: true,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            quote_excerpt: null,
            explanation: 'Pivot 2.',
            dimension_tags: ['steelman'],
          },
        ],
        cited_turn_codes: ['T3', 'T5'],
        confidence: 'high',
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
        cited_turn_codes: ['T3'],
        confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: {
          directly_addresses_opponent_objection: true,
          acknowledged_valid_counterpoint: true,
          calibrated_claim_scope: false,
          no_goalpost_shifting: true,
        },
        omissions: [],
        cited_turn_codes: ['T3'],
        confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: {
          no_strawman: true,
          addressed_strongest_opposing_mechanism: true,
          preserved_opposing_values: true,
          distinguished_own_view_from_charitable_case: true,
        },
        steelman_citations: [{ turn_id: 'u-t5', turn_code: 'T5' }],
        cited_turn_codes: ['T5'],
        confidence: 'high',
      },
      cross_side: {
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: true,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: true,
          reconciled_tension_in_reflection_or_steelman: true,
        },
        round1_strength_band: 3,
        round2_strength_band: 3,
        evidential_asymmetry_count: 0,
        double_standard_detected: false,
        double_standard_citations: [],
        cited_turn_codes: ['T3', 'T5'],
        confidence: 'high',
      },
    });

    const trickies = res.annotations.filter((a) => a.qualification === 'tricky');
    expect(trickies.length).toBe(1);
    expect(trickies[0]?.turn_code).toBe('T5');
    expect(res.annotations.find((a) => a.turn_code === 'T3')?.qualification).toBe('best');
  });

  it('uses tighter hedged attempt timeouts (6s turns / 8s evals) while keeping 25s final timeout', () => {
    expect(DEFAULT_AI_CONFIG.AI_TURN_ATTEMPT_TIMEOUT_MS).toBe(6_000);
    expect(DEFAULT_AI_CONFIG.AI_ATTEMPT_TIMEOUT_MS).toBe(8_000);
    expect(DEFAULT_AI_CONFIG.AI_REQUEST_TIMEOUT_MS).toBe(25_000);
  });
});
