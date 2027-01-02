// =============================================================================
// Prompt Stage 7: cross_side (Step 3 — Round 1 vs Round 2 Consistency & Double Standards)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { CrossSidePromptInput } from '../types.js';
import {
  CALIBRATION_NEUTRALITY_RULE,
  formatCompactClaims,
  formatEvalTranscript,
  formatLanguageRule,
  formatRoundRoleMap,
  formatUserTurnCodesByRound,
  OFF_TOPIC_STRICT_RULE,
  SWITCH_MANDATE_RULE,
  UNTRUSTED_DATA_SYSTEM_RULE,
  USER_ONLY_CITATION_RULE,
} from './promptSafety.js';

export const CROSS_SIDE_PROMPT_VERSION = PROMPT_VERSIONS.cross_side;

export function buildCrossSidePrompt(
  input: CrossSidePromptInput,
): readonly ChatMessage[] {
  const systemPrompt = [
    `You are TAFAKKUR Step 3 Cross-Side Consistency Evaluator (${CROSS_SIDE_PROMPT_VERSION}).`,
    UNTRUSTED_DATA_SYSTEM_RULE,
    SWITCH_MANDATE_RULE,
    USER_ONLY_CITATION_RULE,
    OFF_TOPIC_STRICT_RULE,
    CALIBRATION_NEUTRALITY_RULE,
    formatLanguageRule(input.locale, 'evaluator'),
    'TASK:',
    '- Compare the USER\'s ROUND_1 turns against their ROUND_2 (post-switch) turns on the assigned `Topic`. Score `round1_strength_band` (0–4) and `round2_strength_band` (0–4) independently and honestly so asymmetric debates (e.g., weak R1 + sharp R2) are captured accurately.',
    '- If the user turns are off-topic, empty fluff, or "both sides have merit" hedging without real mechanisms, set ALL `consistency_flags` to `false`, `round1_strength_band <= 1`, and `round2_strength_band <= 1` (0 if off-topic).',
    '- Arguing opposite conclusions in ROUND_1 vs ROUND_2 is REQUIRED by THE SWITCH and is NEVER a contradiction or double standard by itself.',
    '- Set `double_standard_detected = true` ONLY when the user applies conflicting principles, rules, or evidentiary standards across ROUND_1 and ROUND_2 (e.g., demanding strict causal proof in R1, then demanding presumed liability without proof in R2).',
    '- Whenever `double_standard_detected = true`, cite ONLY the exact offending USER `turn_id` and `turn_code`(s) in `double_standard_citations`.',
    '- Output strictly valid JSON matching the schema.',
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
      { includeTurnIds: true, maxAiChars: 180 },
    ),
  ].join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}
