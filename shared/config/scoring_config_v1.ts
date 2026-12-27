// =============================================================================
// Project TAFAKKUR — Scoring & Training Rhythm Config v1.0.0
// Deterministic XP weights (no punitive negative XP spirals), level curve,
// and Training Rhythm constants (default 3 sessions/week).
// =============================================================================

import type { ArgumentQualification, DebateRound } from '../types/domain.js';
import { SCORING_CONFIG_VERSION } from './versions.js';

export const SCORING_CONFIG_V1 = {
  version: SCORING_CONFIG_VERSION,

  /** Base XP awarded for completing each round (always non-negative). */
  roundCompletionXp: {
    ROUND_1: 25,
    ROUND_2: 30,
    STEELMAN: 35,
  } satisfies Record<DebateRound, number>,

  /** Bonus XP for completing the reflection and finishing the session. */
  sessionCompletionBonusXp: 20,

  /**
   * Per-annotation XP bonus.
   * Negative qualifications award 0 XP (never negative) to prevent punitive XP spirals.
   */
  qualificationXp: {
    tricky: 35,
    brilliant: 30,
    best: 15,
    good: 8,
    textbook: 5,
    inaccuracy: 0,
    miss: 0,
    mistake: 0,
    blunder: 0,
  } satisfies Record<ArgumentQualification, number>,

  /** Cap annotation XP per debate so verbosity cannot farm infinite XP. */
  maxAnnotationXpPerDebate: 90,

  /** Training Rhythm defaults */
  trainingRhythm: {
    defaultWeeklyTarget: 3,
    minWeeklyTarget: 1,
    maxWeeklyTarget: 14,
    maxStreakFreezesHeld: 2,
    rhythmWeeksPerFreezeEarned: 2,
  },

  /** Level curve parameters: cumulative XP required for level L (>= 1). */
  levelCurve: {
    baseXp: 150,
    growthExponent: 1.35,
  },
} as const;

/**
 * Returns total cumulative XP needed to reach `level` (level 1 starts at 0 XP).
 */
export function xpRequiredForLevel(level: number): number {
  if (level <= 1) return 0;
  const { baseXp, growthExponent } = SCORING_CONFIG_V1.levelCurve;
  return Math.round(baseXp * Math.pow(level - 1, growthExponent));
}

/**
 * Computes current level (>= 1) from total cumulative XP.
 */
export function computeLevelFromXp(totalXp: number): number {
  const safeXp = Math.max(0, Math.floor(totalXp));
  let level = 1;
  while (xpRequiredForLevel(level + 1) <= safeXp) {
    level += 1;
  }
  return level;
}
