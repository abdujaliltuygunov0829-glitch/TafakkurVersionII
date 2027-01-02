// =============================================================================
// Project TAFAKKUR — Step 0 Deterministic Pre-Pass
// Computes word counts, turn counts, exit reasons, R1/R2 lexical overlap,
// and immutable T1..Tn turn indexing.
// =============================================================================

import type {
  DebatePosition,
  DebateRound,
  ExitReason,
  TurnSpeaker,
} from '../../../shared/types/domain.js';
import { computeLexicalOverlap } from './stateMachine.js';

export interface RawTurnInput {
  readonly id: string;
  readonly round: DebateRound;
  readonly turn_index: number;
  readonly speaker: TurnSpeaker;
  readonly position: DebatePosition;
  readonly content: string;
}

export interface IndexedTurn extends RawTurnInput {
  readonly turn_code: string;
  readonly word_count: number;
}

export interface RoundMetrics {
  readonly round: DebateRound;
  readonly user_turn_count: number;
  readonly ai_turn_count: number;
  readonly user_word_count: number;
  readonly exit_reason: ExitReason | null;
}

export interface PrePassInput {
  readonly turns: readonly RawTurnInput[];
  readonly round1_exit_reason: ExitReason | null;
  readonly round2_exit_reason: ExitReason | null;
  readonly steelman_exit_reason: ExitReason | null;
}

export interface PrePassResult {
  readonly indexed_turns: readonly IndexedTurn[];
  readonly round_metrics: Readonly<Record<DebateRound, RoundMetrics>>;
  readonly total_user_turns: number;
  readonly total_user_words: number;
  readonly round1_to_round2_overlap: number;
}

const APOSTROPHE_VARIANTS_RE = /['\u2018\u2019\u02BB\u02BC`\u02B9\u02CA\u00B4]/g;

export function countWordsUnicode(text: string): number {
  const normalized = text.trim().replace(APOSTROPHE_VARIANTS_RE, "'");
  if (!normalized) return 0;
  const unicodeTokens = normalized.match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu);
  if (unicodeTokens && unicodeTokens.length > 0) {
    return unicodeTokens.length;
  }
  return normalized.split(/\s+/).length;
}

function countWords(text: string): number {
  return countWordsUnicode(text);
}

export function runPrePass(input: PrePassInput): PrePassResult {
  const sorted = [...input.turns].sort((a, b) => a.turn_index - b.turn_index);

  const indexed_turns: IndexedTurn[] = sorted.map((t, idx) => {
    const canonicalIndex = t.turn_index >= 1 ? t.turn_index : idx + 1;
    return {
      ...t,
      turn_index: canonicalIndex,
      turn_code: `T${canonicalIndex}`,
      word_count: countWords(t.content),
    };
  });

  const buildRoundMetrics = (
    round: DebateRound,
    exitReason: ExitReason | null,
  ): RoundMetrics => {
    const roundTurns = indexed_turns.filter((t) => t.round === round);
    const userTurns = roundTurns.filter((t) => t.speaker === 'user');
    const aiTurns = roundTurns.filter((t) => t.speaker === 'ai');
    const userWords = userTurns.reduce((sum, t) => sum + t.word_count, 0);

    return {
      round,
      user_turn_count: userTurns.length,
      ai_turn_count: aiTurns.length,
      user_word_count: userWords,
      exit_reason: exitReason,
    };
  };

  const round_metrics: Record<DebateRound, RoundMetrics> = {
    ROUND_1: buildRoundMetrics('ROUND_1', input.round1_exit_reason),
    ROUND_2: buildRoundMetrics('ROUND_2', input.round2_exit_reason),
    STEELMAN: buildRoundMetrics('STEELMAN', input.steelman_exit_reason),
  };

  const r1UserText = indexed_turns
    .filter((t) => t.round === 'ROUND_1' && t.speaker === 'user')
    .map((t) => t.content)
    .join(' ');
  const r2UserText = indexed_turns
    .filter((t) => t.round === 'ROUND_2' && t.speaker === 'user')
    .map((t) => t.content)
    .join(' ');

  const total_user_turns =
    round_metrics.ROUND_1.user_turn_count +
    round_metrics.ROUND_2.user_turn_count +
    round_metrics.STEELMAN.user_turn_count;

  const total_user_words =
    round_metrics.ROUND_1.user_word_count +
    round_metrics.ROUND_2.user_word_count +
    round_metrics.STEELMAN.user_word_count;

  return {
    indexed_turns,
    round_metrics,
    total_user_turns,
    total_user_words,
    round1_to_round2_overlap: computeLexicalOverlap(r1UserText, r2UserText),
  };
}
