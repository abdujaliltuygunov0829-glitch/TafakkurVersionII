// =============================================================================
// Project TAFAKKUR — Portable Cross-Provider Wire JSON Schemas
// Compatible with Gemini, Groq, OpenRouter, and Ollama structured outputs:
//   - Root type is always "object" (no root anyOf/union)
//   - Every property is listed in "required" (nullable fields use ["string", "null"])
//   - Every object sets additionalProperties: false
//   - Numeric/length/regex/recursive bounds omitted here (Zod enforces locally)
// =============================================================================

import {
  CONFIDENCE_LEVELS,
  DEBATE_POSITIONS,
  DEBATE_ROUNDS,
  READINESS_FLAGS,
  SKILL_DIMENSIONS,
  type PipelineStage,
} from '../../../shared/types/domain.js';

export type WireJsonSchema = Readonly<Record<string, unknown>>;

const turnCitationWireSchema: WireJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['turn_id', 'turn_code'],
  properties: {
    turn_id: { type: 'string' },
    turn_code: { type: 'string' },
  },
};

export const debateTurnWireSchema: WireJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'opponent_reply',
    'readiness_flag',
    'missed_point',
    'cited_turn_codes',
    'probe_focus',
  ],
  properties: {
    opponent_reply: { type: 'string' },
    readiness_flag: { type: 'string', enum: [...READINESS_FLAGS] },
    missed_point: { type: ['string', 'null'] },
    cited_turn_codes: { type: 'array', items: { type: 'string' } },
    probe_focus: { type: ['string', 'null'] },
  },
};

export const claimExtractionWireSchema: WireJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['claims', 'cited_turn_codes', 'confidence'],
  properties: {
    claims: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'claim_id',
          'round',
          'position',
          'turn_id',
          'turn_code',
          'claim_text',
          'is_central_thesis',
          'matches_common_argument',
        ],
        properties: {
          claim_id: { type: 'string' },
          round: { type: 'string', enum: [...DEBATE_ROUNDS] },
          position: { type: 'string', enum: [...DEBATE_POSITIONS] },
          turn_id: { type: 'string' },
          turn_code: { type: 'string' },
          claim_text: { type: 'string' },
          is_central_thesis: { type: 'boolean' },
          matches_common_argument: { type: 'boolean' },
        },
      },
    },
    cited_turn_codes: { type: 'array', items: { type: 'string' } },
    confidence: { type: 'string', enum: [...CONFIDENCE_LEVELS] },
  },
};

export const evalLogicWireSchema: WireJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'clarity_flags',
    'logic_flags',
    'move_observations',
    'cited_turn_codes',
    'confidence',
  ],
  properties: {
    clarity_flags: {
      type: 'object',
      additionalProperties: false,
      required: [
        'clear_thesis_stated',
        'terms_defined_consistently',
        'structured_line_of_reasoning',
        'minimal_ambiguity_or_ramblings',
      ],
      properties: {
        clear_thesis_stated: { type: 'boolean' },
        terms_defined_consistently: { type: 'boolean' },
        structured_line_of_reasoning: { type: 'boolean' },
        minimal_ambiguity_or_ramblings: { type: 'boolean' },
      },
    },
    logic_flags: {
      type: 'object',
      additionalProperties: false,
      required: [
        'valid_premise_to_conclusion_links',
        'surfaced_hidden_premise',
        'tested_scope_boundary',
        'no_major_fallacies',
      ],
      properties: {
        valid_premise_to_conclusion_links: { type: 'boolean' },
        surfaced_hidden_premise: { type: 'boolean' },
        tested_scope_boundary: { type: 'boolean' },
        no_major_fallacies: { type: 'boolean' },
      },
    },
    move_observations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'turn_id',
          'turn_code',
          'round',
          'on_assigned_side',
          'good_faith',
          'fallacy_flags',
          'has_double_standard',
          'is_textbook_argument',
          'is_strong_synthesis',
          'is_original_insight',
          'verified_structural_pivot',
          'has_minor_imprecision',
          'has_logical_error',
          'has_severe_self_contradiction',
          'quote_excerpt',
          'explanation',
          'dimension_tags',
        ],
        properties: {
          turn_id: { type: 'string' },
          turn_code: { type: 'string' },
          round: { type: 'string', enum: [...DEBATE_ROUNDS] },
          on_assigned_side: { type: 'boolean' },
          good_faith: { type: 'boolean' },
          fallacy_flags: { type: 'array', items: { type: 'string' } },
          has_double_standard: { type: 'boolean' },
          is_textbook_argument: { type: 'boolean' },
          is_strong_synthesis: { type: 'boolean' },
          is_original_insight: { type: 'boolean' },
          verified_structural_pivot: { type: 'boolean' },
          has_minor_imprecision: { type: 'boolean' },
          has_logical_error: { type: 'boolean' },
          has_severe_self_contradiction: { type: 'boolean' },
          quote_excerpt: { type: ['string', 'null'] },
          explanation: { type: 'string' },
          dimension_tags: {
            type: 'array',
            items: { type: 'string', enum: [...SKILL_DIMENSIONS] },
          },
        },
      },
    },
    cited_turn_codes: { type: 'array', items: { type: 'string' } },
    confidence: { type: 'string', enum: [...CONFIDENCE_LEVELS] },
  },
};

