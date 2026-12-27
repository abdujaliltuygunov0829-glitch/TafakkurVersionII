import { describe, expect, it } from 'vitest';
import {
  claimExtractionOutputSchema,
  crossSideOutputSchema,
  debateTurnOutputSchema,
  evalEvidenceOutputSchema,
  evalLogicOutputSchema,
  evalPerspectiveOutputSchema,
  evalPushbackOutputSchema,
  reflectionWriterOutputSchema,
} from '../../../../shared/schemas/ai.js';

describe('AI stage Zod schemas', () => {
  it('accepts valid structured outputs for debate_turn and claim_extraction', () => {
    expect(
      debateTurnOutputSchema.safeParse({
        opponent_reply: 'How would your threshold handle collaborative tools?',
        readiness_flag: 'partial',
        missed_point: null,
        cited_turn_codes: ['T1'],
        probe_focus: 'threshold definition',
      }).success,
    ).toBe(true);

    expect(
      claimExtractionOutputSchema.safeParse({
        claims: [
          {
            claim_id: 'c1',
            round: 'ROUND_1',
            position: 'POSITION_A',
            turn_id: 'turn-1',
            turn_code: 'T1',
            claim_text: 'Curation constitutes creative authorship.',
            is_central_thesis: true,
            matches_common_argument: true,
          },
        ],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      }).success,
    ).toBe(true);
  });

  it('rejects malformed turn_code citations and empty cited_turn_codes', () => {
    const badTurnCode = claimExtractionOutputSchema.safeParse({
      claims: [
        {
          claim_id: 'c1',
          round: 'ROUND_1',
          position: 'POSITION_A',
          turn_id: 'turn-1',
          turn_code: 'T0', // invalid: must start at T1
          claim_text: 'Claim',
          is_central_thesis: true,
          matches_common_argument: false,
        },
      ],
      cited_turn_codes: ['T0'],
      confidence: 'high',
    });
    expect(badTurnCode.success).toBe(false);

    const emptyCitations = evalEvidenceOutputSchema.safeParse({
      evidence_flags: {
        provides_concrete_examples_or_mechanisms: true,
        distinguishes_fact_from_value_claim: true,
        avoids_unsupported_sweeping_generalizations: true,
        contextualizes_tradeoffs_with_real_constraints: true,
      },
      unsupported_claim_citations: [],
      strong_evidence_citations: [],
      cited_turn_codes: [], // invalid: min 1 required
      confidence: 'high',
    });
    expect(emptyCitations.success).toBe(false);
  });

  it('rejects out-of-range bands, invalid enums, and missing checklist fields', () => {
    const badBand = crossSideOutputSchema.safeParse({
      consistency_flags: {
        applied_similar_evidence_standard_both_sides: true,
        avoided_contradicting_own_factual_premises: true,
        engaged_both_sides_in_good_faith: true,
        reconciled_tension_in_reflection_or_steelman: true,
      },
      round1_strength_band: 5, // invalid: max is 4
      round2_strength_band: 3,
      evidential_asymmetry_count: 0,
      double_standard_detected: false,
      double_standard_citations: [],
      cited_turn_codes: ['T1'],
      confidence: 'high',
    });
    expect(badBand.success).toBe(false);

    const missingFlag = evalLogicOutputSchema.safeParse({
      clarity_flags: {
        clear_thesis_stated: true,
        // missing remaining 3 flags
      },
      logic_flags: {
        valid_premise_to_conclusion_links: true,
        surfaced_hidden_premise: false,
        tested_scope_boundary: false,
        no_major_fallacies: true,
      },
      move_observations: [],
      cited_turn_codes: ['T1'],
      confidence: 'high',
    });
    expect(missingFlag.success).toBe(false);

    const badPushback = evalPushbackOutputSchema.safeParse({
      pushback_flags: {
        directly_addresses_opponent_objection: true,
        acknowledged_valid_counterpoint: true,
        calibrated_claim_scope: true,
        no_goalpost_shifting: true,
      },
      omissions: [
        {
          round: 'INVALID_ROUND',
          turn_id: null,
          turn_code: null,
          explanation: 'Missed something',
          dimension_tags: ['pushback'],
        },
      ],
      cited_turn_codes: ['T1'],
      confidence: 'medium',
    });
    expect(badPushback.success).toBe(false);

    const badPerspective = evalPerspectiveOutputSchema.safeParse({
      steelman_flags: {
        no_strawman: true,
        addressed_strongest_opposing_mechanism: true,
        preserved_opposing_values: true,
        distinguished_own_view_from_charitable_case: true,
      },
      steelman_citations: [{ turn_id: 'turn-3', turn_code: 'turn3' }],
      cited_turn_codes: ['T3'],
      confidence: 'high',
    });
    expect(badPerspective.success).toBe(false);

    const badReflection = reflectionWriterOutputSchema.safeParse({
      headline: '', // min 1 required
      dimension_summaries: {
        clarity: 'ok',
        evidence: 'ok',
        logic: 'ok',
        pushback: 'ok',
        steelman: 'ok',
        consistency: 'ok',
      },
      strongest_round1_point: 'ok',
      strongest_round2_point: 'ok',
      steelman_takeaway: 'ok',
      next_practice_focus: 'ok',
      cited_turn_codes: ['T1'],
    });
    expect(badReflection.success).toBe(false);
  });
});
