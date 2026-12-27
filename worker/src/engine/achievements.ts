// =============================================================================
// Project TAFAKKUR — Pure Multi-Session Rare Achievement Evaluator
// Server-side only; never exposes hidden thresholds to client DTOs.
// Always returns non-empty `evidence_debate_ids` for each unlocked achievement.
// =============================================================================

import {
  QUALIFICATION_METADATA,
  SKILL_DIMENSIONS,
  type AchievementCode,
  type ArgumentQualification,
  type ConfidenceLevel,
  type DebateRound,
  type ReadinessFlag,
  type SkillBand,
  type SkillDimension,
  type TopicCategory,
} from '../../../shared/types/domain.js';

export interface AchievementAnnotationSummary {
  readonly round: DebateRound;
  readonly qualification: ArgumentQualification;
  readonly confidence: ConfidenceLevel;
  readonly has_fallacy: boolean;
  readonly good_faith: boolean;
}

export interface DebateHistorySummary {
  readonly debate_id: string;
  readonly topic_category: TopicCategory;
  readonly completed_at: string;
  readonly all_rounds_completed: boolean;
  readonly round1_readiness: ReadinessFlag | null;
  readonly round2_readiness: ReadinessFlag | null;
  readonly round1_strength_band: SkillBand;
  readonly round2_strength_band: SkillBand;
  readonly evidential_asymmetry_count: number;
  readonly overall_confidence: ConfidenceLevel;
  readonly bands: Readonly<Record<SkillDimension, SkillBand>>;
  readonly checklist_flags: Readonly<Record<string, boolean>>;
  readonly annotations: readonly AchievementAnnotationSummary[];
}

export interface AchievementEvaluationInput {
  readonly history: readonly DebateHistorySummary[];
  readonly already_unlocked: readonly AchievementCode[];
  readonly current_rhythm_weeks: number;
}

export interface UnlockedAchievementCandidate {
  readonly code: AchievementCode;
  readonly evidence_debate_ids: readonly string[];
}

const CONFIDENCE_RANK: Readonly<Record<ConfidenceLevel, number>> = {
  low: 1,
  medium: 2,
  high: 3,
};

function hasConfidenceAtLeast(
  actual: ConfidenceLevel,
  min: ConfidenceLevel,
): boolean {
  return CONFIDENCE_RANK[actual] >= CONFIDENCE_RANK[min];
}

function hasAllFlags(
  flags: Readonly<Record<string, boolean>>,
  required: readonly string[],
): boolean {
  return required.every((k) => flags[k] === true);
}

/**
 * Evaluates all 9 canonical achievement definitions against multi-session
 * user history and returns newly unlocked achievement codes with supporting
 * `evidence_debate_ids` (always >= 1 debate ID).
 */
