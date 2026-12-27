// =============================================================================
// Project TAFAKKUR — Rubric v1.0.0
// Explicit narrow checklist flags for all 6 skill dimensions + deterministic
// band mapping (0..4: Unaddressed, Emerging, Solid, Sharp, Exemplary).
// =============================================================================

import type { SkillBand, SkillDimension } from '../types/domain.js';
import { RUBRIC_VERSION } from './versions.js';

export interface DimensionRubricSpec {
  readonly dimension: SkillDimension;
  readonly flags: readonly string[];
  /**
   * Minimum number of TRUE checklist flags required to reach each band (0..4).
   * Index corresponds to SkillBand 0..4.
   */
  readonly thresholds: readonly [number, number, number, number, number];
}

export const RUBRIC_V1: Readonly<{
  version: typeof RUBRIC_VERSION;
  dimensions: Readonly<Record<SkillDimension, DimensionRubricSpec>>;
}> = {
  version: RUBRIC_VERSION,
  dimensions: {
    clarity: {
      dimension: 'clarity',
      flags: [
        'clear_thesis_stated',
        'terms_defined_consistently',
        'structured_line_of_reasoning',
        'minimal_ambiguity_or_ramblings',
      ],
      thresholds: [0, 1, 2, 3, 4],
    },
    evidence: {
      dimension: 'evidence',
      flags: [
        'provides_concrete_examples_or_mechanisms',
        'distinguishes_fact_from_value_claim',
        'avoids_unsupported_sweeping_generalizations',
        'contextualizes_tradeoffs_with_real_constraints',
      ],
      thresholds: [0, 1, 2, 3, 4],
    },
    logic: {
      dimension: 'logic',
      flags: [
        'valid_premise_to_conclusion_links',
        'surfaced_hidden_premise',
        'tested_scope_boundary',
        'no_major_fallacies',
      ],
      thresholds: [0, 1, 2, 3, 4],
    },
    pushback: {
      dimension: 'pushback',
      flags: [
        'directly_addresses_opponent_objection',
        'acknowledged_valid_counterpoint',
        'calibrated_claim_scope',
        'no_goalpost_shifting',
      ],
      thresholds: [0, 1, 2, 3, 4],
    },
    steelman: {
      dimension: 'steelman',
      flags: [
        'no_strawman',
        'addressed_strongest_opposing_mechanism',
        'preserved_opposing_values',
        'distinguished_own_view_from_charitable_case',
      ],
      thresholds: [0, 1, 2, 3, 4],
    },
    consistency: {
      dimension: 'consistency',
      flags: [
        'applied_similar_evidence_standard_both_sides',
        'avoided_contradicting_own_factual_premises',
        'engaged_both_sides_in_good_faith',
        'reconciled_tension_in_reflection_or_steelman',
      ],
      thresholds: [0, 1, 2, 3, 4],
    },
  },
};

/**
 * Deterministically maps a dimension's boolean checklist flags into a discrete
 * 0..4 skill band using RUBRIC_V1 thresholds.
 * If `isUnaddressed` is true (e.g. no substantive user content for that area),
 * returns band 0 (Unaddressed).
 */
export function mapFlagsToSkillBand(
  dimension: SkillDimension,
  flags: Readonly<Record<string, boolean>>,
  options?: { readonly isUnaddressed?: boolean; readonly maxBandCap?: SkillBand },
): SkillBand {
  if (options?.isUnaddressed) {
    return 0;
  }

  const spec = RUBRIC_V1.dimensions[dimension];
  let trueCount = 0;
  for (const key of spec.flags) {
    if (flags[key] === true) {
      trueCount += 1;
    }
  }

  let band: SkillBand = 0;
  const bands: readonly SkillBand[] = [0, 1, 2, 3, 4];
  for (const candidate of bands) {
    if (trueCount >= spec.thresholds[candidate]) {
      band = candidate;
    }
  }

  if (options?.maxBandCap !== undefined && band > options.maxBandCap) {
    return options.maxBandCap;
  }

  return band;
}
