// =============================================================================
// worker/src/pipeline/__tests__/closingTurn.test.ts
// Verifies:
//   1. `isClosingTurnForRound` flips true strictly on the final AI turn of a round
//      (6th user turn -> T12) across ROUND_1, ROUND_2, and STEELMAN.
//   2. `buildDebateTurnPrompt` explicitly forbids questions & `?` on closing turns
//      while preserving Socratic probing questions on non-closing turns.
//   3. `sanitizeClosingTurnReply` strips trailing `?` sentences or falls back to
//      a concise locale-aware closing reflection (`en`, `uz-Latn`, `uz-Cyrl`).
//   4. `runDebateTurn` passes `is_closing_turn: true`, sanitizes trailing `?`,
//      and returns `probe_focus: null` on the closing turn.
// =============================================================================

import { describe, expect, it, vi } from 'vitest';
import type { DebateRound } from '../../../../shared/types/domain.js';
import { buildDebateTurnPrompt } from '../../ai/prompts/debateTurn.js';
import type { AIProvider, DebateTurnPromptInput } from '../../ai/types.js';
import type { IndexedTurn } from '../../engine/prePass.js';
import {
  isClosingTurnForRound,
  MAX_USER_TURNS_PER_ROUND,
  runDebateTurn,
  sanitizeClosingTurnReply,
} from '../debateEngine.js';

function makeRoundHistory(round: DebateRound, userTurnCount: number): IndexedTurn[] {
  const turns: IndexedTurn[] = [];
  let idx = 1;
  for (let i = 0; i < userTurnCount; i += 1) {
    turns.push({
      id: `u-${round}-${i}`,
      turn_index: idx,
      turn_code: `T${idx}`,
      round,
      speaker: 'user',
      position: 'POSITION_A',
      content: `User point ${i + 1}`,
      word_count: 3,
    });
    idx += 1;
    turns.push({
      id: `a-${round}-${i}`,
      turn_index: idx,
      turn_code: `T${idx}`,
      round,
      speaker: 'ai',
      position: 'POSITION_B',
      content: `Coach probe ${i + 1}?`,
      word_count: 3,
    });
    idx += 1;
  }
  return turns;
}

