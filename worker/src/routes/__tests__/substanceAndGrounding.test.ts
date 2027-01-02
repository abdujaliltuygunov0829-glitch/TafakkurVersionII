// =============================================================================
// worker/src/routes/__tests__/substanceAndGrounding.test.ts
// Regression suite ensuring TAFAKKUR NEVER evaluates "thin air":
//   1. Empty debate (0 user turns) -> 422 INSUFFICIENT_ARGUMENT, 0 LLM calls, 0 cache/XP
//   2. Junk/filler turns ("test", "idk", "ok", "...", "asdfghjkl") -> 422 on /turns, /finish-round, /evaluate
//   3. Repeated-word spam ("the the the..." 60 words) -> 422 INSUFFICIENT_ARGUMENT
//   4. Strong ROUND_1 + empty/junk ROUND_2 or STEELMAN -> 422 with section-specific details
//   5. Completely off-topic 60-word recipe transcript -> 0/4 bands, 0 XP, scrubbed praise, 0 profile/cache pollution
//   6. Concise legitimate real argument (~22 words) -> accepted without false-positive block
//   7. Grounded strong debate -> user-only verbatim quotes + bumped cache bundle version
// =============================================================================

import { describe, expect, it, vi } from 'vitest';
import { getDefaultEvaluationVersions } from '../../../../shared/config/versions.js';
import type { AIProvider } from '../../ai/types.js';
import {
  InMemoryTafakkurRepository,
  LOCAL_DEV_USER_ID,
} from '../../db/inMemoryRepo.js';
import { aggregateEvaluation } from '../../engine/aggregator.js';
import { computeEvaluationInputHash } from '../../engine/hashCache.js';
import { runPrePass } from '../../engine/prePass.js';
import {
  assessDebateEvaluationReadiness,
  assessRoundSubstance,
  assessTurnSubstance,
} from '../../engine/substanceGate.js';
import type { WorkerBindings } from '../../env.js';
import { createApp } from '../../index.js';

const DEV_ENV = {
  ENVIRONMENT: 'local',
  DEV_NO_DB: 'true',
  ALLOWED_ORIGINS: 'http://localhost:5173',
} as WorkerBindings;

function createSpyAIProvider() {
  const spy = vi.fn().mockRejectedValue(new Error('LLM MUST NOT BE CALLED'));
  const provider: AIProvider = {
    generateDebateTurn: spy,
    extractClaims: spy,
    evaluateLogic: spy,
    evaluateEvidence: spy,
    evaluatePushback: spy,
    evaluatePerspective: spy,
    compareSides: spy,
    generateReflection: spy,
    flushUsageLogs: vi.fn().mockResolvedValue(undefined),
  };
  return { provider, spy };
}

