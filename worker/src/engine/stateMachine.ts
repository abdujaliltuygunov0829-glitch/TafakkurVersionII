// =============================================================================
// Project TAFAKKUR — Deterministic Debate State Machine & Soft Warning Rules
// Pure functions, zero DB/LLM side effects, Cloudflare Workers compatible.
// =============================================================================

import type {
  DebatePosition,
  DebateRound,
  DebateStatus,
  ExitReason,
  ReadinessFlag,
  TurnSpeaker,
} from '../../../shared/types/domain.js';

export interface StateMachineTurn {
  readonly round: DebateRound;
  readonly speaker: TurnSpeaker;
  readonly content: string;
}

export interface DebateStateSnapshot {
  readonly id: string;
  readonly user_id: string;
  readonly topic_id: string;
  readonly assigned_round1_position: DebatePosition;
  readonly status: DebateStatus;
  readonly round1_exit_reason: ExitReason | null;
  readonly round2_exit_reason: ExitReason | null;
  readonly steelman_exit_reason: ExitReason | null;
  readonly completed_at: string | null;
  readonly abandoned_at: string | null;
  readonly abandoned_from_status: DebateStatus | null;
}

export interface TransitionContext {
  readonly turns: readonly StateMachineTurn[];
  readonly exit_reason?: ExitReason | null;
  readonly abandoned_from_status?: DebateStatus | null;
  readonly attempted_assigned_round1_position?: DebatePosition;
  readonly nowIso?: string;
}

export type TransitionCheckResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: string; readonly reason: string };

export class DebateTransitionError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DebateTransitionError';
    this.code = code;
  }
}

const FORWARD_TRANSITIONS: Readonly<Partial<Record<DebateStatus, DebateStatus>>> = {
  INTRO: 'ROUND_1',
  ROUND_1: 'SWITCH',
  SWITCH: 'ROUND_2',
  ROUND_2: 'STEELMAN',
  STEELMAN: 'EVALUATING',
  EVALUATING: 'REFLECTION',
  REFLECTION: 'COMPLETE',
};

function hasSubstantiveUserTurn(
  turns: readonly StateMachineTurn[],
  round: DebateRound,
): boolean {
  return turns.some(
    (t) =>
      t.round === round &&
      t.speaker === 'user' &&
      t.content.trim().length > 0,
  );
}

/**
 * Checks whether transitioning from `from` to `to` is valid given `context`.
 */
export function canTransition(
  from: DebateStatus,
  to: DebateStatus,
  context: TransitionContext & {
    readonly assigned_round1_position?: DebatePosition;
  },
): TransitionCheckResult {
  if (
    context.assigned_round1_position !== undefined &&
    context.attempted_assigned_round1_position !== undefined &&
    context.attempted_assigned_round1_position !==
      context.assigned_round1_position
  ) {
    return {
      ok: false,
      code: 'IMMUTABLE_POSITION',
      reason: 'assigned_round1_position is immutable once assigned.',
    };
  }

  if (from === 'COMPLETE') {
    return {
      ok: false,
      code: 'DEBATE_FROZEN',
      reason: 'Completed debates are frozen and cannot transition.',
    };
  }

  if (from === to) {
    return {
      ok: false,
      code: 'NOOP_TRANSITION',
      reason: `Debate is already in status ${from}.`,
    };
  }

  // Resume from ABANDONED: must return to exact abandoned_from_status
  if (from === 'ABANDONED') {
    if (!context.abandoned_from_status) {
      return {
        ok: false,
        code: 'MISSING_ABANDONED_FROM_STATUS',
        reason: 'Cannot resume an abandoned debate without abandoned_from_status.',
      };
    }
    if (to !== context.abandoned_from_status) {
      return {
        ok: false,
        code: 'INVALID_RESUME_TARGET',
        reason: `Abandoned debate may only resume to ${context.abandoned_from_status}, got ${to}.`,
      };
    }
    return { ok: true };
  }

  // Abandon from any active non-COMPLETE, non-ABANDONED state
  if (to === 'ABANDONED') {
    return { ok: true };
  }

  // Strict linear forward progression
  const expectedNext = FORWARD_TRANSITIONS[from];
  if (expectedNext !== to) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      reason: `Invalid debate state transition from ${from} to ${to}.`,
    };
  }

  // Round completion gates: >= 1 non-empty user turn + required exit_reason
  if (from === 'ROUND_1' || from === 'ROUND_2' || from === 'STEELMAN') {
    if (!context.exit_reason) {
      return {
        ok: false,
        code: 'MISSING_EXIT_REASON',
        reason: `exit_reason is required before leaving ${from}.`,
      };
    }
    if (!hasSubstantiveUserTurn(context.turns, from)) {
      return {
        ok: false,
        code: 'MISSING_USER_TURN',
        reason: `At least one non-empty user turn in ${from} is required before leaving ${from}.`,
      };
    }
  }

  return { ok: true };
}

/**
 * Applies a validated state transition and returns a new immutable DebateStateSnapshot.
 * Throws DebateTransitionError on any rule violation.
 */
