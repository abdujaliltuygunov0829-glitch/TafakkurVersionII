// =============================================================================
// worker/src/engine/__tests__/proseSanitizer.test.ts
// Verifies:
//   - Enum sanitizer replaces POSITION_A / Position A / POSITION_B / Position B /
//     ROUND_1 / ROUND_2 / STEELMAN cleanly with readable labels
//   - Redundant tier/score prefix stripper removes "Exemplary 4/4: " /
//     "Sharp 3/4: " without harming normal sentences containing colons
//   - Evaluator & reflection prompts enforce second-person voice, ban internal
//     enums, include "brilliant" consistency rule, and tighten Evidence 4/4 bar
// =============================================================================

import { describe, expect, it } from 'vitest';
import { buildDebateTurnPrompt } from '../../ai/prompts/debateTurn.js';
import { buildEvalEvidencePrompt } from '../../ai/prompts/evalEvidence.js';
import { buildEvalLogicPrompt } from '../../ai/prompts/evalLogic.js';
import { buildReflectionWriterPrompt } from '../../ai/prompts/reflectionWriter.js';
import { runPrePass } from '../prePass.js';
import {
  sanitizeReportProse,
  stripRedundantBandPrefix,
} from '../proseSanitizer.js';

describe('proseSanitizer', () => {
  it('replaces leaked POSITION_A / Position A / POSITION_B / ROUND_1 tokens with readable stance text', () => {
    const raw =
      'In ROUND_1 you defended POSITION_A clearly, then shifted to Position B during ROUND_2 and STEELMAN.';
    const cleaned = sanitizeReportProse(raw, {
      positionALabel: 'integrate AI tools into classrooms',
      positionBLabel: 'keep core learning human-led',
      locale: 'en',
    });

    expect(cleaned).not.toMatch(/POSITION_A|POSITION_B|Position A|Position B|ROUND_1|ROUND_2|STEELMAN/);
    expect(cleaned).toContain('"integrate AI tools into classrooms"');
    expect(cleaned).toContain('"keep core learning human-led"');
    expect(cleaned).toContain('Round 1');
    expect(cleaned).toContain('Round 2');
    expect(cleaned).toContain('Steelman');
  });

  it('falls back cleanly when side labels are absent', () => {
    const cleaned = sanitizeReportProse(
      'You shifted from Position A to POSITION_B effectively.',
      { locale: 'en' },
    );
    expect(cleaned).toBe(
      'You shifted from the supporting position to the opposing position effectively.',
    );
  });

  it('strips redundant tier + X/4 prefixes while leaving normal sentences with colons intact', () => {
    expect(
      stripRedundantBandPrefix(
        'Exemplary 4/4: Your opening claim framed the incentive trade-off directly.',
      ),
    ).toBe('Your opening claim framed the incentive trade-off directly.');

    expect(
      stripRedundantBandPrefix(
        'Sharp 3/4: Strong mechanism, though empirical proof was thin.',
      ),
    ).toBe('Strong mechanism, though empirical proof was thin.');

    expect(
      stripRedundantBandPrefix(
        'Namuna 4/4: Fikringiz aniq va izchil asoslangan.',
      ),
    ).toBe('Fikringiz aniq va izchil asoslangan.');

    // Normal sentence containing a colon MUST NOT be stripped
    const normal =
      'One key trade-off emerged: faster feedback versus weaker student persistence.';
    expect(stripRedundantBandPrefix(normal)).toBe(normal);
  });
});

describe('Evaluator & Round 2 prompt rules', () => {
  const sampleTopic = {
    title: 'Should schools integrate AI tutors into core classes?',
    neutral_context: 'Schools are testing adaptive AI tutoring.',
    position_a_label: 'Yes, AI personalizes pacing and feedback.',
    position_b_label: 'No, AI erodes active mentorship and persistence.',
  };

  it('enforces second-person coaching voice, no internal enums, and brilliant consistency in reflectionWriter', () => {
    const [system] = buildReflectionWriterPrompt({
      topic: sampleTopic,
      assigned_round1_position: 'POSITION_B',
      pre_pass: runPrePass({
        turns: [],
        round1_exit_reason: 'user_normal',
        round2_exit_reason: 'user_normal',
        steelman_exit_reason: 'user_normal',
      }),
      bands: {
        clarity: 4,
        evidence: 3,
        logic: 4,
        pushback: 3,
        steelman: 4,
        consistency: 4,
      },
      annotations: [],
      round_exit_reasons: {
        ROUND_1: 'user_normal',
        ROUND_2: 'user_normal',
        STEELMAN: 'user_normal',
      },
      cross_side: {
        round1_strength_band: 4,
        round2_strength_band: 4,
        evidential_asymmetry_count: 0,
        double_standard_detected: false,
        double_standard_citations: [],
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: true,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: true,
          reconciled_tension_in_reflection_or_steelman: true,
        },
        confidence: 'high',
        cited_turn_codes: [],
      },
      locale: 'en',
    });

    expect(system!.content).toContain('second person ("you" / "your")');
    expect(system!.content).toContain('POSITION_A');
    expect(system!.content).toContain('NEVER prefix `dimension_summaries[dim]`');
    expect(system!.content).toContain('NEVER call a move "brilliant"');
  });

  it('enforces second-person voice & Evidence 4/4 calibration in evalLogic and evalEvidence', () => {
    const [logicSystem] = buildEvalLogicPrompt({
      topic: sampleTopic,
      assigned_round1_position: 'POSITION_B',
      indexed_turns: [],
      claims: { claims: [], cited_turn_codes: [], confidence: 'high' },
      locale: 'uz-Latn',
    });
    expect(logicSystem!.content).toContain('"siz" / "sizning"');
    expect(logicSystem!.content).toContain('NEVER call a turn "brilliant"');

    const [evSystem] = buildEvalEvidencePrompt({
      topic: sampleTopic,
      assigned_round1_position: 'POSITION_B',
      indexed_turns: [],
      claims: { claims: [], cited_turn_codes: [], confidence: 'high' },
      locale: 'en',
    });
    expect(evSystem!.content).toContain('4/4 EVIDENCE BAR');
  });

  it('enforces substantive Round 2 rebuttal parity in buildDebateTurnPrompt', () => {
    const [r2System] = buildDebateTurnPrompt({
      round: 'ROUND_2',
      assigned_round1_position: 'POSITION_B',
      user_current_position: 'POSITION_A',
      topic: sampleTopic,
      history: [],
      incoming_user_message: 'Adaptive pacing gives struggling students immediate feedback.',
      incoming_turn_code: 'T9',
      locale: 'en',
      is_closing_turn: false,
    });
    expect(r2System!.content).toContain('ROUND_2 PARITY');
    expect(r2System!.content).toContain('NEVER a bare 1-sentence question');
  });
});
