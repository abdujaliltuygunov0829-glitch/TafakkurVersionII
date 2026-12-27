// =============================================================================
// Project TAFAKKUR — Zod Schemas for All 8 AI Pipeline Stages
// Every downstream stage referencing user statements requires turn_id/turn_code
// citations so qualitative claims stay auditable against immutable turns.
// =============================================================================

import { z } from 'zod';
import {
  CONFIDENCE_LEVELS,
  DEBATE_POSITIONS,
  DEBATE_ROUNDS,
  READINESS_FLAGS,
  SKILL_DIMENSIONS,
} from '../types/domain.js';

export const turnCodeSchema = z
  .string()
  .regex(/^T[1-9]\d*$/, 'turn_code must match T1, T2, ...');

export const turnCitationSchema = z.object({
  turn_id: z.string().min(1),
  turn_code: turnCodeSchema,
});
export type TurnCitation = z.infer<typeof turnCitationSchema>;

const confidenceSchema = z.enum(CONFIDENCE_LEVELS);
const debateRoundSchema = z.enum(DEBATE_ROUNDS);
const debatePositionSchema = z.enum(DEBATE_POSITIONS);
const readinessFlagSchema = z.enum(READINESS_FLAGS);
const skillDimensionSchema = z.enum(SKILL_DIMENSIONS);

// -----------------------------------------------------------------------------
// Stage 1: debate_turn (AI opponent response + readiness signal)
// -----------------------------------------------------------------------------

export const debateTurnOutputSchema = z.object({
  opponent_reply: z.string().min(1).max(4000),
  readiness_flag: readinessFlagSchema,
  missed_point: z.string().min(1).max(400).nullable(),
  cited_turn_codes: z.array(turnCodeSchema),
  probe_focus: z.string().min(1).max(300).nullable(),
});
export type DebateTurnOutput = z.infer<typeof debateTurnOutputSchema>;

// -----------------------------------------------------------------------------
// Stage 2: claim_extraction (Step 1 — extract atomic claims with citations)
// -----------------------------------------------------------------------------

export const extractedClaimSchema = z.object({
  claim_id: z.string().min(1),
  round: debateRoundSchema,
  position: debatePositionSchema,
  turn_id: z.string().min(1),
  turn_code: turnCodeSchema,
  claim_text: z.string().min(1).max(1000),
  is_central_thesis: z.boolean(),
  matches_common_argument: z.boolean(),
});

export const claimExtractionOutputSchema = z.object({
  claims: z.array(extractedClaimSchema),
  cited_turn_codes: z.array(turnCodeSchema).min(1),
  confidence: confidenceSchema,
});
export type ClaimExtractionOutput = z.infer<typeof claimExtractionOutputSchema>;

// -----------------------------------------------------------------------------
// Stage 3: eval_logic (Clarity + Logic checklist flags + move signals)
// -----------------------------------------------------------------------------

export const logicMoveObservationSchema = z.object({
  turn_id: z.string().min(1),
  turn_code: turnCodeSchema,
  round: debateRoundSchema,
  on_assigned_side: z.boolean(),
  good_faith: z.boolean(),
  fallacy_flags: z.array(z.string().min(1)),
  has_double_standard: z.boolean(),
  is_textbook_argument: z.boolean(),
  is_strong_synthesis: z.boolean(),
  is_original_insight: z.boolean(),
  verified_structural_pivot: z.boolean(),
  has_minor_imprecision: z.boolean(),
  has_logical_error: z.boolean(),
  has_severe_self_contradiction: z.boolean(),
  quote_excerpt: z.string().max(400).nullable(),
  explanation: z.string().min(1).max(800),
  dimension_tags: z.array(skillDimensionSchema).min(1),
});
export type LogicMoveObservation = z.infer<typeof logicMoveObservationSchema>;

export const evalLogicOutputSchema = z.object({
  clarity_flags: z.object({
    clear_thesis_stated: z.boolean(),
    terms_defined_consistently: z.boolean(),
    structured_line_of_reasoning: z.boolean(),
    minimal_ambiguity_or_ramblings: z.boolean(),
  }),
  logic_flags: z.object({
    valid_premise_to_conclusion_links: z.boolean(),
    surfaced_hidden_premise: z.boolean(),
    tested_scope_boundary: z.boolean(),
    no_major_fallacies: z.boolean(),
  }),
  move_observations: z.array(logicMoveObservationSchema),
  cited_turn_codes: z.array(turnCodeSchema).min(1),
  confidence: confidenceSchema,
});
export type EvalLogicOutput = z.infer<typeof evalLogicOutputSchema>;

// -----------------------------------------------------------------------------
// Stage 4: eval_evidence (Evidence checklist flags + citations)
// -----------------------------------------------------------------------------

