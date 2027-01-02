// =============================================================================
// Project TAFAKKUR — Headless Debate Engine Orchestrator
// Purely decoupled from DB and Hono HTTP routes.
// =============================================================================

import type {
  DebatePosition,
  DebateRound,
  Locale,
  ReadinessFlag,
} from '../../../shared/types/domain.js';
import { AllProvidersFailedError } from '../ai/fallbackProvider.js';
import { isEchoOfUserTurn } from '../ai/jsonGuard.js';
import type {
  AICallContext,
  AICallResult,
  AIProvider,
  TopicPromptContext,
} from '../ai/types.js';
import type { IndexedTurn } from '../engine/prePass.js';
import type { DebateStateSnapshot } from '../engine/stateMachine.js';

export { isEchoOfUserTurn };

export class DebateEngineError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DebateEngineError';
    this.code = code;
  }
}

export interface RunDebateTurnInput {
  readonly debate: DebateStateSnapshot;
  readonly topic: TopicPromptContext;
  readonly history: readonly IndexedTurn[];
  readonly incomingUserMessage: string;
  readonly aiProvider: AIProvider;
  readonly locale?: Locale;
  readonly isClosingTurn?: boolean;
  readonly maxMessageLength?: number;
  readonly callContext?: AICallContext;
}

export interface RunDebateTurnResult {
  readonly round: DebateRound;
  readonly user_position: DebatePosition;
  readonly incoming_turn_code: string;
  readonly reply: string;
  readonly readiness_flag: ReadinessFlag;
  readonly missed_point: string | null;
  readonly probe_focus: string | null;
  readonly cited_turn_codes: readonly string[];
  readonly usage: Omit<AICallResult<unknown>, 'data'>;
}

const ACTIVE_DEBATE_ROUNDS = new Set<string>(['ROUND_1', 'ROUND_2', 'STEELMAN']);
const DEFAULT_MAX_MESSAGE_LENGTH = 3000;
export const MAX_USER_TURNS_PER_ROUND = 4;

const CLOSING_TURN_FALLBACK_BY_LOCALE: Readonly<Record<Locale, string>> = {
  en: "That closes this round — let's carry that tension into the next stage.",
  'uz-Latn':
    'Shu bilan bu bosqich yakunlandi — bu ziddiyatni keyingi bosqichga olib oʻtamiz.',
  'uz-Cyrl':
    'Шу билан бу босқич якунланди — бу зиддиятни кейинги босқичга олиб ўтамиз.',
};

/**
 * Returns true when the incoming user turn + AI reply will exhaust the round's
 * turn ceiling (`MAX_USER_TURNS_PER_ROUND`), meaning the user will NOT have
 * another reply box in this round.
 */
export function isClosingTurnForRound(
  history: readonly IndexedTurn[],
  round: DebateRound,
  maxUserTurnsPerRound: number = MAX_USER_TURNS_PER_ROUND,
): boolean {
  const priorUserTurns = history.filter(
    (t) => t.round === round && t.speaker === 'user',
  ).length;
  return priorUserTurns + 1 >= maxUserTurnsPerRound;
}

/**
 * Deterministic safety guard for closing turns: drops any trailing question
 * sentence(s) ending in `?` while preserving valid declarative closing text,
 * or falls back to a concise locale-aware closing line if only a question was returned.
 */
export function sanitizeClosingTurnReply(
  reply: string,
  locale: Locale = 'en',
): string {
  const trimmed = reply.trim();
  if (!trimmed) {
    return CLOSING_TURN_FALLBACK_BY_LOCALE[locale] ?? CLOSING_TURN_FALLBACK_BY_LOCALE.en;
  }
  if (!trimmed.includes('?')) {
    return trimmed;
  }

  // Split into sentence chunks while preserving terminal punctuation
  const sentences = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Drop trailing interrogative sentences
  while (sentences.length > 0 && sentences[sentences.length - 1]!.includes('?')) {
    sentences.pop();
  }

  const remaining = sentences.join(' ').trim();
  if (remaining.length >= 18 && !remaining.includes('?')) {
    return remaining;
  }

  return CLOSING_TURN_FALLBACK_BY_LOCALE[locale] ?? CLOSING_TURN_FALLBACK_BY_LOCALE.en;
}

export function getOppositePosition(position: DebatePosition): DebatePosition {
  return position === 'POSITION_A' ? 'POSITION_B' : 'POSITION_A';
}

