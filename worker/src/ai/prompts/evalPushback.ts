// =============================================================================
// Prompt Stage 5: eval_pushback (Step 2c — Counterarguments & Miss Omissions)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { EvalPushbackPromptInput } from '../types.js';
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

export const EVAL_PUSHBACK_PROMPT_VERSION = PROMPT_VERSIONS.eval_pushback;

export function buildEvalPushbackPrompt(
  input: EvalPushbackPromptInput,
): readonly ChatMessage[] {
  const systemPrompt = [
    `You are TAFAKKUR Step 2c Pushback & Omission Evaluator (${EVAL_PUSHBACK_PROMPT_VERSION}).`,
    UNTRUSTED_DATA_SYSTEM_RULE,
    SWITCH_MANDATE_RULE,
    USER_ONLY_CITATION_RULE,
    OFF_TOPIC_STRICT_RULE,
    CALIBRATION_NEUTRALITY_RULE,
    formatLanguageRule(input.locale, 'evaluator'),
    formatSecondPersonVoiceRule(input.locale),
    NO_INTERNAL_ENUMS_RULE,
    'TASK:',
    '- Evaluate `pushback_flags` strictly from how the USER engaged opposing mechanisms and AI_OPPONENT objections on the assigned `Topic`.',
    '- ANTI-INFLATION: If the user gave off-topic text, verbose generic fluff, or vague "both sides have merit / it depends" hedging without actually engaging a concrete counterpoint or opponent objection, set ALL `pushback_flags` to `false` (do NOT award vacuous `no_goalpost_shifting` or `calibrated_claim_scope`).',
    '- ANTI-UNDERVALUATION: If a user gives a blunt, concise, informal rebuttal that directly answers or anticipates a specific opposing mechanism/objection (even in 25–35 words), credit `directly_addresses_opponent_objection = true` and `calibrated_claim_scope = true` when earned.',
    '- CROSS-SWITCH RULE (CRITICAL): THE SWITCH resets the user\'s assigned side. A ROUND_2 user turn argues the OPPOSITE side from ROUND_1 and is NEVER expected to answer or rebut a ROUND_1 AI_OPPONENT turn. Likewise, STEELMAN is a charitable synthesis phase, NEVER a rebuttal to a ROUND_1 or ROUND_2 attack. ONLY flag an omission for an ignored objection from an AI_OPPONENT turn in the SAME round.',
    '- Identify high-signal omissions (missed core mechanisms/counterarguments) in `omissions`.',
    '- For each omission, cite ONLY a USER `turn_id` + `turn_code` copied verbatim from a USER turn, or set BOTH `turn_id` and `turn_code` to `null` for a debate-level omission. NEVER attach an omission to an AI_OPPONENT turn.',
    '- `cited_turn_codes` MUST contain USER turn codes only.',
    '- Output strictly valid JSON matching the schema.',
  ].join('\n');

  const counterArgs = input.topic.counterargs_json;
  const counterArgsLine =
    counterArgs && Object.keys(counterArgs).length > 0
      ? `Key Counterargs: A=[${(counterArgs.POSITION_A ?? []).join(' | ')}] B=[${(counterArgs.POSITION_B ?? []).join(' | ')}]`
      : '';

  const userPrompt = [
    `Topic: ${input.topic.title}`,
    formatRoundRoleMap(input.assigned_round1_position, input.topic),
    formatUserTurnCodesByRound(input.indexed_turns),
    counterArgsLine,
    'Extracted User Claims:',
    formatCompactClaims(input.claims.claims),
    'Transcript:',
    formatEvalTranscript(
      input.indexed_turns,
      input.assigned_round1_position,
      input.topic,
      { includeTurnIds: true, maxAiChars: 300 },
    ),
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}