export const evalEvidenceOutputSchema = z.object({
  evidence_flags: z.object({
    provides_concrete_examples_or_mechanisms: z.boolean(),
    distinguishes_fact_from_value_claim: z.boolean(),
    avoids_unsupported_sweeping_generalizations: z.boolean(),
    contextualizes_tradeoffs_with_real_constraints: z.boolean(),
  }),
  unsupported_claim_citations: z.array(turnCitationSchema),
  strong_evidence_citations: z.array(turnCitationSchema),
  cited_turn_codes: z.array(turnCodeSchema).min(1),
  confidence: confidenceSchema,
});
export type EvalEvidenceOutput = z.infer<typeof evalEvidenceOutputSchema>;

// -----------------------------------------------------------------------------
// Stage 5: eval_pushback (Pushback checklist flags + omissions)
// -----------------------------------------------------------------------------

export const omissionObservationSchema = z.object({
  round: debateRoundSchema,
  turn_id: z.string().min(1).nullable(),
  turn_code: turnCodeSchema.nullable(),
  explanation: z.string().min(1).max(800),
  dimension_tags: z.array(skillDimensionSchema).min(1),
});
export type OmissionObservation = z.infer<typeof omissionObservationSchema>;

export const evalPushbackOutputSchema = z.object({
  pushback_flags: z.object({
    directly_addresses_opponent_objection: z.boolean(),
    acknowledged_valid_counterpoint: z.boolean(),
    calibrated_claim_scope: z.boolean(),
    no_goalpost_shifting: z.boolean(),
  }),
  omissions: z.array(omissionObservationSchema),
  cited_turn_codes: z.array(turnCodeSchema).min(1),
  confidence: confidenceSchema,
});
export type EvalPushbackOutput = z.infer<typeof evalPushbackOutputSchema>;

// -----------------------------------------------------------------------------
// Stage 6: eval_perspective (Steelman checklist flags + citations)
// -----------------------------------------------------------------------------

export const evalPerspectiveOutputSchema = z.object({
  steelman_flags: z.object({
    no_strawman: z.boolean(),
    addressed_strongest_opposing_mechanism: z.boolean(),
    preserved_opposing_values: z.boolean(),
    distinguished_own_view_from_charitable_case: z.boolean(),
  }),
  steelman_citations: z.array(turnCitationSchema),
  cited_turn_codes: z.array(turnCodeSchema).min(1),
  confidence: confidenceSchema,
});
export type EvalPerspectiveOutput = z.infer<typeof evalPerspectiveOutputSchema>;

// -----------------------------------------------------------------------------
// Stage 7: cross_side (Cross-side consistency & parity flags)
// -----------------------------------------------------------------------------

export const crossSideOutputSchema = z.object({
  consistency_flags: z.object({
    applied_similar_evidence_standard_both_sides: z.boolean(),
    avoided_contradicting_own_factual_premises: z.boolean(),
    engaged_both_sides_in_good_faith: z.boolean(),
    reconciled_tension_in_reflection_or_steelman: z.boolean(),
  }),
  round1_strength_band: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
  ]),
  round2_strength_band: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
  ]),
  evidential_asymmetry_count: z.number().int().min(0),
  double_standard_detected: z.boolean(),
  double_standard_citations: z.array(turnCitationSchema),
  cited_turn_codes: z.array(turnCodeSchema).min(1),
  confidence: confidenceSchema,
});
export type CrossSideOutput = z.infer<typeof crossSideOutputSchema>;

// -----------------------------------------------------------------------------
// Stage 8: reflection_writer (Qualitative Thinking Report prose — no winner framing)
// -----------------------------------------------------------------------------

export const reflectionWriterOutputSchema = z.object({
  headline: z.string().min(1).max(200),
  dimension_summaries: z.object({
    clarity: z.string().min(1).max(600),
    evidence: z.string().min(1).max(600),
    logic: z.string().min(1).max(600),
    pushback: z.string().min(1).max(600),
    steelman: z.string().min(1).max(600),
    consistency: z.string().min(1).max(600),
  }),
  strongest_round1_point: z.string().min(1).max(600),
  strongest_round2_point: z.string().min(1).max(600),
  steelman_takeaway: z.string().min(1).max(600),
  next_practice_focus: z.string().min(1).max(600),
  cited_turn_codes: z.array(turnCodeSchema).min(1),
});
export type ReflectionWriterOutput = z.infer<typeof reflectionWriterOutputSchema>;

// Stage schema registry for generic lookup
export const AI_STAGE_SCHEMAS = {
  debate_turn: debateTurnOutputSchema,
  claim_extraction: claimExtractionOutputSchema,
  eval_logic: evalLogicOutputSchema,
  eval_evidence: evalEvidenceOutputSchema,
  eval_pushback: evalPushbackOutputSchema,
  eval_perspective: evalPerspectiveOutputSchema,
  cross_side: crossSideOutputSchema,
  reflection_writer: reflectionWriterOutputSchema,
} as const;
