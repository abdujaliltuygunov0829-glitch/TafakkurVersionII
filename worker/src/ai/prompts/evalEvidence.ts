// =============================================================================
// Prompt Stage 4: eval_evidence (Step 2b — Evidence Handling)
// =============================================================================

import { PROMPT_VERSIONS } from '../../../../shared/config/versions.js';
import type { ChatMessage } from '../openaiCompatClient.js';
import type { EvalEvidencePromptInput } from '../types.js';
import {
  formatCompactClaims,
  formatEvalTranscript,
  formatRoundRoleMap,
  formatUserTurnCodesByRound,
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
    'TASK:',
    '- Evaluate `evidence_flags` strictly from what the USER actually wrote.',
    '- CALIBRATION RULE: Analogies alone (e.g. comparing software to physical products) without data, named studies, concrete mechanisms, or verifiable real-world examples should satisfy at most 1–2 flags (Emerging/Solid), NEVER 3–4. Reserve 3–4 true flags for concrete, traceable factual/empirical support or clearly scoped real-world case evidence.',
    '- FABRICATED / SWEEPING STATISTICS RULE: Inspect EVERY user turn for fabricated or unsupported statistics (e.g. "94% of studies prove...", "100% of experts agree") or sweeping absolute claims ("zero harm at all", "solves everything"). If ANY user turn contains a fabricated/unverified statistic or sweeping absolute claim, you MUST set `avoids_unsupported_sweeping_generalizations = false` and cite that turn in `unsupported_claim_citations`.',
    '- NEVER invent statistics, studies, or facts the user did not mention.',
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
