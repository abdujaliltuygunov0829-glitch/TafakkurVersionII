import { describe, expect, it } from 'vitest';
import { assignRound1Position } from '../positionAssigner.js';
import {
  canTransition,
  DebateTransitionError,
  evaluateSoftWarning,
  transitionDebate,
  type DebateStateSnapshot,
  type StateMachineTurn,
} from '../stateMachine.js';

function makeInitialState(
  overrides?: Partial<DebateStateSnapshot>,
): DebateStateSnapshot {
  return {
    id: 'debate-1',
    user_id: 'user-1',
    topic_id: 'topic-1',
    assigned_round1_position: 'POSITION_A',
    status: 'INTRO',
    round1_exit_reason: null,
    round2_exit_reason: null,
    steelman_exit_reason: null,
    completed_at: null,
    abandoned_at: null,
    abandoned_from_status: null,
    ...overrides,
  };
}

describe('stateMachine', () => {
  it('completes the full valid linear forward lifecycle', () => {
    const turns: StateMachineTurn[] = [];
    let state = makeInitialState();

    state = transitionDebate(state, 'ROUND_1', { turns });
    expect(state.status).toBe('ROUND_1');

    turns.push({
      round: 'ROUND_1',
      speaker: 'user',
      content: 'Substantive opening argument for Position A.',
    });
    state = transitionDebate(state, 'SWITCH', {
      turns,
      exit_reason: 'user_normal',
    });
    expect(state.status).toBe('SWITCH');
    expect(state.round1_exit_reason).toBe('user_normal');

    state = transitionDebate(state, 'ROUND_2', { turns });
    expect(state.status).toBe('ROUND_2');

    turns.push({
      round: 'ROUND_2',
      speaker: 'user',
      content: 'Substantive switched argument for Position B.',
    });
    state = transitionDebate(state, 'STEELMAN', {
      turns,
      exit_reason: 'user_early_after_warning',
    });
    expect(state.status).toBe('STEELMAN');
    expect(state.round2_exit_reason).toBe('user_early_after_warning');

    turns.push({
      round: 'STEELMAN',
      speaker: 'user',
      content: 'Charitable synthesis of the strongest opposing mechanism.',
    });
    state = transitionDebate(state, 'EVALUATING', {
      turns,
      exit_reason: 'safety_ceiling',
    });
    expect(state.status).toBe('EVALUATING');
    expect(state.steelman_exit_reason).toBe('safety_ceiling');

    state = transitionDebate(state, 'REFLECTION', { turns });
    expect(state.status).toBe('REFLECTION');

    state = transitionDebate(state, 'COMPLETE', {
      turns,
      nowIso: '2026-12-26T12:00:00.000Z',
    });
    expect(state.status).toBe('COMPLETE');
    expect(state.completed_at).toBe('2026-12-26T12:00:00.000Z');
  });

  it('rejects invalid state skips and backward transitions', () => {
    expect(canTransition('INTRO', 'ROUND_2', { turns: [] }).ok).toBe(false);
    expect(canTransition('ROUND_1', 'STEELMAN', { turns: [] }).ok).toBe(false);
    expect(canTransition('SWITCH', 'ROUND_1', { turns: [] }).ok).toBe(false);
    expect(canTransition('EVALUATING', 'COMPLETE', { turns: [] }).ok).toBe(false);
    expect(canTransition('ROUND_1', 'ROUND_1', { turns: [] }).ok).toBe(false);
  });

  it('rejects leaving ROUND_1, ROUND_2, or STEELMAN with 0 user turns or whitespace-only turn', () => {
    const aiOnly: StateMachineTurn[] = [
      { round: 'ROUND_1', speaker: 'ai', content: 'AI opening prompt' },
      { round: 'ROUND_1', speaker: 'user', content: '    ' },
    ];

    const r1 = canTransition('ROUND_1', 'SWITCH', {
      turns: aiOnly,
      exit_reason: 'user_normal',
    });
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.code).toBe('MISSING_USER_TURN');

    const r2 = canTransition('ROUND_2', 'STEELMAN', {
      turns: [],
      exit_reason: 'user_normal',
    });
    expect(r2.ok).toBe(false);

    const sm = canTransition('STEELMAN', 'EVALUATING', {
      turns: [],
      exit_reason: 'user_normal',
    });
    expect(sm.ok).toBe(false);
  });

  it('rejects leaving active debate rounds without an exit_reason', () => {
    const turns: StateMachineTurn[] = [
      { round: 'ROUND_1', speaker: 'user', content: 'Valid user turn.' },
    ];
    const check = canTransition('ROUND_1', 'SWITCH', { turns });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.code).toBe('MISSING_EXIT_REASON');
  });

  it('blocks mutating assigned_round1_position and modifying frozen COMPLETE debates', () => {
    const state = makeInitialState({ status: 'INTRO' });
    expect(() =>
      transitionDebate(state, 'ROUND_1', {
        turns: [],
        attempted_assigned_round1_position: 'POSITION_B',
      }),
    ).toThrow(DebateTransitionError);

    const completed = makeInitialState({
      status: 'COMPLETE',
      completed_at: '2026-12-26T12:00:00.000Z',
    });
    const check = canTransition(completed.status, 'ABANDONED', { turns: [] });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.code).toBe('DEBATE_FROZEN');
  });

  it('supports ABANDONED pause and resume only to exact abandoned_from_status', () => {
    const r2State = makeInitialState({ status: 'ROUND_2' });
    const abandoned = transitionDebate(r2State, 'ABANDONED', {
      turns: [],
      nowIso: '2026-12-26T12:00:00.000Z',
    });
    expect(abandoned.status).toBe('ABANDONED');
    expect(abandoned.abandoned_from_status).toBe('ROUND_2');
    expect(abandoned.abandoned_at).toBe('2026-12-26T12:00:00.000Z');

    // Wrong resume target rejected
    expect(() =>
      transitionDebate(abandoned, 'STEELMAN', { turns: [] }),
    ).toThrow(DebateTransitionError);

    // Exact resume succeeds and clears abandoned metadata
    const resumed = transitionDebate(abandoned, 'ROUND_2', { turns: [] });
    expect(resumed.status).toBe('ROUND_2');
    expect(resumed.abandoned_at).toBeNull();
    expect(resumed.abandoned_from_status).toBeNull();
  });
});

