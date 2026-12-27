import { describe, expect, it } from 'vitest';
import type { TopicCategory } from '../../../../shared/types/domain.js';
import {
  evaluateAchievements,
  type DebateHistorySummary,
} from '../achievements.js';

function makeHistoryItem(
  index: number,
  overrides?: Partial<DebateHistorySummary>,
): DebateHistorySummary {
  const categories: TopicCategory[] = [
    'technology',
    'education',
    'ethics',
    'work',
    'society',
    'philosophy',
  ];

  return {
    debate_id: `debate-${index}`,
    topic_category: categories[index % categories.length]!,
    completed_at: `2026-12-${String((index % 28) + 1).padStart(2, '0')}T12:00:00.000Z`,
    all_rounds_completed: true,
    round1_readiness: 'developed',
    round2_readiness: 'developed',
    round1_strength_band: 4,
    round2_strength_band: 3,
    evidential_asymmetry_count: 0,
    overall_confidence: 'high',
    bands: {
      clarity: 4,
      evidence: 4,
      logic: 4,
      pushback: 4,
      steelman: 4,
      consistency: 4,
    },
    checklist_flags: {
      surfaced_hidden_premise: true,
      tested_scope_boundary: true,
      no_strawman: true,
      addressed_strongest_opposing_mechanism: true,
      preserved_opposing_values: true,
      acknowledged_valid_counterpoint: true,
      calibrated_claim_scope: true,
      no_goalpost_shifting: true,
    },
    annotations: [
      {
        round: 'ROUND_1',
        qualification: 'best',
        confidence: 'high',
        has_fallacy: false,
        good_faith: true,
      },
      {
        round: 'ROUND_2',
        qualification: 'best',
        confidence: 'high',
        has_fallacy: false,
        good_faith: true,
      },
    ],
    ...overrides,
  };
}

describe('evaluateAchievements', () => {
  it('enforces multi-debate requirement for perspective_shifter and steelmancer', () => {
    const twoDebates = [makeHistoryItem(1), makeHistoryItem(2)];
    const resTwo = evaluateAchievements({
      history: twoDebates,
      already_unlocked: [],
      current_rhythm_weeks: 1,
    });

    const codesTwo = resTwo.map((a) => a.code);
    expect(codesTwo).toContain('curious_mind');
    expect(codesTwo).not.toContain('perspective_shifter');
    expect(codesTwo).not.toContain('steelmancer');

    const threeDebates = [
      makeHistoryItem(1),
      makeHistoryItem(2),
      makeHistoryItem(3),
    ];
    const resThree = evaluateAchievements({
      history: threeDebates,
      already_unlocked: ['curious_mind'],
      current_rhythm_weeks: 1,
    });

    const shifter = resThree.find((a) => a.code === 'perspective_shifter');
    const steelmancer = resThree.find((a) => a.code === 'steelmancer');

    expect(shifter?.evidence_debate_ids).toEqual([
      'debate-1',
      'debate-2',
      'debate-3',
    ]);
    expect(steelmancer?.evidence_debate_ids).toEqual([
      'debate-1',
      'debate-2',
      'debate-3',
    ]);
    // Already unlocked is never re-emitted
    expect(resThree.find((a) => a.code === 'curious_mind')).toBeUndefined();
  });

  it('requires verified non-fallacious high-confidence tricky move with zero blunders for tactician', () => {
    const fallaciousTricky = makeHistoryItem(1, {
      annotations: [
        {
          round: 'ROUND_1',
          qualification: 'tricky',
          confidence: 'high',
          has_fallacy: true,
          good_faith: true,
        },
      ],
    });
    expect(
      evaluateAchievements({
        history: [fallaciousTricky],
        already_unlocked: [],
        current_rhythm_weeks: 1,
      }).some((a) => a.code === 'tactician'),
    ).toBe(false);

    const verifiedTrickyWithBlunder = makeHistoryItem(2, {
      annotations: [
        {
          round: 'ROUND_1',
          qualification: 'tricky',
          confidence: 'high',
          has_fallacy: false,
          good_faith: true,
        },
        {
          round: 'ROUND_2',
          qualification: 'blunder',
          confidence: 'high',
          has_fallacy: true,
          good_faith: true,
        },
      ],
    });
    expect(
      evaluateAchievements({
        history: [verifiedTrickyWithBlunder],
        already_unlocked: [],
        current_rhythm_weeks: 1,
      }).some((a) => a.code === 'tactician'),
    ).toBe(false);

    const cleanTricky = makeHistoryItem(3, {
      annotations: [
        {
          round: 'ROUND_1',
          qualification: 'tricky',
          confidence: 'high',
          has_fallacy: false,
          good_faith: true,
        },
      ],
    });
    const res = evaluateAchievements({
      history: [cleanTricky],
      already_unlocked: [],
      current_rhythm_weeks: 1,
    });
    const tactician = res.find((a) => a.code === 'tactician');
    expect(tactician).toBeDefined();
    expect(tactician?.evidence_debate_ids).toEqual(['debate-3']);
  });

  it('unlocks legendary tafakkur only after sustained multi-domain excellence', () => {
    const twelveDebates = Array.from({ length: 12 }, (_, idx) =>
      makeHistoryItem(idx + 1),
    );
    const lowRhythm = evaluateAchievements({
      history: twelveDebates,
      already_unlocked: [],
      current_rhythm_weeks: 2,
    });
    expect(lowRhythm.some((a) => a.code === 'tafakkur')).toBe(false);

    const qualified = evaluateAchievements({
      history: twelveDebates,
      already_unlocked: [],
      current_rhythm_weeks: 4,
    });
    const tafakkur = qualified.find((a) => a.code === 'tafakkur');
    expect(tafakkur).toBeDefined();
    expect(tafakkur?.evidence_debate_ids.length).toBe(12);
  });
});
