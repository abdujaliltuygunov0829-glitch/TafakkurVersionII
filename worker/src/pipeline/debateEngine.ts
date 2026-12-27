// =============================================================================
// Project TAFAKKUR — Headless Debate Engine Orchestrator
// Purely decoupled from DB and Hono HTTP routes.
// =============================================================================

import type {
  DebatePosition,
  DebateRound,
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
      context: {
        userId: input.debate.user_id,
        debateId: input.debate.id,
        lastUserText: sanitizedMessage,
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
      is_echo_retry: true,
      context: {
        userId: input.debate.user_id,
        debateId: input.debate.id,
        lastUserText: sanitizedMessage,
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

  return {
    round,
    user_position: userPosition,
    incoming_turn_code: incomingTurnCode,
    reply: data.opponent_reply,
    readiness_flag: data.readiness_flag,
    missed_point: data.missed_point,
    probe_focus: data.probe_focus,
    cited_turn_codes: data.cited_turn_codes,
    usage: {
      ...usage,
      echoRetried: Boolean(usage.echoRetried || echoRetried),
    },
  };
}
