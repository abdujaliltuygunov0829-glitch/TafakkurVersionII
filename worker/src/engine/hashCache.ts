// =============================================================================
// Project TAFAKKUR — Deterministic Transcript Normalization & SHA-256 Cache Key
// Uses Web Crypto (`crypto.subtle`) — compatible with Node 20+ & Cloudflare Workers.
// =============================================================================

import type {
  DebatePosition,
  DebateRound,
  Locale,
  TurnSpeaker,
} from '../../../shared/types/domain.js';

export interface HashableTurn {
  readonly round: DebateRound;
  readonly turn_index: number;
  readonly speaker: TurnSpeaker;
  readonly position: DebatePosition;
  readonly content: string;
}

export interface NormalizedTurn {
  readonly round: DebateRound;
  readonly turn_index: number;
  readonly speaker: TurnSpeaker;
  readonly position: DebatePosition;
  readonly content: string;
}

export interface EvaluationHashInput {
  readonly topic_id: string;
  readonly assigned_round1_position: DebatePosition;
  readonly turns: readonly HashableTurn[];
  readonly locale?: Locale;
  readonly pipeline_version: string;
  readonly rubric_version: string;
  readonly qualification_rules_version: string;
  readonly scoring_config_version: string;
  readonly prompt_version: string;
}

const ROUND_ORDER: Readonly<Record<DebateRound, number>> = {
  ROUND_1: 1,
  ROUND_2: 2,
  STEELMAN: 3,
};

/**
 * Normalizes free text: trims, lowercases, and collapses all whitespace runs
 * (spaces, tabs, newlines) into single ASCII spaces.
 */
export function normalizeText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Normalizes a transcript while strictly preserving round order and turn boundaries.
 */
export function normalizeTranscript(
  turns: readonly HashableTurn[],
): readonly NormalizedTurn[] {
  return [...turns]
    .sort((a, b) => {
      const roundDiff = ROUND_ORDER[a.round] - ROUND_ORDER[b.round];
      if (roundDiff !== 0) return roundDiff;
      return a.turn_index - b.turn_index;
    })
    .map((t) => ({
      round: t.round,
      turn_index: t.turn_index,
      speaker: t.speaker,
      position: t.position,
      content: normalizeText(t.content),
    }));
}

function bytesToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Computes a deterministic 64-character lowercase SHA-256 hex digest over the
 * canonical evaluation inputs using Web Crypto (`crypto.subtle`).
 */
export async function computeEvaluationInputHash(
  input: EvaluationHashInput,
): Promise<string> {
  const canonicalPayload = {
    topic_id: input.topic_id.trim(),
    assigned_round1_position: input.assigned_round1_position,
    locale: input.locale ?? 'en',
    versions: {
      pipeline_version: input.pipeline_version,
      rubric_version: input.rubric_version,
      qualification_rules_version: input.qualification_rules_version,
      scoring_config_version: input.scoring_config_version,
      prompt_version: input.prompt_version,
    },
    turns: normalizeTranscript(input.turns),
  };

  const encoded = new TextEncoder().encode(JSON.stringify(canonicalPayload));
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(digest);
}