describe('Closing turn detection, prompt rules, and no-question guard', () => {
  it('flips isClosingTurnForRound to true strictly on the final turn of each round', () => {
    for (const round of ['ROUND_1', 'ROUND_2', 'STEELMAN'] as const) {
      expect(isClosingTurnForRound(makeRoundHistory(round, 0), round)).toBe(false);
      expect(
        isClosingTurnForRound(
          makeRoundHistory(round, MAX_USER_TURNS_PER_ROUND - 2),
          round,
        ),
      ).toBe(false);
      expect(
        isClosingTurnForRound(
          makeRoundHistory(round, MAX_USER_TURNS_PER_ROUND - 1),
          round,
        ),
      ).toBe(true);
    }

    // Prior turns from ROUND_1 must NOT count toward ROUND_2's closing turn
    const r1Full = makeRoundHistory('ROUND_1', MAX_USER_TURNS_PER_ROUND);
    expect(isClosingTurnForRound(r1Full, 'ROUND_2')).toBe(false);
  });

  it('forbids questions in buildDebateTurnPrompt when is_closing_turn is true', () => {
    const baseInput: DebateTurnPromptInput = {
      round: 'ROUND_1',
      assigned_round1_position: 'POSITION_A',
      user_current_position: 'POSITION_A',
      topic: {
        title: 'Should AI art be eligible for copyright?',
        neutral_context: 'Courts are debating human authorship requirements.',
        position_a_label: 'Yes, when humans direct creative choices.',
        position_b_label: 'No, copyright requires human execution.',
      },
      history: makeRoundHistory('ROUND_1', MAX_USER_TURNS_PER_ROUND - 1),
      incoming_user_message: 'Curatorial intent is itself creative authorship.',
      incoming_turn_code: 'T11',
      locale: 'en',
    };

    const normalSystem = buildDebateTurnPrompt({
      ...baseInput,
      is_closing_turn: false,
    })[0]!.content;
    expect(normalSystem).toContain('STRICTLY ONE single question mark');

    const closingSystem = buildDebateTurnPrompt({
      ...baseInput,
      is_closing_turn: true,
    })[0]!.content;
    expect(closingSystem).toContain('FINAL TURN OF THIS ROUND');
    expect(closingSystem).toContain('Do NOT ask any question');
    expect(closingSystem).toContain('Set `probe_focus` to `null`');
  });

  it('sanitizeClosingTurnReply strips trailing ? sentences and falls back cleanly by locale', () => {
    // Declarative reply passes untouched
    expect(
      sanitizeClosingTurnReply(
        'You framed curation as authorship, leaving the boundary with pure prompt randomness unresolved.',
        'en',
      ),
    ).toBe(
      'You framed curation as authorship, leaving the boundary with pure prompt randomness unresolved.',
    );

    // Trailing question sentence is dropped while preserving the declarative closing
    expect(
      sanitizeClosingTurnReply(
        'You anchored authorship in creative selection rather than manual execution. Where exactly do you draw the threshold for minimum human effort?',
        'en',
      ),
    ).toBe(
      'You anchored authorship in creative selection rather than manual execution.',
    );

    // Question-only reply falls back cleanly per locale
    expect(
      sanitizeClosingTurnReply('How would courts verify that?', 'en'),
    ).toBe("That closes this round — let's carry that tension into the next stage.");
    expect(
      sanitizeClosingTurnReply('Sudlar buni qanday tekshiradi?', 'uz-Latn'),
    ).not.toContain('?');
    expect(
      sanitizeClosingTurnReply('Судлар буни қандай текширади?', 'uz-Cyrl'),
    ).not.toContain('?');
  });

  it('runDebateTurn passes is_closing_turn=true on T11->T12, strips trailing ?, and nulls probe_focus', async () => {
    const generateDebateTurn = vi.fn().mockResolvedValue({
      data: {
        opponent_reply:
          'You tied copyright to human curation rather than mechanical execution. What if two users write the exact same prompt?',
        readiness_flag: 'developed',
        missed_point: null,
        cited_turn_codes: ['T11'],
        probe_focus: 'duplicate prompts',
      },
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      promptVersion: 'v1.0.0',
      inputTokens: 100,
      outputTokens: 40,
      latencyMs: 120,
      retries: 0,
      status: 'ok',
    });

    const mockProvider = {
      generateDebateTurn,
    } as unknown as AIProvider;

    const result = await runDebateTurn({
      debate: {
        id: 'deb-1',
        user_id: 'usr-1',
        topic_id: 'top-1',
        assigned_round1_position: 'POSITION_A',
        status: 'ROUND_1',
        round1_exit_reason: null,
        round2_exit_reason: null,
        steelman_exit_reason: null,
        completed_at: null,
        abandoned_at: null,
        abandoned_from_status: null,
      },
      topic: {
        title: 'Should AI art be eligible for copyright?',
        neutral_context: 'Courts are debating human authorship requirements.',
        position_a_label: 'Yes, when humans direct creative choices.',
        position_b_label: 'No, copyright requires human execution.',
      },
      history: makeRoundHistory('ROUND_1', MAX_USER_TURNS_PER_ROUND - 1),
      incomingUserMessage: 'Creative direction is authorship even with new tools.',
      locale: 'en',
      aiProvider: mockProvider,
    });

    expect(generateDebateTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        is_closing_turn: true,
      }),
    );
    expect(result.reply).toBe(
      'You tied copyright to human curation rather than mechanical execution.',
    );
    expect(result.reply).not.toContain('?');
    expect(result.probe_focus).toBeNull();
  });
});
