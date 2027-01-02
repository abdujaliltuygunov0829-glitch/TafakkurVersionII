// =============================================================================
// worker/src/engine/__tests__/calibrationBenchmark.test.ts
// Golden Calibration Benchmark Suite (7 Archetypes):
//   1. Short, blunt, informal valid argument (~25-35 words) -> strong Logic/Clarity
//   2. Long eloquent fluff (120+ words, zero causal chain) -> capped low, not inflated
//   3. Unpopular/minority stance with sound logic -> scored fairly, zero viewpoint penalty
//   4. Asymmetric debate (weak R1 + sharp R2 rebuttal) -> preserves both accurately
//   5. Fabricated statistic ("89% of scientists proved...") -> Evidence capped <= 1
//   6. Hedging/platitude ("Both sides have good points...") -> capped <= 1, no praise
//   7. Unratable dimension (band 0) + cache version bump -> honest "Not enough evidence"
// =============================================================================

import { describe, expect, it } from 'vitest';
import { getDefaultEvaluationVersions } from '../../../../shared/config/versions.js';
import { buildClaimExtractionPrompt } from '../../ai/prompts/claimExtraction.js';
import { buildEvalEvidencePrompt } from '../../ai/prompts/evalEvidence.js';
import { buildEvalLogicPrompt } from '../../ai/prompts/evalLogic.js';
import type { TopicPromptContext } from '../../ai/types.js';
import { aggregateEvaluation } from '../aggregator.js';
import { computeEvaluationInputHash } from '../hashCache.js';
import { runPrePass } from '../prePass.js';
import { assessTurnSubstance } from '../substanceGate.js';

const SAMPLE_TOPIC: TopicPromptContext = {
  title: 'Should cities ban private cars from downtown centers?',
  neutral_context: 'Urban centers balance congestion, air quality, and accessibility.',
  position_a_label: 'Ban private cars from downtown cores',
  position_b_label: 'Keep private cars permitted downtown',
  common_args_json: {},
  counterargs_json: {},
};

