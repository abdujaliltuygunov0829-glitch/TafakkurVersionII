// =============================================================================
// src/lib/api/turnRecovery.ts
// Read-only reconciliation after a network TypeError during POST /turns.
// Prevents duplicate user turn submissions when the server saved the turn
// before the connection dropped, while preserving the user's draft if unsaved.
// =============================================================================

import type { DebateRound } from '../../../shared/types/domain.js';
import type { ClientDebateView, TafakkurApiClient } from './types.js';

export type TurnReconciliationResult =
  | {
      readonly outcome: 'saved_with_reply';
      readonly debate: ClientDebateView;
    }
  | {
      readonly outcome: 'saved_without_reply';
      readonly debate: ClientDebateView;
    }
  | {
      readonly outcome: 'not_saved';
      readonly debate: ClientDebateView | null;
    };

export interface ReconcileTurnInput {
  readonly debateId: string;
  readonly round: DebateRound;
  readonly submittedContent: string;
  readonly previousTurnCount: number;
}

/**
 * Performs a single read-only `GET /api/debates/:id` check to determine whether
 * a user turn whose `POST /turns` threw a network TypeError was already saved.
 */
export async function reconcileFailedTurnSend(
  client: Pick<TafakkurApiClient, 'getDebate'>,
  input: ReconcileTurnInput,
): Promise<TurnReconciliationResult> {
  const normalizedTarget = input.submittedContent.trim();
  let fetched: ClientDebateView;
  try {
    const res = await client.getDebate(input.debateId);
    fetched = res.debate;
  } catch {
    return { outcome: 'not_saved', debate: null };
  }

  // Inspect turns added after our pre-send snapshot (or latest user turn in round)
  const newTurns = fetched.turns.slice(Math.max(0, input.previousTurnCount));
  const matchedUserTurn = [...newTurns]
    .reverse()
    .find(
      (t) =>
        t.speaker === 'user' &&
        t.round === input.round &&
        t.content.trim() === normalizedTarget,
    );

  if (!matchedUserTurn) {
    return { outcome: 'not_saved', debate: fetched };
  }

  const hasAiReplyAfter = fetched.turns.some(
    (t) =>
      t.speaker === 'ai' &&
      t.round === input.round &&
      t.turn_index > matchedUserTurn.turn_index,
  );

  if (hasAiReplyAfter) {
    return { outcome: 'saved_with_reply', debate: fetched };
  }

  return { outcome: 'saved_without_reply', debate: fetched };
}
