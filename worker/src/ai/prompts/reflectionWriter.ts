// =============================================================================
// Prompt Stage 8: reflection_writer (Step 5 — Qualitative Reflection Cards)
// HARD RULE: Cannot alter pre-computed bands, qualifications, or XP, and cannot
// invent unstated claims. Honors round_exit_reasons honestly and cites USER turns only.
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import {
  getSkillBandLabel,
  QUALIFICATION_METADATA,
  SKILL_DIMENSIONS,
} from '../../../../shared/types/domain.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { ReflectionWriterPromptInput } from '../types.js';
import {
  CALIBRATION_NEUTRALITY_RULE,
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

export const REFLECTION_WRITER_PROMPT_VERSION =
  PROMPT_VERSIONS.reflection_writer;

export function buildReflectionWriterPrompt(
  input: ReflectionWriterPromptInput,
): readonly ChatMessage[] {
  const bandSummary = SKILL_DIMENSIONS.map(
    (d) => `${d}=${input.bands[d]}/4(${getSkillBandLabel(input.bands[d])})`,
  ).join(', ');

  const annotationLines =
    input.annotations.length > 0
      ? input.annotations
          .map(
            (a) =>
              `- [${QUALIFICATION_METADATA[a.qualification].symbol} ${a.qualification}] ${a.round} ${a.turn_code ?? 'round-level'}${a.quote_excerpt ? ` "${a.quote_excerpt}"` : ''}: ${a.explanation}`,
          )
          .join('\n')
      : '(none)';

  const exitSummary = `ROUND_1=${input.round_exit_reasons.ROUND_1 ?? 'user_normal'}, ROUND_2=${input.round_exit_reasons.ROUND_2 ?? 'user_normal'}, STEELMAN=${input.round_exit_reasons.STEELMAN ?? 'user_normal'}`;
  const earlyExitRounds = (
    ['ROUND_1', 'ROUND_2', 'STEELMAN'] as const
  ).filter((r) => input.round_exit_reasons[r] === 'user_early_after_warning');
  const earlyExitLine =
    earlyExitRounds.length > 0
      ? `Early Exits (user_early_after_warning): [${earlyExitRounds.join(', ')}] — Mention this early exit AT MOST ONCE in the entire response (prefer \`next_practice_focus\` only; NEVER repeat or copy-paste the early-exit phrase across \`headline\` and multiple summary fields, and never fabricate critiques for unsubmitted ground).`
      : 'Early Exits: NONE (all rounds completed normally — NEVER mention early or premature exits anywhere in your prose).';

  const systemPrompt = [
    `You are TAFAKKUR Step 5 Reflection Writer (${REFLECTION_WRITER_PROMPT_VERSION}).`,
    UNTRUSTED_DATA_SYSTEM_RULE,
    SWITCH_MANDATE_RULE,
    USER_ONLY_CITATION_RULE,
    OFF_TOPIC_STRICT_RULE,
    CALIBRATION_NEUTRALITY_RULE,
    formatLanguageRule(input.locale, 'reflection'),
    formatSecondPersonVoiceRule(input.locale),
    NO_INTERNAL_ENUMS_RULE,
    'HARD RULES:',
    '1. NEVER use "YOU WON" or winner/loser framing.',
    '2. You CANNOT change the locked 0..4 skill bands, qualifications, or XP. Each `dimension_summaries[dim]` MUST match its locked band honestly: if a dimension is 0/4 (Unaddressed), write "Not enough evidence in this session to rate."; if a round was fluff/hedging/weak, say so plainly instead of inventing praise. NEVER prefix `dimension_summaries[dim]` with the tier label or numeric score (e.g., do NOT write "Exemplary 4/4:" or "Sharp 3/4:" — the UI already displays the tier badge and score).',
    '3. Cite ONLY USER turn codes and ground every credited strength in what YOU (the debater) actually wrote (prefer referencing real phrases). NEVER credit or praise AI_OPPONENT turns as user arguments, and NEVER quote the Topic title or AI turns as if the debater said them. NEVER call a move "brilliant" in prose unless its locked qualification in `Locked Annotations` is actually `brilliant` (`!!`).',
    '4. `strongest_round1_point` MUST highlight a grounded on-topic USER turn from ROUND_1 only; `strongest_round2_point` MUST highlight a grounded on-topic USER turn from ROUND_2 only; `steelman_takeaway` covers the STEELMAN round. In asymmetric debates (weak R1 + sharp R2), state honestly that R1 was thin/weak while crediting R2 specifically. If a round lacked an on-topic substantive argument (or scored 0/blunder off-topic), write "Not enough on-topic argument provided to evaluate." instead of inventing filler praise.',
    '5. ONLY mention an early exit if a round\'s exit reason is `user_early_after_warning`. Never claim an early exit for `normal` or `user_completed` rounds.',
    '6. Keep every field crisp (1-2 sentences). Output strictly valid JSON matching the schema.',
  ].join('\n');

  const userPrompt = [
    `Topic: ${input.topic.title}`,
    formatRoundRoleMap(input.assigned_round1_position, input.topic),
    formatUserTurnCodesByRound(input.pre_pass.indexed_turns),
    `Round Exit Reasons: ${exitSummary}`,
    earlyExitLine,
    `Locked Bands: ${bandSummary}`,
    `Double Standard: detected=${input.cross_side.double_standard_detected}, turns=[${input.cross_side.double_standard_citations.map((c) => c.turn_code).join(', ')}]`,
    'Locked Annotations:',
    annotationLines,
    'User Transcript (AI turns condensed for context):',
    formatEvalTranscript(
      input.pre_pass.indexed_turns,
      input.assigned_round1_position,
      input.topic,
      { includeTurnIds: false, maxAiChars: 140 },
    ),
  ].join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}