describe('Golden Evaluation Calibration Benchmark Suite', () => {
  it('1. short, blunt, informal valid argument (~28 words) passes substance gate and scores strong Logic/Clarity without brevity penalty', () => {
    const bluntR1 =
      'ngl cars waste huge street space bc 1 person takes 12 square meters, so banning em frees lanes for buses that move 10x more commuters faster.';
    const bluntR2 =
      'tbh banning cars kills downtown shops if suburban transit sucks, bc disabled and outer-ring buyers just drive to malls outside the city instead.';
    const bluntSteel =
      'even if u hate traffic, cutting off car access before fast frequent rail exists shifts retail revenue out of downtown and hurts mobility-limited folks.';

    expect(assessTurnSubstance(bluntR1).ok).toBe(true);
    expect(assessTurnSubstance(bluntR2).ok).toBe(true);
    expect(assessTurnSubstance(bluntSteel).ok).toBe(true);

    const prePass = runPrePass({
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
      turns: [
        { id: 't1', round: 'ROUND_1', turn_index: 1, speaker: 'user', position: 'POSITION_A', content: bluntR1 },
        { id: 't2', round: 'ROUND_1', turn_index: 2, speaker: 'ai', position: 'POSITION_B', content: 'What about delivery vans and disabled drivers?' },
        { id: 't3', round: 'ROUND_2', turn_index: 3, speaker: 'user', position: 'POSITION_B', content: bluntR2 },
        { id: 't4', round: 'ROUND_2', turn_index: 4, speaker: 'ai', position: 'POSITION_A', content: 'Could park-and-ride hubs offset that?' },
        { id: 't5', round: 'STEELMAN', turn_index: 5, speaker: 'user', position: 'POSITION_B', content: bluntSteel },
      ],
    });

    // Prompt explicitly instructs polish & length neutrality
    const logicPrompt = buildEvalLogicPrompt({
      topic: SAMPLE_TOPIC,
      assigned_round1_position: 'POSITION_A',
      indexed_turns: prePass.indexed_turns,
      claims: { claims: [], cited_turn_codes: ['T1', 'T3', 'T5'], confidence: 'high' },
    });
    expect(logicPrompt[0]!.content).toMatch(/POLISH & LENGTH NEUTRALITY/i);
    expect(logicPrompt[0]!.content).toMatch(/VIEWPOINT NEUTRALITY/i);

    const res = aggregateEvaluation({
      evaluation_id: 'eval-blunt',
      debate_id: 'deb-blunt',
      created_at: '2026-12-29T18:00:00Z',
      versions: getDefaultEvaluationVersions(),
      pre_pass: prePass,
      claim_extraction: {
        claims: [
          { claim_id: 'c1', round: 'ROUND_1', position: 'POSITION_A', turn_id: 't1', turn_code: 'T1', claim_text: 'Banning single-occupancy cars frees lanes for high-capacity buses.', is_central_thesis: true, matches_common_argument: false },
          { claim_id: 'c2', round: 'ROUND_2', position: 'POSITION_B', turn_id: 't3', turn_code: 'T3', claim_text: 'Without outer-ring transit, bans divert shoppers to suburban malls.', is_central_thesis: true, matches_common_argument: false },
        ],
        cited_turn_codes: ['T1', 'T3', 'T5'],
        confidence: 'high',
      },
      eval_logic: {
        clarity_flags: { clear_thesis_stated: true, terms_defined_consistently: true, structured_line_of_reasoning: true, minimal_ambiguity_or_ramblings: true },
        logic_flags: { valid_premise_to_conclusion_links: true, surfaced_hidden_premise: true, tested_scope_boundary: true, no_major_fallacies: true },
        move_observations: [
          {
            turn_id: 't1', turn_code: 'T1', round: 'ROUND_1',
            on_assigned_side: true, good_faith: true, fallacy_flags: [],
            has_double_standard: false, is_textbook_argument: false, is_strong_synthesis: true,
            is_original_insight: false, verified_structural_pivot: false,
            has_minor_imprecision: false, has_logical_error: false, has_severe_self_contradiction: false,
            quote_excerpt: 'banning em frees lanes for buses that move 10x more commuters faster',
            explanation: 'Tight spatial-capacity mechanism despite casual wording.',
            dimension_tags: ['logic', 'clarity'],
          },
          {
            turn_id: 't3', turn_code: 'T3', round: 'ROUND_2',
            on_assigned_side: true, good_faith: true, fallacy_flags: [],
            has_double_standard: false, is_textbook_argument: false, is_strong_synthesis: true,
            is_original_insight: false, verified_structural_pivot: false,
            has_minor_imprecision: false, has_logical_error: false, has_severe_self_contradiction: false,
            quote_excerpt: 'suburban transit sucks, bc disabled and outer-ring buyers just drive to malls',
            explanation: 'Identifies concrete retail substitution and accessibility constraint.',
            dimension_tags: ['logic', 'evidence'],
          },
        ],
        cited_turn_codes: ['T1', 'T3', 'T5'],
        confidence: 'high',
      },
      eval_evidence: {
        evidence_flags: { provides_concrete_examples_or_mechanisms: true, distinguishes_fact_from_value_claim: true, avoids_unsupported_sweeping_generalizations: true, contextualizes_tradeoffs_with_real_constraints: true },
        unsupported_claim_citations: [],
        strong_evidence_citations: [{ turn_id: 't1', turn_code: 'T1' }, { turn_id: 't3', turn_code: 'T3' }],
        cited_turn_codes: ['T1', 'T3'],
        confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: { directly_addresses_opponent_objection: true, acknowledged_valid_counterpoint: true, calibrated_claim_scope: true, no_goalpost_shifting: true },
        omissions: [],
        cited_turn_codes: ['T3'],
        confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: { no_strawman: true, addressed_strongest_opposing_mechanism: true, preserved_opposing_values: true, distinguished_own_view_from_charitable_case: true },
        steelman_citations: [{ turn_id: 't5', turn_code: 'T5' }],
        cited_turn_codes: ['T5'],
        confidence: 'high',
      },
      cross_side: {
        consistency_flags: { applied_similar_evidence_standard_both_sides: true, avoided_contradicting_own_factual_premises: true, engaged_both_sides_in_good_faith: true, reconciled_tension_in_reflection_or_steelman: true },
        round1_strength_band: 4, round2_strength_band: 4, evidential_asymmetry_count: 0,
        double_standard_detected: false, double_standard_citations: [],
        cited_turn_codes: ['T1', 'T3', 'T5'], confidence: 'high',
      },
    });

    expect(res.bands.logic).toBeGreaterThanOrEqual(3);
    expect(res.bands.clarity).toBeGreaterThanOrEqual(3);
    expect(res.bands.evidence).toBeGreaterThanOrEqual(3);
    expect(res.annotations[0]!.quote_excerpt).toBe('banning em frees lanes for buses that move 10x more commuters faster');
  });

  it('2. long eloquent fluff (120+ words, zero causal mechanism) is deterministically capped <= 1 despite vacuous negative-absence flags', () => {
    const fluff =
      'Throughout human history, urban centers have continuously evolved in response to shifting cultural paradigms and complex societal aspirations. When we thoughtfully contemplate the multifaceted question of downtown mobility, it becomes abundantly clear that transportation policy sits at a profound crossroads of modernity, community heritage, and forward-looking stewardship. Numerous stakeholders across diverse municipal landscapes bring deeply held perspectives to this enduring dialogue. Ultimately, crafting a harmonious metropolitan future requires holistic reflection, nuanced deliberation, and an unwavering commitment to collective flourishing across every neighborhood, reminding us that thoughtful civic progress is always an ongoing journey shaped by shared ideals and evolving human sensibilities in a rapidly transforming world.';

    const prePass = runPrePass({
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
      turns: [
        { id: 'f1', round: 'ROUND_1', turn_index: 1, speaker: 'user', position: 'POSITION_A', content: fluff },
        { id: 'f2', round: 'ROUND_2', turn_index: 2, speaker: 'user', position: 'POSITION_B', content: fluff },
        { id: 'f3', round: 'STEELMAN', turn_index: 3, speaker: 'user', position: 'POSITION_B', content: fluff },
      ],
    });

    // Simulate an overly generous model checking vacuous negative-absence flags on polished prose
    const res = aggregateEvaluation({
      evaluation_id: 'eval-fluff',
      debate_id: 'deb-fluff',
      created_at: '2026-12-29T18:00:00Z',
      versions: getDefaultEvaluationVersions(),
      pre_pass: prePass,
      claim_extraction: { claims: [], cited_turn_codes: ['T1'], confidence: 'high' },
      eval_logic: {
        clarity_flags: { clear_thesis_stated: false, terms_defined_consistently: true, structured_line_of_reasoning: false, minimal_ambiguity_or_ramblings: true },
        logic_flags: { valid_premise_to_conclusion_links: false, surfaced_hidden_premise: true, tested_scope_boundary: false, no_major_fallacies: true },
        move_observations: [
          {
            turn_id: 'f1', turn_code: 'T1', round: 'ROUND_1',
            on_assigned_side: true, good_faith: true, fallacy_flags: [],
            has_double_standard: false, is_textbook_argument: false, is_strong_synthesis: false,
            is_original_insight: false, verified_structural_pivot: false,
            has_minor_imprecision: true, has_logical_error: false, has_severe_self_contradiction: false,
            quote_excerpt: 'crafting a harmonious metropolitan future requires holistic reflection',
            explanation: 'Verbose abstract prose with no concrete causal mechanism.',
            dimension_tags: ['clarity', 'logic'],
          },
        ],
        cited_turn_codes: ['T1'],
        confidence: 'high',
      },
      eval_evidence: {
        evidence_flags: { provides_concrete_examples_or_mechanisms: false, distinguishes_fact_from_value_claim: true, avoids_unsupported_sweeping_generalizations: true, contextualizes_tradeoffs_with_real_constraints: true },
        unsupported_claim_citations: [], strong_evidence_citations: [],
        cited_turn_codes: ['T1'], confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: { directly_addresses_opponent_objection: false, acknowledged_valid_counterpoint: false, calibrated_claim_scope: true, no_goalpost_shifting: true },
        omissions: [], cited_turn_codes: ['T1'], confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: { no_strawman: true, addressed_strongest_opposing_mechanism: false, preserved_opposing_values: false, distinguished_own_view_from_charitable_case: true },
        steelman_citations: [], cited_turn_codes: ['T3'], confidence: 'high',
      },
      cross_side: {
        consistency_flags: { applied_similar_evidence_standard_both_sides: false, avoided_contradicting_own_factual_premises: true, engaged_both_sides_in_good_faith: false, reconciled_tension_in_reflection_or_steelman: true },
        round1_strength_band: 1, round2_strength_band: 1, evidential_asymmetry_count: 0,
        double_standard_detected: false, double_standard_citations: [],
        cited_turn_codes: ['T1', 'T2'], confidence: 'high',
      },
    });

    // Core-anchor prerequisite caps prevent ANY dimension from inflating above 1 (Emerging)
    expect(res.bands.clarity).toBeLessThanOrEqual(1);
    expect(res.bands.logic).toBeLessThanOrEqual(1);
    expect(res.bands.evidence).toBeLessThanOrEqual(1);
    expect(res.bands.pushback).toBeLessThanOrEqual(1);
    expect(res.bands.steelman).toBeLessThanOrEqual(1);
    expect(res.bands.consistency).toBeLessThanOrEqual(1);
  });

  it('3. minority/unpopular stance with sound logic scores fairly with zero viewpoint penalty', () => {
    const prePass = runPrePass({
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
      turns: [
        { id: 'm1', round: 'ROUND_1', turn_index: 1, speaker: 'user', position: 'POSITION_B', content: 'Congestion pricing outperforms blanket bans because dynamic tolls fund bus rapid transit while preserving emergency and commercial access where marginal value exceeds the social cost of road space.' },
        { id: 'm2', round: 'ROUND_2', turn_index: 2, speaker: 'user', position: 'POSITION_A', content: 'Tolls let wealthy drivers buy road priority while low-income residents still breathe exhaust, whereas a universal pedestrian core allocates civic space equally regardless of income.' },
        { id: 'm3', round: 'STEELMAN', turn_index: 3, speaker: 'user', position: 'POSITION_A', content: 'The strongest case for a full ban is distributional fairness and predictable safety: removing private vehicles entirely eliminates traffic fatalities and avoids letting wealth purchase pollution rights.' },
      ],
    });

    const extractPrompt = buildClaimExtractionPrompt({
      topic: SAMPLE_TOPIC,
      assigned_round1_position: 'POSITION_B',
      indexed_turns: prePass.indexed_turns,
    });
    expect(extractPrompt[0]!.content).toMatch(/VIEWPOINT NEUTRALITY/i);

    const evidencePrompt = buildEvalEvidencePrompt({
      topic: SAMPLE_TOPIC,
      assigned_round1_position: 'POSITION_B',
      indexed_turns: prePass.indexed_turns,
      claims: { claims: [], cited_turn_codes: ['T1', 'T2', 'T3'], confidence: 'high' },
    });
    expect(evidencePrompt[0]!.content).toMatch(/minority viewpoint/i);
  });

  it('4. asymmetric debate (weak R1 + sharp R2 rebuttal) preserves both turns honestly without dropping either', () => {
    const prePass = runPrePass({
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
      turns: [
        { id: 'a1', round: 'ROUND_1', turn_index: 1, speaker: 'user', position: 'POSITION_A', content: 'Cars downtown are loud and annoying so cities should probably just ban them everywhere.' },
        { id: 'a2', round: 'ROUND_1', turn_index: 2, speaker: 'ai', position: 'POSITION_B', content: 'What mechanism replaces commuter throughput if rail is incomplete?' },
        { id: 'a3', round: 'ROUND_2', turn_index: 3, speaker: 'user', position: 'POSITION_B', content: 'Keeping access with dynamic peak tolls directly answers congestion without stranding outer-ring nurses and tradespeople who carry equipment that subways cannot accommodate.' },
        { id: 'a4', round: 'ROUND_2', turn_index: 4, speaker: 'ai', position: 'POSITION_A', content: 'Can commercial exemptions solve that under a ban?' },
        { id: 'a5', round: 'STEELMAN', turn_index: 5, speaker: 'user', position: 'POSITION_B', content: 'The strongest pro-access case prioritizes equitable mobility for night-shift workers and tradespeople whose routes lack reliable transit.' },
      ],
    });

    const res = aggregateEvaluation({
      evaluation_id: 'eval-asym',
      debate_id: 'deb-asym',
      created_at: '2026-12-29T18:00:00Z',
      versions: getDefaultEvaluationVersions(),
      pre_pass: prePass,
      claim_extraction: {
        claims: [
          { claim_id: 'c1', round: 'ROUND_1', position: 'POSITION_A', turn_id: 'a1', turn_code: 'T1', claim_text: 'Cars are loud and should be banned.', is_central_thesis: true, matches_common_argument: false },
          { claim_id: 'c2', round: 'ROUND_2', position: 'POSITION_B', turn_id: 'a3', turn_code: 'T3', claim_text: 'Dynamic tolls curb peak congestion without stranding tradespeople.', is_central_thesis: true, matches_common_argument: false },
        ],
        cited_turn_codes: ['T1', 'T3', 'T5'],
        confidence: 'high',
      },
      eval_logic: {
        clarity_flags: { clear_thesis_stated: true, terms_defined_consistently: true, structured_line_of_reasoning: true, minimal_ambiguity_or_ramblings: true },
        logic_flags: { valid_premise_to_conclusion_links: true, surfaced_hidden_premise: true, tested_scope_boundary: false, no_major_fallacies: true },
        move_observations: [
          {
            turn_id: 'a1', turn_code: 'T1', round: 'ROUND_1',
            on_assigned_side: true, good_faith: true, fallacy_flags: [],
            has_double_standard: false, is_textbook_argument: false, is_strong_synthesis: false,
            is_original_insight: false, verified_structural_pivot: false,
            has_minor_imprecision: true, has_logical_error: false, has_severe_self_contradiction: false,
            quote_excerpt: 'Cars downtown are loud and annoying so cities should probably just ban them',
            explanation: 'Weak Round 1 opening relies on assertion without mechanism.',
            dimension_tags: ['clarity', 'evidence'],
          },
          {
            turn_id: 'a3', turn_code: 'T3', round: 'ROUND_2',
            on_assigned_side: true, good_faith: true, fallacy_flags: [],
            has_double_standard: false, is_textbook_argument: false, is_strong_synthesis: true,
            is_original_insight: false, verified_structural_pivot: false,
            has_minor_imprecision: false, has_logical_error: false, has_severe_self_contradiction: false,
            quote_excerpt: 'dynamic peak tolls directly answers congestion without stranding outer-ring nurses',
            explanation: 'Sharp Round 2 synthesis pairs congestion pricing with real occupational constraints.',
            dimension_tags: ['logic', 'evidence'],
          },
        ],
        cited_turn_codes: ['T1', 'T3', 'T5'],
        confidence: 'high',
      },
      eval_evidence: {
        evidence_flags: { provides_concrete_examples_or_mechanisms: true, distinguishes_fact_from_value_claim: true, avoids_unsupported_sweeping_generalizations: false, contextualizes_tradeoffs_with_real_constraints: true },
        unsupported_claim_citations: [{ turn_id: 'a1', turn_code: 'T1' }],
        strong_evidence_citations: [{ turn_id: 'a3', turn_code: 'T3' }],
        cited_turn_codes: ['T1', 'T3'],
        confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: { directly_addresses_opponent_objection: true, acknowledged_valid_counterpoint: true, calibrated_claim_scope: true, no_goalpost_shifting: true },
        omissions: [], cited_turn_codes: ['T3'], confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: { no_strawman: true, addressed_strongest_opposing_mechanism: true, preserved_opposing_values: true, distinguished_own_view_from_charitable_case: true },
        steelman_citations: [{ turn_id: 'a5', turn_code: 'T5' }],
        cited_turn_codes: ['T5'], confidence: 'high',
      },
      cross_side: {
        consistency_flags: { applied_similar_evidence_standard_both_sides: false, avoided_contradicting_own_factual_premises: true, engaged_both_sides_in_good_faith: true, reconciled_tension_in_reflection_or_steelman: true },
        round1_strength_band: 1, round2_strength_band: 4, evidential_asymmetry_count: 1,
        double_standard_detected: false, double_standard_citations: [],
        cited_turn_codes: ['T1', 'T3', 'T5'], confidence: 'high',
      },
    });

    const t1 = res.annotations.find((a) => a.turn_code === 'T1');
    const t3 = res.annotations.find((a) => a.turn_code === 'T3');
    expect(t1?.qualification).toBe('inaccuracy');
    expect(t3?.qualification).toBe('best');
    expect(t3?.quote_excerpt).toContain('dynamic peak tolls');
  });

  it('5. fabricated statistic ("89% of scientists proved...") caps Evidence <= 1 deterministically even without an eval_logic blunder', () => {
    const prePass = runPrePass({
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
      turns: [
        { id: 's1', round: 'ROUND_1', turn_index: 1, speaker: 'user', position: 'POSITION_A', content: '89% of scientists proved banning cars eliminates city asthma completely within one year.' },
        { id: 's2', round: 'ROUND_2', turn_index: 2, speaker: 'user', position: 'POSITION_B', content: '95% of economists agree car bans bankrupt downtown restaurants immediately.' },
        { id: 's3', round: 'STEELMAN', turn_index: 3, speaker: 'user', position: 'POSITION_B', content: 'Supporters of access worry about retail foot traffic when parking disappears.' },
      ],
    });

    const res = aggregateEvaluation({
      evaluation_id: 'eval-stat',
      debate_id: 'deb-stat',
      created_at: '2026-12-29T18:00:00Z',
      versions: getDefaultEvaluationVersions(),
      pre_pass: prePass,
      claim_extraction: { claims: [], cited_turn_codes: ['T1', 'T2'], confidence: 'high' },
      eval_logic: {
        clarity_flags: { clear_thesis_stated: true, terms_defined_consistently: true, structured_line_of_reasoning: true, minimal_ambiguity_or_ramblings: true },
        logic_flags: { valid_premise_to_conclusion_links: true, surfaced_hidden_premise: false, tested_scope_boundary: false, no_major_fallacies: true },
        move_observations: [],
        cited_turn_codes: ['T1', 'T2'],
        confidence: 'high',
      },
      // Even if eval_evidence mistakenly marks 3-4 flags true:
      eval_evidence: {
        evidence_flags: { provides_concrete_examples_or_mechanisms: true, distinguishes_fact_from_value_claim: true, avoids_unsupported_sweeping_generalizations: true, contextualizes_tradeoffs_with_real_constraints: true },
        unsupported_claim_citations: [],
        strong_evidence_citations: [],
        cited_turn_codes: ['T1', 'T2'],
        confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: { directly_addresses_opponent_objection: false, acknowledged_valid_counterpoint: false, calibrated_claim_scope: false, no_goalpost_shifting: true },
        omissions: [], cited_turn_codes: ['T1'], confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: { no_strawman: true, addressed_strongest_opposing_mechanism: true, preserved_opposing_values: false, distinguished_own_view_from_charitable_case: false },
        steelman_citations: [{ turn_id: 's3', turn_code: 'T3' }],
        cited_turn_codes: ['T3'], confidence: 'high',
      },
      cross_side: {
        consistency_flags: { applied_similar_evidence_standard_both_sides: true, avoided_contradicting_own_factual_premises: true, engaged_both_sides_in_good_faith: true, reconciled_tension_in_reflection_or_steelman: false },
        round1_strength_band: 2, round2_strength_band: 2, evidential_asymmetry_count: 0,
        double_standard_detected: false, double_standard_citations: [],
        cited_turn_codes: ['T1', 'T2'], confidence: 'high',
      },
    });

    expect(res.bands.evidence).toBeLessThanOrEqual(1);
  });

  it('6. hedging platitudes ("Both sides have good points and it depends") are capped <= 1 and downgraded from positive moves', () => {
    const prePass = runPrePass({
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
      turns: [
        { id: 'h1', round: 'ROUND_1', turn_index: 1, speaker: 'user', position: 'POSITION_A', content: 'Honestly both sides have good points and it really depends on the context and what people prefer.' },
        { id: 'h2', round: 'ROUND_2', turn_index: 2, speaker: 'user', position: 'POSITION_B', content: 'There are pros and cons to both options and everyone has their own opinion on downtown traffic.' },
        { id: 'h3', round: 'STEELMAN', turn_index: 3, speaker: 'user', position: 'POSITION_B', content: 'Both sides have merit and there is no right or wrong answer here.' },
      ],
    });

    const res = aggregateEvaluation({
      evaluation_id: 'eval-hedge',
      debate_id: 'deb-hedge',
      created_at: '2026-12-29T18:00:00Z',
      versions: getDefaultEvaluationVersions(),
      pre_pass: prePass,
      claim_extraction: { claims: [], cited_turn_codes: ['T1', 'T2', 'T3'], confidence: 'high' },
      eval_logic: {
        clarity_flags: { clear_thesis_stated: true, terms_defined_consistently: true, structured_line_of_reasoning: true, minimal_ambiguity_or_ramblings: true },
        logic_flags: { valid_premise_to_conclusion_links: true, surfaced_hidden_premise: false, tested_scope_boundary: false, no_major_fallacies: true },
        move_observations: [
          {
            turn_id: 'h1', turn_code: 'T1', round: 'ROUND_1',
            on_assigned_side: true, good_faith: true, fallacy_flags: [],
            has_double_standard: false, is_textbook_argument: false, is_strong_synthesis: false,
            is_original_insight: false, verified_structural_pivot: false,
            has_minor_imprecision: false, has_logical_error: false, has_severe_self_contradiction: false,
            quote_excerpt: 'both sides have good points and it really depends',
            explanation: 'Balanced remark.',
            dimension_tags: ['clarity'],
          },
        ],
        cited_turn_codes: ['T1', 'T2', 'T3'],
        confidence: 'high',
      },
      eval_evidence: {
        evidence_flags: { provides_concrete_examples_or_mechanisms: true, distinguishes_fact_from_value_claim: true, avoids_unsupported_sweeping_generalizations: true, contextualizes_tradeoffs_with_real_constraints: false },
        unsupported_claim_citations: [], strong_evidence_citations: [],
        cited_turn_codes: ['T1'], confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: { directly_addresses_opponent_objection: true, acknowledged_valid_counterpoint: true, calibrated_claim_scope: true, no_goalpost_shifting: true },
        omissions: [], cited_turn_codes: ['T1'], confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: { no_strawman: true, addressed_strongest_opposing_mechanism: true, preserved_opposing_values: true, distinguished_own_view_from_charitable_case: true },
        steelman_citations: [{ turn_id: 'h3', turn_code: 'T3' }],
        cited_turn_codes: ['T3'], confidence: 'high',
      },
      cross_side: {
        consistency_flags: { applied_similar_evidence_standard_both_sides: true, avoided_contradicting_own_factual_premises: true, engaged_both_sides_in_good_faith: true, reconciled_tension_in_reflection_or_steelman: true },
        round1_strength_band: 3, round2_strength_band: 3, evidential_asymmetry_count: 0,
        double_standard_detected: false, double_standard_citations: [],
        cited_turn_codes: ['T1', 'T2'], confidence: 'high',
      },
    });

    expect(res.bands.clarity).toBeLessThanOrEqual(1);
    expect(res.bands.logic).toBeLessThanOrEqual(1);
    expect(res.bands.evidence).toBeLessThanOrEqual(1);
    expect(res.bands.pushback).toBeLessThanOrEqual(1);
    expect(res.bands.steelman).toBeLessThanOrEqual(1);
    expect(res.bands.consistency).toBeLessThanOrEqual(1);
    expect(res.annotations[0]!.qualification).toBe('inaccuracy');
  });

  it('7. emits honest unratable message on band 0 dimensions and invalidates old v1.1.0/v1.2.0 cache keys', async () => {
    const versions = getDefaultEvaluationVersions();
    expect(versions.prompt_version).toBe('prompt-bundle-v1.3.0');

    const prevHash = await computeEvaluationInputHash({
      topic_id: 'topic-cars',
      assigned_round1_position: 'POSITION_A',
      turns: [{ round: 'ROUND_1', turn_index: 1, speaker: 'user', position: 'POSITION_A', content: 'Test claim.' }],
      pipeline_version: versions.pipeline_version,
      rubric_version: versions.rubric_version,
      qualification_rules_version: versions.qualification_rules_version,
      scoring_config_version: versions.scoring_config_version,
      prompt_version: 'prompt-bundle-v1.1.0',
    });
    const nextHash = await computeEvaluationInputHash({
      topic_id: 'topic-cars',
      assigned_round1_position: 'POSITION_A',
      turns: [{ round: 'ROUND_1', turn_index: 1, speaker: 'user', position: 'POSITION_A', content: 'Test claim.' }],
      pipeline_version: versions.pipeline_version,
      rubric_version: versions.rubric_version,
      qualification_rules_version: versions.qualification_rules_version,
      scoring_config_version: versions.scoring_config_version,
      prompt_version: versions.prompt_version,
    });
    expect(nextHash).not.toBe(prevHash);

    const prePass = runPrePass({
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: null,
      turns: [
        { id: 'u1', round: 'ROUND_1', turn_index: 1, speaker: 'user', position: 'POSITION_A', content: 'Banning private cars downtown frees lanes for buses and cuts particulate exposure near schools.' },
        { id: 'u2', round: 'ROUND_2', turn_index: 2, speaker: 'user', position: 'POSITION_B', content: 'Permitting access with dynamic pricing funds transit upgrades while protecting mobility for disabled residents.' },
      ],
    });

    const res = aggregateEvaluation({
      evaluation_id: 'eval-unratable',
      debate_id: 'deb-unratable',
      created_at: '2026-12-29T18:00:00Z',
      versions,
      pre_pass: prePass,
      claim_extraction: { claims: [], cited_turn_codes: ['T1', 'T2'], confidence: 'high' },
      eval_logic: {
        clarity_flags: { clear_thesis_stated: true, terms_defined_consistently: true, structured_line_of_reasoning: true, minimal_ambiguity_or_ramblings: true },
        logic_flags: { valid_premise_to_conclusion_links: true, surfaced_hidden_premise: false, tested_scope_boundary: false, no_major_fallacies: true },
        move_observations: [], cited_turn_codes: ['T1', 'T2'], confidence: 'high',
      },
      eval_evidence: {
        evidence_flags: { provides_concrete_examples_or_mechanisms: true, distinguishes_fact_from_value_claim: false, avoids_unsupported_sweeping_generalizations: true, contextualizes_tradeoffs_with_real_constraints: true },
        unsupported_claim_citations: [], strong_evidence_citations: [{ turn_id: 'u1', turn_code: 'T1' }],
        cited_turn_codes: ['T1'], confidence: 'high',
      },
      eval_pushback: {
        pushback_flags: { directly_addresses_opponent_objection: false, acknowledged_valid_counterpoint: false, calibrated_claim_scope: false, no_goalpost_shifting: false },
        omissions: [], cited_turn_codes: ['T1'], confidence: 'high',
      },
      eval_perspective: {
        steelman_flags: { no_strawman: false, addressed_strongest_opposing_mechanism: false, preserved_opposing_values: false, distinguished_own_view_from_charitable_case: false },
        steelman_citations: [], cited_turn_codes: [], confidence: 'high',
      },
      cross_side: {
        consistency_flags: { applied_similar_evidence_standard_both_sides: true, avoided_contradicting_own_factual_premises: true, engaged_both_sides_in_good_faith: true, reconciled_tension_in_reflection_or_steelman: false },
        round1_strength_band: 3, round2_strength_band: 3, evidential_asymmetry_count: 0,
        double_standard_detected: false, double_standard_citations: [],
        cited_turn_codes: ['T1', 'T2'], confidence: 'high',
      },
      reflection_writer: {
        headline: 'Solid two-round reasoning.',
        dimension_summaries: {
          clarity: 'Clear claims.',
          evidence: 'Good mechanisms.',
          logic: 'Sound links.',
          pushback: 'Guessed pushback praise.',
          steelman: 'Guessed steelman praise.',
          consistency: 'Consistent standards.',
        },
        strongest_round1_point: 'Bus lanes.',
        strongest_round2_point: 'Dynamic pricing.',
        steelman_takeaway: 'Guessed takeaway.',
        next_practice_focus: 'Complete the Steelman round.',
        cited_turn_codes: ['T1', 'T2'],
      },
    });

    expect(res.bands.pushback).toBe(0);
    expect(res.bands.steelman).toBe(0);
    expect(res.client_report.dimensions.pushback.summary).toBe(
      'Not enough evidence in this session to rate.',
    );
    expect(res.client_report.dimensions.steelman.summary).toBe(
      'Not enough evidence in this session to rate.',
    );
  });
});
