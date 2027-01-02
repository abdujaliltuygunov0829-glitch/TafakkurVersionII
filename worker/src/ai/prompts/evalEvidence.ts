// =============================================================================
// Prompt Stage 4: eval_evidence (Step 2b — Evidence Handling)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { EvalEvidencePromptInput } from '../types.js';
import {
  CALIBRATION_NEUTRALITY_RULE,
  formatCompactClaims,
  formatEvalTranscript,
  formatLanguageRule,
  formatRoundRoleMap,
  formatUserTurnCodesByRound,
  OFF_TOPIC_STRICT_RULE,
  UNTRUSTED_DATA_SYSTEM_RULE,
  USER_ONLY_CITATION_RULE,
} from './promptSafety.js';

export const EVAL_EVIDENCE_PROMPT_VERSION = PROMPT_VERSIONS.eval_evidence;

export function buildEvalEvidencePrompt(
  input: EvalEvidencePromptInput,
): readonly ChatMessage[] {
  const r1Pos = input.assigned_round1_position ?? 'POSITION_A';

  const systemPrompt = [
    `You are TAFAKKUR Step 2b Evidence Evaluator (${EVAL_EVIDENCE_PROMPT_VERSION}).`,
    UNTRUSTED_DATA_SYSTEM_RULE,
    USER_ONLY_CITATION_RULE,
    OFF_TOPIC_STRICT_RULE,
    CALIBRATION_NEUTRALITY_RULE,
    formatLanguageRule(input.locale, 'evaluator'),
    'TASK:',
    '- Evaluate `evidence_flags` strictly from what the USER actually wrote on the assigned `Topic`. If the user turns are off-topic, pure hedging ("both sides have points"), or eloquent fluff with no concrete examples/mechanisms, set ALL `evidence_flags` to `false`.',
    '- MECHANISM vs FLUFF CALIBRATION: Credit concrete real-world mechanisms, institutional incentives, or grounded operational examples (`provides_concrete_examples_or_mechanisms = true`, `contextualizes_tradeoffs_with_real_constraints = true`) EVEN WHEN stated concisely or informally in 25–35 words. Conversely, bare slogans, verbose abstract generalities, or hollow analogies without concrete mechanisms must set `provides_concrete_examples_or_mechanisms = false` and `contextualizes_tradeoffs_with_real_constraints = false`.',
    '- 4/4 EVIDENCE BAR (`uses_specific_facts_or_cases_accurately`): Concrete operational or classroom examples without specific real-world cases, verifiable facts, historical precedents, or empirical studies should earn `provides_concrete_examples_or_mechanisms = true` (~3/4 Sharp) while setting `uses_specific_facts_or_cases_accurately = false`. Reserve `uses_specific_facts_or_cases_accurately = true` (4/4 Exemplary) for arguments backed by specific real-world cases, verifiable facts/studies, or genuinely rigorous evidentiary framing.',
    '- FABRICATED / SWEEPING STATISTICS RULE: Inspect EVERY user turn for fabricated or unsupported statistics (e.g. "89% of scientists proved...", "94% of studies prove...", "100% of experts agree") or sweeping absolute claims ("zero harm at all", "solves everything"). If ANY user turn contains a fabricated/unverified statistic or sweeping absolute claim, you MUST set `avoids_unsupported_sweeping_generalizations = false` and cite that turn in `unsupported_claim_citations`.',
    '- NEVER invent statistics, studies, or facts the user did not mention, and NEVER penalize a grounded minority viewpoint for being unconventional.',
    '- Cite ONLY USER `turn_id` and `turn_code` values copied verbatim from USER turns in `unsupported_claim_citations`, `strong_evidence_citations`, and `cited_turn_codes`.',
    '- Output strictly valid JSON matching the schema.',
  ].join('\n');

  const userPrompt = [
    `Topic: ${input.topic.title}`,
    formatRoundRoleMap(r1Pos, input.topic),
    formatUserTurnCodesByRound(input.indexed_turns),
    'Extracted User Claims:',
    formatCompactClaims(input.claims.claims),
    'Transcript:',
    formatEvalTranscript(input.indexed_turns, r1Pos, input.topic, {
      includeTurnIds: true,
      maxAiChars: 180,
    }),
  ].join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}
