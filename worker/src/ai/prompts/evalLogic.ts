// =============================================================================
// Prompt Stage 3: eval_logic (Step 2a — Clarity, Logic & Move Signals)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { EvalLogicPromptInput } from '../types.js';
import {
  formatCompactClaims,
  formatEvalTranscript,
  formatRoundRoleMap,
  formatUserTurnCodesByRound,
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
    'TASK:',
    '- Emit objective boolean `clarity_flags` and `logic_flags` for the USER turns only.',
    '- Emit `move_observations` strictly for USER turns (`turn_id` + `turn_code` copied verbatim). NEVER emit observations for AI_OPPONENT turns.',
    '- For EVERY move observation citing a USER turn, populate `quote_excerpt` with a concise verbatim 5–15 word substring copied directly from that USER turn (never fabricate or paraphrase a quote; leave `null` only if the turn is too short).',
    '- Set `on_assigned_side = true` whenever the user argues the position listed in `MUST_ARGUE` / `TASK` for that round (ROUND_1 = Round 1 side; ROUND_2 & STEELMAN = switched opposite side). For STEELMAN turns, if the user argues an unrelated topic instead of charitably strengthening the opposing stance on the assigned proposition (`Topic`), you MUST set `on_assigned_side = false` and MUST NOT set `is_strong_synthesis = true` or award positive move credit.',
    '- Set `verified_structural_pivot = true` ONLY for an extraordinary, rare, non-fallacious structural reframing that directly pivots an existing AI_OPPONENT frame. NEVER set `verified_structural_pivot = true` on the user\'s opening ROUND_1 turn (T1, before any opponent objection exists), and NEVER set it for a merely well-structured opening or good steelman (use `is_strong_synthesis = true` for those). Fallacies/strawmen/fabricated stats MUST populate `fallacy_flags` and set `verified_structural_pivot = false`.',
    '- Do NOT assign numeric scores or chess labels. Output strictly valid JSON.',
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
