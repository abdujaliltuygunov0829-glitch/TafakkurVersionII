// =============================================================================
// Prompt Stage 6: eval_perspective (Step 2d — Perspective-Taking & Steelman)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { EvalPerspectivePromptInput } from '../types.js';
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

export const EVAL_PERSPECTIVE_PROMPT_VERSION = PROMPT_VERSIONS.eval_perspective;

export function buildEvalPerspectivePrompt(
  input: EvalPerspectivePromptInput,
): readonly ChatMessage[] {
  const systemPrompt = [
    `You are TAFAKKUR Step 2d Perspective & Steelman Evaluator (${EVAL_PERSPECTIVE_PROMPT_VERSION}).`,
    UNTRUSTED_DATA_SYSTEM_RULE,
    SWITCH_MANDATE_RULE,
    USER_ONLY_CITATION_RULE,
    OFF_TOPIC_STRICT_RULE,
    CALIBRATION_NEUTRALITY_RULE,
    formatLanguageRule(input.locale, 'evaluator'),
    'TASK:',
    '- Evaluate `steelman_flags` strictly from the USER\'s STEELMAN round (where the user MUST charitably build the strongest version of the switched position opposing their Round 1 side on the assigned `Topic`).',
    '- ANTI-INFLATION: If the user\'s STEELMAN turn is off-topic, a strawman/caricature, verbose fluff, or empty "both sides have valid points / it depends" hedging that never articulates a concrete opposing mechanism or value, set ALL `steelman_flags` to `false` (do NOT award vacuous `no_strawman`).',
    '- ANTI-UNDERVALUATION: Reward genuine articulation of the strongest opposing mechanism and underlying values EVEN IF written concisely or in casual/informal language.',
    '- Cite ONLY USER `turn_id` and `turn_code` values copied verbatim from USER turns in `steelman_citations` and `cited_turn_codes`.',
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
      { includeTurnIds: true, maxAiChars: 200 },
    ),
  ].join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}
