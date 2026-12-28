// =============================================================================
// Prompt Stage 6: eval_perspective (Step 2d — Perspective-Taking & Steelman)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { EvalPerspectivePromptInput } from '../types.js';
import {
  formatCompactClaims,
  formatEvalTranscript,
  formatRoundRoleMap,
  formatUserTurnCodesByRound,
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
    'TASK:',
    '- Evaluate `steelman_flags` strictly from the USER\'s STEELMAN round (where the user MUST charitably build the strongest version of the switched position opposing their Round 1 side on the assigned `Topic`). If the user\'s STEELMAN turn argues an unrelated topic instead of the opposing stance on the assigned proposition, set ALL `steelman_flags` to `false`.',
    '- Distinguish genuine, distortion-free strengthening of that opposing case from strawmen or backhanded dismissals.',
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