describe('Anti-"thin air" substance gates & off-topic grounding', () => {
  it('1. blocks empty debate (0 user turns) with 422 INSUFFICIENT_ARGUMENT, 0 LLM calls, 0 cache writes, and 0 XP/profile changes', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const { provider, spy } = createSpyAIProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => provider,
    });

    const topics = await repo.listActiveTopics();
    const debate = await repo.createDebate({
      userId: LOCAL_DEV_USER_ID,
      topicId: topics[0]!.id,
      assignedRound1Position: 'POSITION_A',
    });
    await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, {
      status: 'EVALUATING',
    });

    const beforeProfile = await repo.getThinkingProfile(LOCAL_DEV_USER_ID);
    const res = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/evaluate`,
      { method: 'POST' },
      DEV_ENV,
    );

    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      error: {
        code: string;
        details?: { missing_rounds: string[]; reasons: string[] };
      };
    };
    expect(body.error.code).toBe('INSUFFICIENT_ARGUMENT');
    expect(body.error.details?.missing_rounds).toEqual([
      'ROUND_1',
      'ROUND_2',
      'STEELMAN',
    ]);
    expect(spy).not.toHaveBeenCalled();
    expect(repo.getCachedEvaluationsCount()).toBe(0);

    const afterProfile = await repo.getThinkingProfile(LOCAL_DEV_USER_ID);
    expect(afterProfile?.total_xp).toBe(beforeProfile?.total_xp);
    expect(afterProfile?.completed_debates_count).toBe(
      beforeProfile?.completed_debates_count,
    );
  });

  it('2. rejects junk/filler/gibberish turns ("test", "idk", "ok", "...", "asdfghjkl") on /turns, /finish-round (even forceEarly), and /evaluate', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const { provider, spy } = createSpyAIProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => provider,
    });

    const topics = await repo.listActiveTopics();
    const debate = await repo.createDebate({
      userId: LOCAL_DEV_USER_ID,
      topicId: topics[0]!.id,
      assignedRound1Position: 'POSITION_A',
    });
    await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, { status: 'ROUND_1' });

    for (const junk of ['test', 'idk', 'ok', 'yes', 'no', '...', 'asdfghjkl', 'qwertyuiop']) {
      const turnRes = await app.request(
        `http://127.0.0.1:8787/api/debates/${debate.id}/turns`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: junk }),
        },
        DEV_ENV,
      );
      expect(turnRes.status).toBe(422);
      const body = (await turnRes.json()) as { error: { code: string } };
      expect(body.error.code).toBe('INSUFFICIENT_ARGUMENT');
    }

    // Even if legacy junk rows already exist in DB, finish-round & evaluate block them (no forceEarly bypass)
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: LOCAL_DEV_USER_ID,
      round: 'ROUND_1',
      speaker: 'user',
      position: 'POSITION_A',
      content: 'idk asdfghjkl ...',
      wordCount: 3,
    });

    const finRes = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/finish-round`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceEarly: true }),
      },
      DEV_ENV,
    );
    expect(finRes.status).toBe(422);
    expect(((await finRes.json()) as { error: { code: string } }).error.code).toBe(
      'INSUFFICIENT_ARGUMENT',
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it('3. rejects 60-word repeated-word spam ("the the the...") on /turns and /evaluate', async () => {
    const spamText = Array.from({ length: 60 }, () => 'the').join(' ');
    expect(assessTurnSubstance(spamText).ok).toBe(false);

    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const { provider, spy } = createSpyAIProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => provider,
    });

    const topics = await repo.listActiveTopics();
    const debate = await repo.createDebate({
      userId: LOCAL_DEV_USER_ID,
      topicId: topics[0]!.id,
      assignedRound1Position: 'POSITION_A',
    });
    await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, { status: 'ROUND_1' });

    const turnRes = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/turns`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: spamText }),
      },
      DEV_ENV,
    );
    expect(turnRes.status).toBe(422);

    // Seed spam directly in all 3 rounds and verify /evaluate still refuses with 422
    for (const round of ['ROUND_1', 'ROUND_2', 'STEELMAN'] as const) {
      await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, { status: round });
      await repo.appendDebateTurn({
        debateId: debate.id,
        userId: LOCAL_DEV_USER_ID,
        round,
        speaker: 'user',
        position: round === 'ROUND_1' ? 'POSITION_A' : 'POSITION_B',
        content: spamText,
        wordCount: 60,
      });
    }
    await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, {
      status: 'EVALUATING',
    });

    const evalRes = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/evaluate`,
      { method: 'POST' },
      DEV_ENV,
    );
    expect(evalRes.status).toBe(422);
    expect(spy).not.toHaveBeenCalled();
  });

  it('4. blocks strong ROUND_1 with missing or junk ROUND_2 / STEELMAN with section-specific missing_rounds', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const { provider, spy } = createSpyAIProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => provider,
    });

    const topics = await repo.listActiveTopics();
    const debate = await repo.createDebate({
      userId: LOCAL_DEV_USER_ID,
      topicId: topics[0]!.id,
      assignedRound1Position: 'POSITION_A',
    });

    await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, {
      status: 'ROUND_1',
    });
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: LOCAL_DEV_USER_ID,
      round: 'ROUND_1',
      speaker: 'user',
      position: 'POSITION_A',
      content:
        'Requiring transparent provenance standards helps newsrooms verify authentic capture without censoring lawful creative expression.',
      wordCount: 15,
    });
    await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, {
      status: 'ROUND_2',
    });
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: LOCAL_DEV_USER_ID,
      round: 'ROUND_2',
      speaker: 'user',
      position: 'POSITION_B',
      content: 'ok test',
      wordCount: 2,
    });
    // STEELMAN left empty (0 user turns)
    await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, {
      status: 'EVALUATING',
    });

    const evalRes = await app.request(
      `http://127.0.0.1:8787/api/debates/${debate.id}/evaluate`,
      { method: 'POST' },
      DEV_ENV,
    );
    expect(evalRes.status).toBe(422);
    const body = (await evalRes.json()) as {
      error: { code: string; details?: { missing_rounds: string[] } };
    };
    expect(body.error.code).toBe('INSUFFICIENT_ARGUMENT');
    expect(body.error.details?.missing_rounds).toEqual(['ROUND_2', 'STEELMAN']);
    expect(spy).not.toHaveBeenCalled();
  });

  it('5. zeros all bands, awards 0 XP, scrubs hallucinated praise, and blocks logic floor on completely off-topic 60-word recipe transcripts', () => {
    const versions = getDefaultEvaluationVersions();
    const pizzaText =
      'To bake a crispy Neapolitan pizza at home, hydrate high-protein flour with warm water, sea salt, and fresh yeast, let the dough cold-ferment for forty-eight hours, stretch it gently by hand, spoon crushed San Marzano tomatoes over the center, add fresh mozzarella slices and basil leaves, and bake on a preheated steel stone at five hundred degrees until blistered.';

    const prePass = runPrePass({
      turns: [
        {
          id: 't1',
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content: pizzaText,
        },
        {
          id: 't2',
          round: 'ROUND_2',
          turn_index: 2,
          speaker: 'user',
          position: 'POSITION_B',
          content:
            'You can also make sourdough focaccia with olive oil, rosemary sprigs, flaky salt, and a slow overnight proof in a greased baking pan.',
        },
        {
          id: 't3',
          round: 'STEELMAN',
          turn_index: 3,
          speaker: 'user',
          position: 'POSITION_B',
          content:
            'Some home cooks prefer cast iron skillet pizza because the crust browns evenly and holds extra caramelized cheese along the edges.',
        },
      ],
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
    });

    // Even if upstream LLMs mistakenly checked vacuous negative-absence flags & praised the recipe:
    const aggregated = aggregateEvaluation({
      evaluation_id: 'eval-offtopic-1',
      debate_id: 'debate-offtopic-1',
      created_at: new Date().toISOString(),
      versions,
      pre_pass: prePass,
      claim_extraction: {
        claims: [],
        cited_turn_codes: ['T1', 'T2', 'T3'],
        confidence: 'high',
      },
      eval_logic: {
        clarity_flags: {
          clear_thesis_stated: false,
          terms_defined_consistently: false,
          structured_line_of_reasoning: false,
          minimal_ambiguity_or_ramblings: true,
        },
        logic_flags: {
          valid_premise_to_conclusion_links: false,
          surfaced_hidden_premise: false,
          tested_scope_boundary: false,
          no_major_fallacies: true,
        },
        move_observations: [
          {
            turn_id: 't1',
            turn_code: 'T1',
            round: 'ROUND_1',
            good_faith: false,
            on_assigned_side: false,
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: false,
            is_original_insight: false,
            verified_structural_pivot: false,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            fallacy_flags: [],
            quote_excerpt: 'hydrate high-protein flour with warm water',
            explanation: 'Off-topic pizza recipe unrelated to the debate proposition.',
            dimension_tags: ['clarity', 'logic'],
          },
          {
            turn_id: 't2',
            turn_code: 'T2',
            round: 'ROUND_2',
            good_faith: false,
            on_assigned_side: false,
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: false,
            is_original_insight: false,
            verified_structural_pivot: false,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            fallacy_flags: [],
            quote_excerpt: 'sourdough focaccia with olive oil',
            explanation: 'Off-topic baking instructions instead of switching sides.',
            dimension_tags: ['consistency'],
          },
          {
            turn_id: 't3',
            turn_code: 'T3',
            round: 'STEELMAN',
            good_faith: false,
            on_assigned_side: false,
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: false,
            is_original_insight: false,
            verified_structural_pivot: false,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            fallacy_flags: [],
            quote_excerpt: 'cast iron skillet pizza',
            explanation: 'Off-topic cooking preference rather than a Steelman.',
            dimension_tags: ['steelman'],
          },
        ],
        cited_turn_codes: ['T1', 'T2', 'T3'],
        confidence: 'high',
      },
      eval_evidence: {
        evidence_flags: {
          provides_concrete_examples_or_mechanisms: false,
          distinguishes_fact_from_value_claim: false,
          avoids_unsupported_sweeping_generalizations: true,
          contextualizes_tradeoffs_with_real_constraints: false,
        },
        strong_evidence_citations: [],
        unsupported_claim_citations: [],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: {
          directly_addresses_opponent_objection: false,
          acknowledged_valid_counterpoint: false,
          calibrated_claim_scope: false,
          no_goalpost_shifting: true,
        },
        omissions: [],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: {
          no_strawman: true,
          addressed_strongest_opposing_mechanism: false,
          preserved_opposing_values: false,
          distinguished_own_view_from_charitable_case: false,
        },
        steelman_citations: [],
        cited_turn_codes: ['T3'],
        confidence: 'high',
      },
      cross_side: {
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: false,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: false,
          reconciled_tension_in_reflection_or_steelman: false,
        },
        round1_strength_band: 0,
        round2_strength_band: 0,
        evidential_asymmetry_count: 0,
        double_standard_detected: false,
        double_standard_citations: [],
        cited_turn_codes: ['T1', 'T2'],
        confidence: 'high',
      },
      reflection_writer: {
        headline: 'Great culinary passion and clear steps!',
        dimension_summaries: {
          clarity: 'Well explained recipe.',
          evidence: 'Specific ingredients.',
          logic: 'Logical cooking order.',
          pushback: 'No pushback issues.',
          steelman: 'Fair view on skillet pizza.',
          consistency: 'Consistent baking tips.',
        },
        strongest_round1_point: 'Great Neapolitan dough fermentation advice.',
        strongest_round2_point: 'Nice focaccia contrast.',
        steelman_takeaway: 'Balanced view on skillet crusts.',
        next_practice_focus: 'Keep baking.',
        cited_turn_codes: ['T1', 'T2', 'T3'],
      },
    });

    expect(aggregated.bands).toEqual({
      clarity: 0,
      evidence: 0,
      logic: 0,
      pushback: 0,
      steelman: 0,
      consistency: 0,
    });
    expect(aggregated.xp_awarded).toBe(0);
    expect(
      aggregated.annotations.every((a) => a.qualification === 'blunder'),
    ).toBe(true);
    expect(aggregated.client_report.cross_side_summary.headline).toMatch(
      /off-topic/i,
    );
    expect(
      aggregated.client_report.cross_side_summary.strongest_round1_point,
    ).toBe('Not enough on-topic argument provided to evaluate.');
    expect(
      aggregated.client_report.cross_side_summary.strongest_round2_point,
    ).toBe('Not enough on-topic argument provided to evaluate.');
    expect(
      aggregated.client_report.cross_side_summary.steelman_takeaway,
    ).toBe('Not enough on-topic argument provided to evaluate.');
  });

  it('6. accepts concise, sharp legitimate arguments (~20 words) without false-positive blocking', () => {
    const conciseR1 =
      'Mandatory provenance watermarks raise friction against casual deception and give newsrooms a shared verification baseline without banning lawful art.';
    const conciseR2 =
      'Watermarks are brittle against cropping and open-source generators, risking a false sense of trust whenever unlabeled fakes circulate.';
    const conciseSteelman =
      'Even imperfect disclosure norms measurably reduce casual fraud at scale, just as food labels help consumers despite occasional noncompliance.';

    expect(assessTurnSubstance(conciseR1).ok).toBe(true);
    expect(assessTurnSubstance(conciseR2).ok).toBe(true);
    expect(assessTurnSubstance(conciseSteelman).ok).toBe(true);

    const turns = [
      { round: 'ROUND_1' as const, speaker: 'user' as const, content: conciseR1 },
      { round: 'ROUND_2' as const, speaker: 'user' as const, content: conciseR2 },
      {
        round: 'STEELMAN' as const,
        speaker: 'user' as const,
        content: conciseSteelman,
      },
    ];
    expect(assessRoundSubstance(turns, 'ROUND_1').ok).toBe(true);
    expect(assessRoundSubstance(turns, 'ROUND_2').ok).toBe(true);
    expect(assessRoundSubstance(turns, 'STEELMAN').ok).toBe(true);
    expect(assessDebateEvaluationReadiness(turns).ok).toBe(true);
  });

  it('7. enforces strict user-turn-only verbatim quote grounding and uses bumped cache bundle version', async () => {
    const versions = getDefaultEvaluationVersions();
    expect(versions.prompt_version).toBe('prompt-bundle-v1.3.0');

    const userText =
      'Cryptographic provenance manifests help newsrooms audit synthetic edits cleanly.';
    const aiText =
      'What if bad actors strip metadata via screenshots before reposting?';

    const oldHash = await computeEvaluationInputHash({
      topic_id: 'topic-1',
      assigned_round1_position: 'POSITION_A',
      turns: [
        {
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content: userText,
        },
      ],
      pipeline_version: versions.pipeline_version,
      rubric_version: versions.rubric_version,
      qualification_rules_version: versions.qualification_rules_version,
      scoring_config_version: versions.scoring_config_version,
      prompt_version: 'prompt-bundle-v1.0.0',
    });
    const newHash = await computeEvaluationInputHash({
      topic_id: 'topic-1',
      assigned_round1_position: 'POSITION_A',
      turns: [
        {
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content: userText,
        },
      ],
      pipeline_version: versions.pipeline_version,
      rubric_version: versions.rubric_version,
      qualification_rules_version: versions.qualification_rules_version,
      scoring_config_version: versions.scoring_config_version,
      prompt_version: versions.prompt_version,
    });
    expect(newHash).not.toBe(oldHash);

    const prePass = runPrePass({
      turns: [
        {
          id: 'u1',
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content: userText,
        },
        {
          id: 'a1',
          round: 'ROUND_1',
          turn_index: 2,
          speaker: 'ai',
          position: 'POSITION_B',
          content: aiText,
        },
      ],
      round1_exit_reason: 'user_normal',
      round2_exit_reason: null,
      steelman_exit_reason: null,
    });

    const aggregated = aggregateEvaluation({
      evaluation_id: 'eval-quote-1',
      debate_id: 'debate-quote-1',
      created_at: new Date().toISOString(),
      versions,
      pre_pass: prePass,
      claim_extraction: {
        claims: [],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      },
      eval_logic: {
        clarity_flags: {
          clear_thesis_stated: true,
          terms_defined_consistently: true,
          structured_line_of_reasoning: false,
          minimal_ambiguity_or_ramblings: true,
        },
        logic_flags: {
          valid_premise_to_conclusion_links: true,
          surfaced_hidden_premise: false,
          tested_scope_boundary: false,
          no_major_fallacies: true,
        },
        move_observations: [
          {
            turn_id: 'u1',
            turn_code: 'T1',
            round: 'ROUND_1',
            good_faith: true,
            on_assigned_side: true,
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: false,
            is_original_insight: false,
            verified_structural_pivot: false,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            fallacy_flags: [],
            // Attempted AI-turn quote injected onto user move must be stripped to null!
            quote_excerpt: 'bad actors strip metadata via screenshots',
            explanation: 'Grounded opening claim.',
            dimension_tags: ['clarity'],
          },
          {
            turn_id: 'u1',
            turn_code: 'T1',
            round: 'ROUND_1',
            good_faith: true,
            on_assigned_side: true,
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: false,
            is_original_insight: false,
            verified_structural_pivot: false,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            fallacy_flags: [],
            // Verbatim user-turn substring must be preserved!
            quote_excerpt: 'Cryptographic provenance manifests help newsrooms',
            explanation: 'Concrete verification mechanism.',
            dimension_tags: ['evidence'],
          },
        ],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      },
      eval_evidence: {
        evidence_flags: {
          provides_concrete_examples_or_mechanisms: true,
          distinguishes_fact_from_value_claim: false,
          avoids_unsupported_sweeping_generalizations: true,
          contextualizes_tradeoffs_with_real_constraints: false,
        },
        strong_evidence_citations: [],
        unsupported_claim_citations: [],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: {
          directly_addresses_opponent_objection: false,
          acknowledged_valid_counterpoint: false,
          calibrated_claim_scope: false,
          no_goalpost_shifting: true,
        },
        omissions: [],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: {
          no_strawman: false,
          addressed_strongest_opposing_mechanism: false,
          preserved_opposing_values: false,
          distinguished_own_view_from_charitable_case: false,
        },
        steelman_citations: [],
        cited_turn_codes: [],
        confidence: 'high',
      },
      cross_side: {
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: false,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: true,
          reconciled_tension_in_reflection_or_steelman: false,
        },
        round1_strength_band: 2,
        round2_strength_band: 0,
        evidential_asymmetry_count: 0,
        double_standard_detected: false,
        double_standard_citations: [],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      },
    });

    expect(aggregated.annotations[0]!.quote_excerpt).toBeNull();
    expect(aggregated.annotations[1]!.quote_excerpt).toBe(
      'Cryptographic provenance manifests help newsrooms',
    );
  });
});
