// =============================================================================
// Prompt Stage 2: claim_extraction (Step 1)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { ClaimExtractionPromptInput } from '../types.js';
import {
  CALIBRATION_NEUTRALITY_RULE,
  formatEvalTranscript,
  formatLanguageRule,
  formatRoundRoleMap,
  formatUserTurnCodesByRound,
  OFF_TOPIC_STRICT_RULE,
  UNTRUSTED_DATA_SYSTEM_RULE,
  USER_ONLY_CITATION_RULE,
} from './promptSafety.js';

export const CLAIM_EXTRACTION_PROMPT_VERSION = PROMPT_VERSIONS.claim_extraction;

export function buildClaimExtractionPrompt(
  input: ClaimExtractionPromptInput,
): readonly ChatMessage[] {
  const systemPrompt = [
    `You are TAFAKKUR Step 1 Claim Extractor (${CLAIM_EXTRACTION_PROMPT_VERSION}).`,
    UNTRUSTED_DATA_SYSTEM_RULE,
    USER_ONLY_CITATION_RULE,
    OFF_TOPIC_STRICT_RULE,
    CALIBRATION_NEUTRALITY_RULE,
    formatLanguageRule(input.locale, 'evaluator'),
    'TASK:',
    '- Inspect EVERY USER turn across ROUND_1, ROUND_2, and STEELMAN verbatim (never skip a substantive turn or let a weak round erase a sharp round). Ignore AI_OPPONENT turns.',
    '- For each substantive USER turn, extract 1–3 atomic claims capturing the exact thesis, causal link (X -> Y), direct rebuttal, trade-off/counterargument, or cited mechanism strictly from the USER text — regardless of typos, slang, lowercase, or brevity.',
    '- Do NOT invent claims for pure filler, off-topic chatter, or empty "both sides have merit / it depends" platitudes that advance no concrete claim on the assigned side.',
    '- Every claim MUST include exact `turn_id` and `turn_code` copied verbatim from a USER turn in the transcript, plus `round` (ROUND_1|ROUND_2|STEELMAN) and `position` (POSITION_A|POSITION_B).',
    '- Set `matches_common_argument` = true only if the claim matches a listed common argument for that position.',
    '- Output strictly valid JSON matching the schema (`claims`, `cited_turn_codes`, `confidence`).',
  ].join('\n');

  const commonArgs = input.topic.common_args_json;
  const commonArgsLine =
    commonArgs && Object.keys(commonArgs).length > 0
      ? `Common Args: A=[${(commonArgs.POSITION_A ?? []).join(' | ')}] B=[${(commonArgs.POSITION_B ?? []).join(' | ')}]`
      : '';

  const userPrompt = [
    `Topic: ${input.topic.title}`,
    formatRoundRoleMap(input.assigned_round1_position, input.topic),
    formatUserTurnCodesByRound(input.indexed_turns),
    commonArgsLine,
    'Transcript:',
    formatEvalTranscript(
      input.indexed_turns,
      input.assigned_round1_position,
      input.topic,
      { includeTurnIds: true, maxAiChars: 180 },
    ),
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}