export function transitionDebate(
  state: DebateStateSnapshot,
  target: DebateStatus,
  context: TransitionContext,
): DebateStateSnapshot {
  const check = canTransition(state.status, target, {
    ...context,
    assigned_round1_position: state.assigned_round1_position,
    abandoned_from_status: state.abandoned_from_status,
  });

  if (!check.ok) {
    throw new DebateTransitionError(check.code, check.reason);
  }

  const nowIso = context.nowIso ?? new Date().toISOString();

  if (target === 'ABANDONED') {
    return {
      ...state,
      status: 'ABANDONED',
      abandoned_at: nowIso,
      abandoned_from_status: state.status,
    };
  }

  if (state.status === 'ABANDONED') {
    return {
      ...state,
      status: target,
      abandoned_at: null,
      abandoned_from_status: null,
    };
  }

  const next: DebateStateSnapshot = {
    ...state,
    status: target,
    round1_exit_reason:
      state.status === 'ROUND_1'
        ? (context.exit_reason ?? null)
        : state.round1_exit_reason,
    round2_exit_reason:
      state.status === 'ROUND_2'
        ? (context.exit_reason ?? null)
        : state.round2_exit_reason,
    steelman_exit_reason:
      state.status === 'STEELMAN'
        ? (context.exit_reason ?? null)
        : state.steelman_exit_reason,
    completed_at: target === 'COMPLETE' ? nowIso : state.completed_at,
  };

  return next;
}

// -----------------------------------------------------------------------------
// Soft Warning Evaluator (Non-Blocking Quality Guardrail)
// -----------------------------------------------------------------------------

export type SoftWarningReason =
  | 'SHORT_ROUND_CONTENT'
  | 'THIN_READINESS'
  | 'HIGH_R1_R2_OVERLAP';

export interface SoftWarningInput {
  readonly round: DebateRound;
  readonly turns: readonly StateMachineTurn[];
  readonly latestReadinessFlag: ReadinessFlag | null;
  readonly round1Turns?: readonly StateMachineTurn[];
}

export interface SoftWarningResult {
  readonly shouldWarn: boolean;
  readonly reasons: readonly SoftWarningReason[];
  readonly overlapScore: number;
  readonly message: string | null;
}

const MIN_RECOMMENDED_WORDS_PER_ROUND = 25;
const HIGH_OVERLAP_THRESHOLD = 0.65;

const APOSTROPHE_VARIANTS_RE = /['\u2018\u2019\u02BB\u02BC`\u02B9\u02CA\u00B4]/g;

function tokenizeForOverlap(text: string): Set<string> {
  const normalized = text.toLowerCase().replace(APOSTROPHE_VARIANTS_RE, "'");
  const matches = normalized.match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];
  return new Set(matches.filter((tok) => tok.length >= 3));
}

export function computeLexicalOverlap(textA: string, textB: string): number {
  const setA = tokenizeForOverlap(textA);
  const setB = tokenizeForOverlap(textB);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : Number((intersection / union).toFixed(4));
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Evaluates whether the user should receive a gentle pre-exit soft warning.
 * Never blocks `user_early_after_warning` exit.
 */
export function evaluateSoftWarning(input: SoftWarningInput): SoftWarningResult {
  const reasons: SoftWarningReason[] = [];

  const currentRoundUserText = input.turns
    .filter((t) => t.round === input.round && t.speaker === 'user')
    .map((t) => t.content)
    .join(' ');

  const wordCount = countWords(currentRoundUserText);
  if (wordCount < MIN_RECOMMENDED_WORDS_PER_ROUND) {
    reasons.push('SHORT_ROUND_CONTENT');
  }

  if (input.latestReadinessFlag === 'thin') {
    reasons.push('THIN_READINESS');
  }

  let overlapScore = 0;
  if (input.round === 'ROUND_2') {
    const r1Source = input.round1Turns ?? input.turns;
    const r1UserText = r1Source
      .filter((t) => t.round === 'ROUND_1' && t.speaker === 'user')
      .map((t) => t.content)
      .join(' ');
    overlapScore = computeLexicalOverlap(r1UserText, currentRoundUserText);
    if (overlapScore >= HIGH_OVERLAP_THRESHOLD) {
      reasons.push('HIGH_R1_R2_OVERLAP');
    }
  }

  if (reasons.length === 0) {
    return {
      shouldWarn: false,
      reasons: [],
      overlapScore,
      message: null,
    };
  }

  const parts: string[] = [];
  if (reasons.includes('HIGH_R1_R2_OVERLAP')) {
    parts.push(
      'Your Round 2 response closely repeats your Round 1 wording—make sure you are arguing the switched side.',
    );
  }
  if (
    reasons.includes('SHORT_ROUND_CONTENT') ||
    reasons.includes('THIN_READINESS')
  ) {
    parts.push(
      'This round is still brief, which may limit how much evidence the Thinking Report has to evaluate.',
    );
  }

  return {
    shouldWarn: true,
    reasons,
    overlapScore,
    message: `${parts.join(' ')} You can add another turn or continue early.`,
  };
}