export function resolveUserPositionForRound(
  assignedRound1Position: DebatePosition,
  round: DebateRound,
): DebatePosition {
  if (round === 'ROUND_1') return assignedRound1Position;
  return getOppositePosition(assignedRound1Position);
}

/**
 * Validates debate state and user message, then invokes AIProvider.generateDebateTurn().
 */
export async function runDebateTurn(
  input: RunDebateTurnInput,
): Promise<RunDebateTurnResult> {
  if (!ACTIVE_DEBATE_ROUNDS.has(input.debate.status)) {
    throw new DebateEngineError(
      'INVALID_DEBATE_STATUS',
      `Cannot submit a debate turn while debate status is ${input.debate.status}.`,
    );
  }

  const maxLen = input.maxMessageLength ?? DEFAULT_MAX_MESSAGE_LENGTH;
  const sanitizedMessage = input.incomingUserMessage.trim();
  if (!sanitizedMessage) {
    throw new DebateEngineError(
      'EMPTY_MESSAGE',
      'User debate message cannot be empty.',
    );
  }
  if (sanitizedMessage.length > maxLen) {
    throw new DebateEngineError(
      'MESSAGE_TOO_LONG',
      `User debate message exceeds maximum length of ${maxLen} characters.`,
    );
  }

  const round = input.debate.status as DebateRound;
  const userPosition = resolveUserPositionForRound(
    input.debate.assigned_round1_position,
    round,
  );
  const effectiveLocale: Locale = input.locale ?? 'en';
  const isClosingTurn =
    input.isClosingTurn ?? isClosingTurnForRound(input.history, round);

  const maxIndex = input.history.reduce(
    (max, t) => Math.max(max, t.turn_index),
    0,
  );
  const incomingTurnCode = `T${maxIndex + 1}`;

  let callResult;
  let echoRetried = false;

  try {
    callResult = await input.aiProvider.generateDebateTurn({
      round,
      assigned_round1_position: input.debate.assigned_round1_position,
      user_current_position: userPosition,
      topic: input.topic,
      history: input.history,
      incoming_user_message: sanitizedMessage,
      incoming_turn_code: incomingTurnCode,
      locale: effectiveLocale,
      is_closing_turn: isClosingTurn,
      context: {
        userId: input.debate.user_id,
        debateId: input.debate.id,
        lastUserText: sanitizedMessage,
        is_closing_turn: isClosingTurn,
        ...input.callContext,
      },
    });
  } catch (err) {
    if (
      err instanceof AllProvidersFailedError &&
      err.attempts.some((a) => a.errorCode === 'ECHO_USER_TURN')
    ) {
      throw new DebateEngineError(
        'AI_INVALID_RESPONSE',
        'Coach echoed your argument instead of countering it. Your turn was saved safely—please retry.',
      );
    }
    throw err;
  }

  // Second line of defense for custom/mocked AIProvider implementations
  if (isEchoOfUserTurn(callResult.data.opponent_reply, sanitizedMessage)) {
    echoRetried = true;
    const retryResult = await input.aiProvider.generateDebateTurn({
      round,
      assigned_round1_position: input.debate.assigned_round1_position,
      user_current_position: userPosition,
      topic: input.topic,
      history: input.history,
      incoming_user_message: sanitizedMessage,
      incoming_turn_code: incomingTurnCode,
      locale: effectiveLocale,
      is_echo_retry: true,
      is_closing_turn: isClosingTurn,
      context: {
        userId: input.debate.user_id,
        debateId: input.debate.id,
        lastUserText: sanitizedMessage,
        is_closing_turn: isClosingTurn,
        ...input.callContext,
      },
    });
    if (isEchoOfUserTurn(retryResult.data.opponent_reply, sanitizedMessage)) {
      throw new DebateEngineError(
        'AI_INVALID_RESPONSE',
        'Coach echoed your argument instead of countering it. Your turn was saved safely—please retry.',
      );
    }
    callResult = {
      ...retryResult,
      echoRetried: true,
    };
  }

  const { data, ...usage } = callResult;
  const finalReply = isClosingTurn
    ? sanitizeClosingTurnReply(data.opponent_reply, effectiveLocale)
    : data.opponent_reply;

  return {
    round,
    user_position: userPosition,
    incoming_turn_code: incomingTurnCode,
    reply: finalReply,
    readiness_flag: data.readiness_flag,
    missed_point: data.missed_point,
    probe_focus: isClosingTurn ? null : data.probe_focus,
    cited_turn_codes: data.cited_turn_codes,
    usage: {
      ...usage,
      echoRetried: Boolean(usage.echoRetried || echoRetried),
    },
  };
}