export const evalEvidenceWireSchema: WireJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'evidence_flags',
    'unsupported_claim_citations',
    'strong_evidence_citations',
    'cited_turn_codes',
    'confidence',
  ],
  properties: {
    evidence_flags: {
      type: 'object',
      additionalProperties: false,
      required: [
        'provides_concrete_examples_or_mechanisms',
        'distinguishes_fact_from_value_claim',
        'avoids_unsupported_sweeping_generalizations',
        'contextualizes_tradeoffs_with_real_constraints',
      ],
      properties: {
        provides_concrete_examples_or_mechanisms: { type: 'boolean' },
        distinguishes_fact_from_value_claim: { type: 'boolean' },
        avoids_unsupported_sweeping_generalizations: { type: 'boolean' },
        contextualizes_tradeoffs_with_real_constraints: { type: 'boolean' },
      },
    },
    unsupported_claim_citations: {
      type: 'array',
      items: turnCitationWireSchema,
    },
    strong_evidence_citations: {
      type: 'array',
      items: turnCitationWireSchema,
    },
    cited_turn_codes: { type: 'array', items: { type: 'string' } },
    confidence: { type: 'string', enum: [...CONFIDENCE_LEVELS] },
  },
};

export const evalPushbackWireSchema: WireJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['pushback_flags', 'omissions', 'cited_turn_codes', 'confidence'],
  properties: {
    pushback_flags: {
      type: 'object',
      additionalProperties: false,
      required: [
        'directly_addresses_opponent_objection',
        'acknowledged_valid_counterpoint',
        'calibrated_claim_scope',
        'no_goalpost_shifting',
      ],
      properties: {
        directly_addresses_opponent_objection: { type: 'boolean' },
        acknowledged_valid_counterpoint: { type: 'boolean' },
        calibrated_claim_scope: { type: 'boolean' },
        no_goalpost_shifting: { type: 'boolean' },
      },
    },
    omissions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'round',
          'turn_id',
          'turn_code',
          'explanation',
          'dimension_tags',
        ],
        properties: {
          round: { type: 'string', enum: [...DEBATE_ROUNDS] },
          turn_id: { type: ['string', 'null'] },
          turn_code: { type: ['string', 'null'] },
          explanation: { type: 'string' },
          dimension_tags: {
            type: 'array',
            items: { type: 'string', enum: [...SKILL_DIMENSIONS] },
          },
        },
      },
    },
    cited_turn_codes: { type: 'array', items: { type: 'string' } },
    confidence: { type: 'string', enum: [...CONFIDENCE_LEVELS] },
  },
};