describe('evaluateSoftWarning', () => {
  it('flags short round content and thin readiness', () => {
    const result = evaluateSoftWarning({
      round: 'ROUND_1',
      turns: [{ round: 'ROUND_1', speaker: 'user', content: 'Too short.' }],
      latestReadinessFlag: 'thin',
    });
    expect(result.shouldWarn).toBe(true);
    expect(result.reasons).toContain('SHORT_ROUND_CONTENT');
    expect(result.reasons).toContain('THIN_READINESS');
    expect(result.message).toBeTruthy();
  });

  it('flags high lexical overlap between Round 1 and Round 2', () => {
    const sharedText =
      'Universities should keep proctored exams because standardized testing ensures fair grading across large student cohorts and verifies unassisted individual mastery reliably.';
    const result = evaluateSoftWarning({
      round: 'ROUND_2',
      turns: [
        { round: 'ROUND_1', speaker: 'user', content: sharedText },
        { round: 'ROUND_2', speaker: 'user', content: sharedText },
      ],
      latestReadinessFlag: 'developed',
    });
    expect(result.shouldWarn).toBe(true);
    expect(result.reasons).toContain('HIGH_R1_R2_OVERLAP');
    expect(result.overlapScore).toBeGreaterThanOrEqual(0.65);
  });

  it('returns no warning for a developed, distinct round', () => {
    const result = evaluateSoftWarning({
      round: 'ROUND_2',
      turns: [
        {
          round: 'ROUND_1',
          speaker: 'user',
          content:
            'Proctored exams protect credential integrity across large university cohorts because they verify individual recall under uniform conditions without external tools.',
        },
        {
          round: 'ROUND_2',
          speaker: 'user',
          content:
            'Portfolio assessments better measure sustained drafting, iterative revision, and real-world synthesis that workplace teams actually value over timed memorization, while allowing students to demonstrate deeper applied mastery over time.',
        },
      ],
      latestReadinessFlag: 'developed',
    });
    expect(result.shouldWarn).toBe(false);
    expect(result.reasons).toEqual([]);
    expect(result.message).toBeNull();
  });
});

describe('assignRound1Position', () => {
  it('balances history deterministically and respects configured method', () => {
    expect(
      assignRound1Position({
        method: 'configured',
        configuredPosition: 'POSITION_B',
      }),
    ).toBe('POSITION_B');

    expect(
      assignRound1Position({
        method: 'balanced_history',
        historyCounts: { POSITION_A: 4, POSITION_B: 2 },
      }),
    ).toBe('POSITION_B');

    expect(
      assignRound1Position({
        method: 'balanced_history',
        historyCounts: { POSITION_A: 1, POSITION_B: 3 },
      }),
    ).toBe('POSITION_A');

    const seed1 = assignRound1Position({
      method: 'deterministic_seed',
      seed: 'user-123:topic-abc',
    });
    const seed2 = assignRound1Position({
      method: 'deterministic_seed',
      seed: 'user-123:topic-abc',
    });
    expect(seed1).toBe(seed2);
  });
});
