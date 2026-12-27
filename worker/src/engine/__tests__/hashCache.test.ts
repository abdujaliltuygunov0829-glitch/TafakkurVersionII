import { describe, expect, it } from 'vitest';
import {
  computeEvaluationInputHash,
  normalizeTranscript,
  type EvaluationHashInput,
} from '../hashCache.js';
import { runPrePass } from '../prePass.js';

function makeHashInput(
  overrides?: Partial<EvaluationHashInput>,
): EvaluationHashInput {
  return {
    topic_id: 'topic-ai-art',
    assigned_round1_position: 'POSITION_A',
    pipeline_version: 'v1.0.0',
    rubric_version: 'v1.0.0',
    qualification_rules_version: 'v1.0.0',
    scoring_config_version: 'v1.0.0',
    prompt_version: 'prompt-bundle-v1.0.0',
    turns: [
      {
        round: 'ROUND_1',
        turn_index: 1,
        speaker: 'user',
        position: 'POSITION_A',
        content: 'Human Curation   Creates Authorship.',
      },
      {
        round: 'ROUND_2',
        turn_index: 2,
        speaker: 'user',
        position: 'POSITION_B',
        content: 'Probabilistic outputs belong in the public domain.',
      },
    ],
    ...overrides,
  };
}

describe('hashCache', () => {
  it('produces identical SHA-256 hash regardless of extra whitespace, newlines, or casing', async () => {
    const base = makeHashInput();
    const noisy = makeHashInput({
      turns: [
        {
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content: '   human   curation\n\tcreates   authorship.  ',
        },
        {
          round: 'ROUND_2',
          turn_index: 2,
          speaker: 'user',
          position: 'POSITION_B',
          content: '\nPROBABILISTIC OUTPUTS   belong in the public domain.\n',
        },
      ],
    });

    const hashA = await computeEvaluationInputHash(base);
    const hashB = await computeEvaluationInputHash(noisy);

    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(hashA).toBe(hashB);
  });

  it('changes SHA-256 hash when topic, assigned position, or rubric version changes', async () => {
    const baseHash = await computeEvaluationInputHash(makeHashInput());
    const diffTopic = await computeEvaluationInputHash(
      makeHashInput({ topic_id: 'topic-four-day-week' }),
    );
    const diffPosition = await computeEvaluationInputHash(
      makeHashInput({ assigned_round1_position: 'POSITION_B' }),
    );
    const diffRubric = await computeEvaluationInputHash(
      makeHashInput({ rubric_version: 'v1.1.0' }),
    );

    expect(diffTopic).not.toBe(baseHash);
    expect(diffPosition).not.toBe(baseHash);
    expect(diffRubric).not.toBe(baseHash);
  });

  it('preserves turn boundaries and round ordering during normalization', () => {
    const normalized = normalizeTranscript([
      {
        round: 'STEELMAN',
        turn_index: 3,
        speaker: 'user',
        position: 'POSITION_B',
        content: '  Steelman   Text ',
      },
      {
        round: 'ROUND_1',
        turn_index: 1,
        speaker: 'user',
        position: 'POSITION_A',
        content: 'First   Turn',
      },
    ]);

    expect(normalized.map((t) => t.round)).toEqual(['ROUND_1', 'STEELMAN']);
    expect(normalized[0]!.content).toBe('first turn');
    expect(normalized[1]!.content).toBe('steelman text');
  });
});

describe('prePass', () => {
  it('computes immutable T1..Tn codes, word counts, turn counts, exit reasons, and R1/R2 overlap', () => {
    const result = runPrePass({
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_early_after_warning',
      steelman_exit_reason: 'user_normal',
      turns: [
        {
          id: 't2',
          round: 'ROUND_2',
          turn_index: 2,
          speaker: 'user',
          position: 'POSITION_B',
          content: 'Public domain preserves open cultural access.',
        },
        {
          id: 't1',
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content: 'Iterative human curation warrants limited copyright protection.',
        },
        {
          id: 't3',
          round: 'STEELMAN',
          turn_index: 3,
          speaker: 'user',
          position: 'POSITION_B',
          content: 'The strongest opposing view protects public domain commons.',
        },
      ],
    });

    expect(result.indexed_turns.map((t) => t.turn_code)).toEqual([
      'T1',
      'T2',
      'T3',
    ]);
    expect(result.total_user_turns).toBe(3);
    expect(result.round_metrics.ROUND_1.user_word_count).toBe(7);
    expect(result.round_metrics.ROUND_2.exit_reason).toBe(
      'user_early_after_warning',
    );
    expect(result.round1_to_round2_overlap).toBe(0);
  });
});
