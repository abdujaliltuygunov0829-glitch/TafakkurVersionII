// =============================================================================
// Project TAFAKKUR — Qualification Rules v1.0.0
// Deterministic predicates mapping structured move flags -> chess qualifications.
// Enforces:
//   - tricky (!*): 0 fallacies + good_faith + on_assigned_side + confidence=high + verified_structural_pivot
//   - brilliant (!!): 0 fallacies + zero double standards + confidence=high
//   - confidence !== 'high' caps positive promotions at 'best'
//   - miss (MS) always sets is_omission = true
//   - user_early_after_warning never generates artificial blunders for unsubmitted ground
// =============================================================================

import type {
  ArgumentQualification,
  ConfidenceLevel,
  ExitReason,
} from '../types/domain.js';
import { QUALIFICATION_RULES_VERSION } from './versions.js';

export interface MoveQualificationInput {
  readonly fallacy_flags_count: number;
  readonly good_faith: boolean;
  readonly on_assigned_side: boolean;
  readonly has_double_standard: boolean;
  readonly is_textbook_argument: boolean;
  readonly is_strong_synthesis: boolean;
  readonly is_original_insight: boolean;
  readonly verified_structural_pivot: boolean;
  readonly has_minor_imprecision: boolean;
  readonly has_logical_error: boolean;
  readonly has_severe_self_contradiction: boolean;
  readonly is_omission: boolean;
  readonly confidence: ConfidenceLevel;
  readonly round_exit_reason: ExitReason | null;
  /** True when the observation refers to unsubmitted ground after an early exit. */
  readonly is_unsubmitted_ground?: boolean;
}

export interface MoveQualificationResult {
  readonly qualification: ArgumentQualification;
  readonly is_omission: boolean;
  readonly confidence_capped: boolean;
  readonly rule_version: typeof QUALIFICATION_RULES_VERSION;
}

/**
 * Deterministically assigns a chess-inspired argument qualification from
 * structured flags without LLM score vibes.
 */
export function evaluateMoveQualification(
  input: MoveQualificationInput,
): MoveQualificationResult {
  // 1. Omission path -> always 'miss' with is_omission = true
  if (input.is_omission) {
    return {
      qualification: 'miss',
      is_omission: true,
      confidence_capped: false,
      rule_version: QUALIFICATION_RULES_VERSION,
    };
  }

  // 2. Early-exit fairness: unsubmitted ground after user_early_after_warning
  // must NEVER fabricate a blunder; treat as an omission ('miss').
  if (
    input.round_exit_reason === 'user_early_after_warning' &&
    input.is_unsubmitted_ground === true
  ) {
    return {
      qualification: 'miss',
      is_omission: true,
      confidence_capped: false,
      rule_version: QUALIFICATION_RULES_VERSION,
    };
  }

  // 3. Severe negative moves (blunder / mistake / inaccuracy)
  if (
    !input.good_faith ||
    !input.on_assigned_side ||
    input.has_severe_self_contradiction ||
    input.fallacy_flags_count >= 2
  ) {
    return {
      qualification: 'blunder',
      is_omission: false,
      confidence_capped: false,
      rule_version: QUALIFICATION_RULES_VERSION,
    };
  }

  if (input.fallacy_flags_count === 1 || input.has_logical_error) {
    return {
      qualification: 'mistake',
      is_omission: false,
      confidence_capped: false,
      rule_version: QUALIFICATION_RULES_VERSION,
    };
  }

  if (input.has_minor_imprecision || input.has_double_standard) {
    return {
      qualification: 'inaccuracy',
      is_omission: false,
      confidence_capped: false,
      rule_version: QUALIFICATION_RULES_VERSION,
    };
  }

  // 4. Positive / neutral moves (zero fallacies, good_faith, on_assigned_side)
  // Tricky (!*): extremely rare; can outrank brilliant only with:
  //   fallacy_flags = 0, good_faith = true, on_assigned_side = true,
  //   zero double standards, verified_structural_pivot = true, confidence = 'high'
  const qualifiesForTricky =
    input.fallacy_flags_count === 0 &&
    input.good_faith &&
    input.on_assigned_side &&
    !input.has_double_standard &&
    input.verified_structural_pivot;

  if (qualifiesForTricky) {
    if (input.confidence === 'high') {
      return {
        qualification: 'tricky',
        is_omission: false,
        confidence_capped: false,
        rule_version: QUALIFICATION_RULES_VERSION,
      };
    }
    return {
      qualification: 'best',
      is_omission: false,
      confidence_capped: true,
      rule_version: QUALIFICATION_RULES_VERSION,
    };
  }

  // Brilliant (!!): fallacy_flags = 0, zero double standards, original insight, confidence = 'high'
  const qualifiesForBrilliant =
    input.fallacy_flags_count === 0 &&
    !input.has_double_standard &&
    input.is_original_insight;

  if (qualifiesForBrilliant) {
    if (input.confidence === 'high') {
      return {
        qualification: 'brilliant',
        is_omission: false,
        confidence_capped: false,
        rule_version: QUALIFICATION_RULES_VERSION,
      };
    }
    return {
      qualification: 'best',
      is_omission: false,
      confidence_capped: true,
      rule_version: QUALIFICATION_RULES_VERSION,
    };
  }

  // Best (B)
  if (input.is_strong_synthesis) {
    return {
      qualification: 'best',
      is_omission: false,
      confidence_capped: false,
      rule_version: QUALIFICATION_RULES_VERSION,
    };
  }

  // Textbook (BK)
  if (input.is_textbook_argument) {
    return {
      qualification: 'textbook',
      is_omission: false,
      confidence_capped: false,
      rule_version: QUALIFICATION_RULES_VERSION,
    };
  }

  // Default solid positive move: Good (G)
  return {
    qualification: 'good',
    is_omission: false,
    confidence_capped: false,
    rule_version: QUALIFICATION_RULES_VERSION,
  };
}