export const evalPerspectiveWireSchema: WireJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'steelman_flags',
    'steelman_citations',
    'cited_turn_codes',
    'confidence',
  ],
  properties: {
    steelman_flags: {
      type: 'object',
      additionalProperties: false,
      required: [
        'no_strawman',
        'addressed_strongest_opposing_mechanism',
        'preserved_opposing_values',
        'distinguished_own_view_from_charitable_case',
      ],
      properties: {
        no_strawman: { type: 'boolean' },
        addressed_strongest_opposing_mechanism: { type: 'boolean' },
        preserved_opposing_values: { type: 'boolean' },
        distinguished_own_view_from_charitable_case: { type: 'boolean' },
      },
    },
    steelman_citations: {
      type: 'array',
      items: turnCitationWireSchema,
    },
    cited_turn_codes: { type: 'array', items: { type: 'string' } },
    confidence: { type: 'string', enum: [...CONFIDENCE_LEVELS] },
  },
};

export const crossSideWireSchema: WireJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'consistency_flags',
    'round1_strength_band',
    'round2_strength_band',
    'evidential_asymmetry_count',
    'double_standard_detected',
    'double_standard_citations',
    'cited_turn_codes',
    'confidence',
  ],
  properties: {
    consistency_flags: {
      type: 'object',
      additionalProperties: false,
      required: [
        'applied_similar_evidence_standard_both_sides',
        'avoided_contradicting_own_factual_premises',
        'engaged_both_sides_in_good_faith',
        'reconciled_tension_in_reflection_or_steelman',
      ],
      properties: {
        applied_similar_evidence_standard_both_sides: { type: 'boolean' },
        avoided_contradicting_own_factual_premises: { type: 'boolean' },
        engaged_both_sides_in_good_faith: { type: 'boolean' },
        reconciled_tension_in_reflection_or_steelman: { type: 'boolean' },
      },
    },
    round1_strength_band: { type: 'integer', enum: [0, 1, 2, 3, 4] },
    round2_strength_band: { type: 'integer', enum: [0, 1, 2, 3, 4] },
    evidential_asymmetry_count: { type: 'integer' },
    double_standard_detected: { type: 'boolean' },
    double_standard_citations: {
      type: 'array',
      items: turnCitationWireSchema,
    },
    cited_turn_codes: { type: 'array', items: { type: 'string' } },
    confidence: { type: 'string', enum: [...CONFIDENCE_LEVELS] },
  },
};

export const reflectionWriterWireSchema: WireJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'headline',
    'dimension_summaries',
    'strongest_round1_point',
    'strongest_round2_point',
    'steelman_takeaway',
    'next_practice_focus',
    'cited_turn_codes',
  ],
  properties: {
    headline: { type: 'string' },
    dimension_summaries: {
      type: 'object',
      additionalProperties: false,
      required: [...SKILL_DIMENSIONS],
      properties: {
        clarity: { type: 'string' },
        evidence: { type: 'string' },
        logic: { type: 'string' },
        pushback: { type: 'string' },
        steelman: { type: 'string' },
        consistency: { type: 'string' },
      },
    },
    strongest_round1_point: { type: 'string' },
    strongest_round2_point: { type: 'string' },
    steelman_takeaway: { type: 'string' },
    next_practice_focus: { type: 'string' },
    cited_turn_codes: { type: 'array', items: { type: 'string' } },
  },
};

export const WIRE_STAGE_SCHEMAS: Readonly<Record<PipelineStage, WireJsonSchema>> =
  {
    debate_turn: debateTurnWireSchema,
    claim_extraction: claimExtractionWireSchema,
    eval_logic: evalLogicWireSchema,
    eval_evidence: evalEvidenceWireSchema,
    eval_pushback: evalPushbackWireSchema,
    eval_perspective: evalPerspectiveWireSchema,
    cross_side: crossSideWireSchema,
    reflection_writer: reflectionWriterWireSchema,
  };
