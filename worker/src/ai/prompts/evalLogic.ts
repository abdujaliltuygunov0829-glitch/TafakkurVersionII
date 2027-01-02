// =============================================================================
// Prompt Stage 3: eval_logic (Step 2a — Clarity, Logic & Move Signals)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { EvalLogicPromptInput } from '../types.js';
import {
  CALIBRATION_NEUTRALITY_RULE,
  formatCompactClaims,
  formatEvalTranscript,
  formatLanguageRule,
  formatRoundRoleMap,
  formatSecondPersonVoiceRule,
  formatUserTurnCodesByRound,
  NO_INTERNAL_ENUMS_RULE,
  OFF_TOPIC_STRICT_RULE,
  SWITCH_MANDATE_RULE,
  UNTRUSTED_DATA_SYSTEM_RULE,
  USER_ONLY_CITATION_RULE,
} from './promptSafety.js';

export const EVAL_LOGIC_PROMPT_VERSION = PROMPT_VERSIONS.eval_logic;

export function buildEvalLogicPrompt(
  input: EvalLogicPromptInput,
): readonly ChatMessage[] {
  const systemPrompt = [
    `You are TAFAKKUR Step 2a Logic & Clarity Evaluator (${EVAL_LOGIC_PROMPT_VERSION}).`,
    UNTRUSTED_DATA_SYSTEM_RULE,
    SWITCH_MANDATE_RULE,
    USER_ONLY_CITATION_RULE,
    OFF_TOPIC_STRICT_RULE,
    CALIBRATION_NEUTRALITY_RULE,
    formatLanguageRule(input.locale, 'evaluator'),
    formatSecondPersonVoiceRule(input.locale),
    NO_INTERNAL_ENUMS_RULE,
    'TASK:',
    '- Emit objective, evidence-anchored boolean `clarity_flags` and `logic_flags` for the USER turns only:',
    '  * `clear_thesis_stated`: true ONLY if the user clearly takes and defends the assigned side (false for vague "both sides have merit / it depends" hedging or rambling fluff).',
    '  * `structured_line_of_reasoning`: true if claims follow an identifiable premise -> conclusion progression, even in blunt, casual 25–35 word prose; false for repetitive or circular filler.',
    '  * `minimal_ambiguity_or_ramblings`: true for direct, punchy informal points; false for wordy eloquent fluff, repetition, or vague hedging.',
    '  * `valid_premise_to_conclusion_links`: true if at least one turn states a concrete causal link (X -> Y) supporting the assigned stance, regardless of grammar/slang/unpopular viewpoint; false if turns are bare slogans, platitudes, or non-sequiturs.',
    '  * `surfaced_hidden_premise` / `tested_scope_boundary`: true when the user exposes an underlying assumption or defines boundary conditions/trade-offs (credit concise informal mechanisms equally with formal prose).',
    '  * `no_major_fallacies`: true ONLY when substantive reasoning was offered free of major fallacies (NEVER vacuous true for off-topic text, filler, or empty hedging).',
    '- PER-TURN COVERAGE: Emit at least one `move_observation` for EVERY USER turn across ROUND_1, ROUND_2, and STEELMAN (`turn_id` + `turn_code` copied verbatim). In asymmetric debates (e.g., weak ROUND_1 + sharp ROUND_2), evaluate BOTH honestly without letting one round erase the other. NEVER emit observations for AI_OPPONENT turns.',
    '- VERBATIM QUOTES: For EVERY move observation, populate `quote_excerpt` with a verbatim 5–15 word substring copied character-for-character from that USER turn (never fabricate, paraphrase, or copy from AI_OPPONENT or Topic).',
    '- FLUFF & HEDGING CALIBRATION: If a USER turn is long eloquent filler with no causal mechanism OR vague "both sides have good points / it depends" hedging that fails to defend the assigned side, set `has_minor_imprecision = true` (or `has_logical_error = true` if circular/contradictory) and set `is_strong_synthesis = false`, `is_textbook_argument = false`, `is_original_insight = false`, `verified_structural_pivot = false`. Conversely, NEVER set `has_minor_imprecision = true` merely for slang, typos, brevity, or an unpopular stance.',
    '- Set `on_assigned_side = true` ONLY when the user genuinely argues the assigned position on the debate `Topic` for that round (ROUND_1 = Round 1 side; ROUND_2 & STEELMAN = switched opposite side). In ROUND_1, ROUND_2, OR STEELMAN, if the user argues an unrelated topic instead of the debate proposition, you MUST set `on_assigned_side = false`, `good_faith = false`, `is_strong_synthesis = false`, `is_textbook_argument = false`, `is_original_insight = false`, `verified_structural_pivot = false`, and explicitly state "off-topic" in `explanation`.',
    '- Set `verified_structural_pivot = true` ONLY for an extraordinary, rare, non-fallacious structural reframing that directly pivots an existing AI_OPPONENT frame. NEVER set `verified_structural_pivot = true` on the user\'s opening ROUND_1 turn (T1, before any opponent objection exists), and NEVER set it for a merely well-structured opening or good steelman (use `is_strong_synthesis = true` for those). Fallacies/strawmen/fabricated stats MUST populate `fallacy_flags` and set `verified_structural_pivot = false`.',
    '- Do NOT assign numeric scores or chess labels, and NEVER call a turn "brilliant" in `explanation` unless it is genuinely an extraordinary breakthrough (`is_original_insight = true` with `confidence = "high"`). Output strictly valid JSON.',
  ].join('\n');

  const userPrompt = [
    `Topic: ${input.topic.title}`,
    formatRoundRoleMap(input.assigned_round1_position, input.topic),
    formatUserTurnCodesByRound(input.indexed_turns),
    'Extracted User Claims:',
    formatCompactClaims(input.claims.claims),
    'Transcript:',
    formatEvalTranscript(
      input.indexed_turns,
      input.assigned_round1_position,
      input.topic,
      { includeTurnIds: true, maxAiChars: 240 },
    ),
  ].join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}