export function evaluateAchievements(
  input: AchievementEvaluationInput,
): readonly UnlockedAchievementCandidate[] {
  const already = new Set<AchievementCode>(input.already_unlocked);
  const completed = [...input.history].sort((a, b) =>
    a.completed_at.localeCompare(b.completed_at),
  );
  const unlocked: UnlockedAchievementCandidate[] = [];

  const maybeAdd = (code: AchievementCode, debateIds: readonly string[]) => {
    if (already.has(code) || debateIds.length === 0) return;
    unlocked.push({ code, evidence_debate_ids: debateIds });
  };

  // 1. curious_mind (common)
  const curiousMatches = completed.filter(
    (d) =>
      d.all_rounds_completed &&
      hasConfidenceAtLeast(d.overall_confidence, 'medium'),
  );
  if (curiousMatches.length >= 1) {
    maybeAdd('curious_mind', [curiousMatches[0]!.debate_id]);
  }

  // 2. perspective_shifter (rare — multi-debate: >= 3 matching debates)
  const perspectiveMatches = completed.filter(
    (d) =>
      d.overall_confidence === 'high' &&
      d.round1_readiness === 'developed' &&
      d.round2_readiness === 'developed' &&
      Math.abs(d.round1_strength_band - d.round2_strength_band) <= 1 &&
      d.bands.clarity >= 3 &&
      d.bands.logic >= 3,
  );
  if (perspectiveMatches.length >= 3) {
    maybeAdd(
      'perspective_shifter',
      perspectiveMatches.slice(0, 3).map((d) => d.debate_id),
    );
  }

  // 3. assumption_hunter (rare — multi-debate: >= 2 matching debates)
  const assumptionMatches = completed.filter(
    (d) =>
      d.overall_confidence === 'high' &&
      d.bands.logic >= 3 &&
      d.bands.pushback >= 3 &&
      hasAllFlags(d.checklist_flags, [
        'surfaced_hidden_premise',
        'tested_scope_boundary',
      ]),
  );
  if (assumptionMatches.length >= 2) {
    maybeAdd(
      'assumption_hunter',
      assumptionMatches.slice(0, 2).map((d) => d.debate_id),
    );
  }

  // 4. steelmancer (very_rare — multi-debate: >= 3 matching debates, distinct from merely completing STEELMAN)
  const steelmancerMatches = completed.filter(
    (d) =>
      d.overall_confidence === 'high' &&
      d.bands.steelman === 4 &&
      d.bands.clarity >= 3 &&
      hasAllFlags(d.checklist_flags, [
        'no_strawman',
        'addressed_strongest_opposing_mechanism',
        'preserved_opposing_values',
      ]) &&
      !d.annotations.some(
        (a) =>
          a.round === 'STEELMAN' &&
          (a.qualification === 'mistake' || a.qualification === 'blunder'),
      ),
  );
  if (steelmancerMatches.length >= 3) {
    maybeAdd(
      'steelmancer',
      steelmancerMatches.slice(0, 3).map((d) => d.debate_id),
    );
  }

  // 5. equal_standards (very_rare — multi-debate: >= 3 matching debates)
  const equalStandardsMatches = completed.filter(
    (d) =>
      d.overall_confidence === 'high' &&
      d.bands.consistency === 4 &&
      d.bands.evidence >= 3 &&
      d.evidential_asymmetry_count === 0,
  );
  if (equalStandardsMatches.length >= 3) {
    maybeAdd(
      'equal_standards',
      equalStandardsMatches.slice(0, 3).map((d) => d.debate_id),
    );
  }

  // 6. devils_advocate (very_rare — single debate exemplary Round 2)
  const bestRank = QUALIFICATION_METADATA.best.rank;
  const devilsAdvocateMatches = completed.filter((d) => {
    const r2Anns = d.annotations.filter((a) => a.round === 'ROUND_2');
    const bestOrHigherCount = r2Anns.filter(
      (a) => QUALIFICATION_METADATA[a.qualification].rank >= bestRank,
    ).length;
    const zeroFallaciesInR2 = r2Anns.every((a) => !a.has_fallacy);
    return (
      d.overall_confidence === 'high' &&
      d.bands.logic === 4 &&
      d.bands.pushback >= 3 &&
      d.bands.evidence >= 3 &&
      bestOrHigherCount >= 2 &&
      zeroFallaciesInR2
    );
  });
  if (devilsAdvocateMatches.length >= 1) {
    maybeAdd('devils_advocate', [devilsAdvocateMatches[0]!.debate_id]);
  }

  // 7. intellectual_humility (exceptional — multi-debate: >= 3 matching debates)
  const humilityMatches = completed.filter(
    (d) =>
      d.overall_confidence === 'high' &&
      d.bands.pushback === 4 &&
      d.bands.consistency >= 3 &&
      hasAllFlags(d.checklist_flags, [
        'acknowledged_valid_counterpoint',
        'calibrated_claim_scope',
        'no_goalpost_shifting',
      ]),
  );
  if (humilityMatches.length >= 3) {
    maybeAdd(
      'intellectual_humility',
      humilityMatches.slice(0, 3).map((d) => d.debate_id),
    );
  }

  // 8. tactician (exceptional — verified non-fallacious high-confidence tricky move + zero blunders)
  const tacticianMatches = completed.filter(
    (d) =>
      d.overall_confidence === 'high' &&
      !d.annotations.some((a) => a.qualification === 'blunder') &&
      d.annotations.some(
        (a) =>
          a.qualification === 'tricky' &&
          a.confidence === 'high' &&
          a.has_fallacy === false &&
          a.good_faith === true,
      ),
  );
  if (tacticianMatches.length >= 1) {
    maybeAdd('tactician', [tacticianMatches[0]!.debate_id]);
  }

  // 9. tafakkur (legendary — sustained excellence across >= 12 debates, >= 5 categories, >= 4 rhythm weeks)
  if (completed.length >= 12 && input.current_rhythm_weeks >= 4) {
    const distinctCategories = new Set(completed.map((d) => d.topic_category));
    const lastFive = completed.slice(-5);
    const zeroRecentBlunders = lastFive.every(
      (d) => !d.annotations.some((a) => a.qualification === 'blunder'),
    );

    const allAveragesAtLeast35 = SKILL_DIMENSIONS.every((dim) => {
      const avg =
        completed.reduce((sum, d) => sum + d.bands[dim], 0) / completed.length;
      return avg >= 3.5;
    });

    if (
      distinctCategories.size >= 5 &&
      zeroRecentBlunders &&
      allAveragesAtLeast35
    ) {
      maybeAdd(
        'tafakkur',
        completed.slice(-12).map((d) => d.debate_id),
      );
    }
  }

  return unlocked;
}
