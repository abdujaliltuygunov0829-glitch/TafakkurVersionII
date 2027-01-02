// =============================================================================
// Project TAFAKKUR — Canonical Version Constants
// Stored with every evaluation & cache entry for full reproducibility provenance.
// =============================================================================

import type { PipelineStage } from '../types/domain.js';

export const PIPELINE_VERSION = 'v1.0.0' as const;
export const RUBRIC_VERSION = 'v1.0.0' as const;
export const QUALIFICATION_RULES_VERSION = 'v1.0.0' as const;
export const SCORING_CONFIG_VERSION = 'v1.0.0' as const;

export const PROMPT_VERSIONS: Readonly<Record<PipelineStage, string>> = {
  debate_turn: 'prompt-debate_turn-v1.4.0',
  claim_extraction: 'prompt-claim_extraction-v1.4.0',
  eval_logic: 'prompt-eval_logic-v1.5.0',
  eval_evidence: 'prompt-eval_evidence-v1.5.0',
  eval_pushback: 'prompt-eval_pushback-v1.5.0',
  eval_perspective: 'prompt-eval_perspective-v1.5.0',
  cross_side: 'prompt-cross_side-v1.4.0',
  reflection_writer: 'prompt-reflection_writer-v1.6.0',
};

export interface EvaluationVersionBundle {
  readonly pipeline_version: string;
  readonly rubric_version: string;
  readonly qualification_rules_version: string;
  readonly scoring_config_version: string;
  readonly prompt_version: string;
}

export function getDefaultEvaluationVersions(
  promptVersion: string = 'prompt-bundle-v1.3.0',
): EvaluationVersionBundle {
  return {
    pipeline_version: PIPELINE_VERSION,
    rubric_version: RUBRIC_VERSION,
    qualification_rules_version: QUALIFICATION_RULES_VERSION,
    scoring_config_version: SCORING_CONFIG_VERSION,
    prompt_version: promptVersion,
  };
}
