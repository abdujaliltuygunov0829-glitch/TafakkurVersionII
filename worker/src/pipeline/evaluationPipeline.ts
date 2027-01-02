// =============================================================================
// Project TAFAKKUR — Full Evaluation Pipeline Orchestrator (Steps 0 -> 5)
// Headless, pure TypeScript, Cloudflare Workers & Node 20+ compatible.
//   Step 0: Deterministic pre-pass + SHA-256 input cache check
//   Step 1: Claim extraction (+ citation grounding)
//   Step 2: 4 evaluators (max concurrency 2 in parallel, 1 in sequential_throttled)
//   Step 3: Cross-side comparison (+ citation grounding)
//   Step 4: Deterministic aggregator (locks bands, qualifications, XP)
//   Step 5: Reflection writer (prose only — CANNOT mutate bands/qualifications/XP)
// =============================================================================

import {
  getDefaultEvaluationVersions,
  type EvaluationVersionBundle,
} from '../../../shared/config/versions.js';
import type {
  ClaimExtractionOutput,
  CrossSideOutput,
  EvalEvidenceOutput,
  EvalLogicOutput,
  EvalPerspectiveOutput,
  EvalPushbackOutput,
  ReflectionWriterOutput,
} from '../../../shared/schemas/ai.js';
import type {
  AchievementBadgeViewDTO,
  ConfidenceLevel,
  DebatePosition,
  DebateRound,
  ExitReason,
  Locale,
  PipelineStage,
  SkillBand,
  ThinkingReportDTO,
} from '../../../shared/types/domain.js';
import type { SleepFn } from '../ai/fallbackProvider.js';
import {
  groundQuoteExcerpt,
  sanitizeClaimExtractionUserCitations,
  sanitizeCrossSideUserCitations,
  sanitizeEvalEvidenceUserCitations,
  sanitizeEvalLogicUserCitations,
  sanitizeEvalPerspectiveUserCitations,
  sanitizeEvalPushbackUserCitations,
  sanitizeReflectionUserCitations,
  validateCitationCodes,
} from '../ai/jsonGuard.js';
import type {
  AICallResult,
  AIProvider,
  AIProviderName,
  EvalPipelineMode,
  TopicPromptContext,
} from '../ai/types.js';
import {
  aggregateEvaluation,
  type PersistedAnnotationRecord,
} from '../engine/aggregator.js';
import { computeEvaluationInputHash } from '../engine/hashCache.js';
import {
  runPrePass,
  type IndexedTurn,
  type PrePassResult,
  type RawTurnInput,
} from '../engine/prePass.js';

export const EVALUATION_JOB_STAGES = [
  'claim_extraction',
  'eval_logic',
  'eval_evidence',
  'eval_pushback',
  'eval_perspective',
  'cross_side',
  'reflection_writer',
] as const;

export type EvaluationJobStage = (typeof EVALUATION_JOB_STAGES)[number];

export interface EvaluationStageOutputs {
  readonly claim_extraction?: ClaimExtractionOutput;
  readonly eval_logic?: EvalLogicOutput;
  readonly eval_evidence?: EvalEvidenceOutput;
  readonly eval_pushback?: EvalPushbackOutput;
  readonly eval_perspective?: EvalPerspectiveOutput;
  readonly cross_side?: CrossSideOutput;
  readonly reflection_writer?: ReflectionWriterOutput;
}

export function getNextEvaluationStage(
  stage: EvaluationJobStage,
): EvaluationJobStage | 'completed' {
  const idx = EVALUATION_JOB_STAGES.indexOf(stage);
  if (idx < 0 || idx >= EVALUATION_JOB_STAGES.length - 1) {
    return 'completed';
  }
  return EVALUATION_JOB_STAGES[idx + 1]!;
}

export class EvaluationPipelineError extends Error {
  readonly code: string;
  readonly stage: PipelineStage;

  constructor(code: string, stage: PipelineStage, message: string) {
    super(message);
    this.name = 'EvaluationPipelineError';
    this.code = code;
    this.stage = stage;
  }
}

export interface PersistedEvaluationRow {
  readonly id: string;
  readonly debate_id: string;
  readonly user_id: string;
  readonly is_active: true;
  readonly provider: AIProviderName;
  readonly model: string;
  readonly prompt_version: string;
  readonly rubric_version: string;
  readonly pipeline_version: string;
  readonly qualification_rules_version: string;
  readonly scoring_config_version: string;
  readonly clarity_band: SkillBand;
  readonly evidence_band: SkillBand;
  readonly logic_band: SkillBand;
  readonly pushback_band: SkillBand;
  readonly steelman_band: SkillBand;
  readonly consistency_band: SkillBand;
  readonly overall_confidence: ConfidenceLevel;
  readonly checklist_flags_json: Readonly<Record<string, boolean>>;
  readonly cross_side_analysis_json: Readonly<Record<string, unknown>>;
  readonly report_json: ThinkingReportDTO;
  readonly input_hash: string;
}

export interface StageCallSummary {
  readonly stage: PipelineStage;
  readonly provider: AIProviderName;
  readonly model: string;
  readonly promptVersion: string;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly latencyMs: number;
  readonly retries: number;
}

export interface EvaluationPipelineBundle {
  readonly evaluationRow: PersistedEvaluationRow;
  readonly annotationRows: readonly PersistedAnnotationRecord[];
  readonly clientReport: ThinkingReportDTO;
  readonly inputHash: string;
  readonly servedFromCache: boolean;
  readonly stageUsage: readonly StageCallSummary[];
}

export interface EvaluationCacheAdapter {
  get(inputHash: string): Promise<EvaluationPipelineBundle | null>;
  set(inputHash: string, bundle: EvaluationPipelineBundle): Promise<void>;
}

export interface RunEvaluationPipelineInput {
  readonly evaluationId: string;
  readonly debateId: string;
  readonly userId: string;
  readonly topicId: string;
  readonly topic: TopicPromptContext;
  readonly locale?: Locale;
  readonly assignedRound1Position: DebatePosition;
  readonly turns: readonly RawTurnInput[];
  readonly round1ExitReason: ExitReason | null;
  readonly round2ExitReason: ExitReason | null;
  readonly steelmanExitReason: ExitReason | null;
  readonly aiProvider: AIProvider;
  readonly cache?: EvaluationCacheAdapter;
  readonly versions?: EvaluationVersionBundle;
  readonly pipelineMode?: EvalPipelineMode;
  readonly interCallDelayMs?: number;
  readonly sleepFn?: SleepFn;
  readonly newlyUnlockedAchievements?: readonly AchievementBadgeViewDTO[];
  readonly nowIso?: string;
}

const defaultSleep: SleepFn = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

function summarizeStage<T>(
  stage: PipelineStage,
  res: AICallResult<T>,
): StageCallSummary {
  return {
    stage,
    provider: res.provider,
    model: res.model,
    promptVersion: res.promptVersion,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
    latencyMs: res.latencyMs,
    retries: res.retries,
  };
}

function assertGrounded(
  stage: PipelineStage,
  payload: unknown,
  validTurnCodes: readonly string[],
  validTurnIds: readonly string[],
): void {
  const check = validateCitationCodes(payload, validTurnCodes, validTurnIds);
  if (!check.ok) {
    throw new EvaluationPipelineError(
      'HALLUCINATED_CITATION',
      stage,
      `Citation grounding failed in ${stage}: ${check.summary}`,
    );
  }
}

/**
 * Runs an array of async tasks with bounded concurrency (`maxConcurrency`).
 * In `sequential_throttled` mode (`maxConcurrency = 1`), optionally inserts
 * `interCallDelayMs` between consecutive tasks.
 */
async function runWithConcurrency<T>(
  tasks: readonly (() => Promise<T>)[],
  maxConcurrency: number,
  interCallDelayMs: number,
  sleepFn: SleepFn,
): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let nextIndex = 0;

  const worker = async (): Promise<void> => {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= tasks.length) return;

      if (maxConcurrency === 1 && idx > 0 && interCallDelayMs > 0) {
        await sleepFn(interCallDelayMs);
      }
      results[idx] = await tasks[idx]!();
    }
  };

  const workerCount = Math.min(Math.max(1, maxConcurrency), tasks.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

/**
 * Executes the complete Steps 0 -> 5 evaluation pipeline with SHA-256 caching,
 * citation grounding, concurrency throttling, and immutable Step 4 scoring.
 */
export async function runEvaluationPipeline(
  input: RunEvaluationPipelineInput,
): Promise<EvaluationPipelineBundle> {
  const versions = input.versions ?? getDefaultEvaluationVersions();
  const createdAt = input.nowIso ?? new Date().toISOString();
  const sleepFn = input.sleepFn ?? defaultSleep;

  // Step 0: Deterministic pre-pass & exact-match SHA-256 cache lookup
  const locale: Locale = input.locale ?? 'en';
  const prePass = runPrePass({
    turns: input.turns,
    round1_exit_reason: input.round1ExitReason,
    round2_exit_reason: input.round2ExitReason,
    steelman_exit_reason: input.steelmanExitReason,
  });

  const inputHash = await computeEvaluationInputHash({
    topic_id: input.topicId,
    assigned_round1_position: input.assignedRound1Position,
    turns: prePass.indexed_turns,
    locale,
    pipeline_version: versions.pipeline_version,
    rubric_version: versions.rubric_version,
    qualification_rules_version: versions.qualification_rules_version,
    scoring_config_version: versions.scoring_config_version,
    prompt_version: versions.prompt_version,
  });

  if (input.cache) {
    const cached = await input.cache.get(inputHash);
    if (cached) {
      return restampCachedEvaluationBundle(cached, {
        evaluationId: input.evaluationId,
        debateId: input.debateId,
        userId: input.userId,
        inputHash,
        turns: prePass.indexed_turns,
        newlyUnlockedAchievements: input.newlyUnlockedAchievements,
        createdAt,
      });
    }
  }

  const validTurnCodes = prePass.indexed_turns.map((t) => t.turn_code);
  const validTurnIds = prePass.indexed_turns.map((t) => t.id);
  const callCtx = {
    userId: input.userId,
    debateId: input.debateId,
    validTurnCodes,
    validTurnIds,
  };

  const stageUsage: StageCallSummary[] = [];

  // Step 1: Claim Extraction
  const claimsRes = await input.aiProvider.extractClaims({
    topic: input.topic,
    assigned_round1_position: input.assignedRound1Position,
    indexed_turns: prePass.indexed_turns,
    locale,
    context: callCtx,
  });
  assertGrounded('claim_extraction', claimsRes.data, validTurnCodes, validTurnIds);
  const cleanClaims = sanitizeClaimExtractionUserCitations(
    claimsRes.data,
    prePass.indexed_turns,
  );
  stageUsage.push(summarizeStage('claim_extraction', claimsRes));

  // Step 2: 4 Focused Evaluators
  // Auto-throttle to sequential if explicitly configured OR if Step 1 failed over to Groq
  const effectiveMode: EvalPipelineMode =
    input.pipelineMode === 'sequential_throttled' || claimsRes.provider === 'groq'
      ? 'sequential_throttled'
      : 'parallel';
  const maxConcurrency = effectiveMode === 'sequential_throttled' ? 1 : 2;
  const interCallDelayMs =
    effectiveMode === 'sequential_throttled'
      ? (input.interCallDelayMs ?? 0)
      : 0;

  const step2Tasks = [
    () =>
      input.aiProvider.evaluateLogic({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        claims: cleanClaims,
        locale,
        context: callCtx,
      }),
    () =>
      input.aiProvider.evaluateEvidence({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        claims: cleanClaims,
        locale,
        context: callCtx,
      }),
    () =>
      input.aiProvider.evaluatePushback({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        claims: cleanClaims,
        locale,
        context: callCtx,
      }),
    () =>
      input.aiProvider.evaluatePerspective({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        claims: cleanClaims,
        locale,
        context: callCtx,
      }),
  ] as const;

  const [logicRes, evidenceRes, pushbackRes, perspectiveRes] =
    (await runWithConcurrency<unknown>(
      step2Tasks,
      maxConcurrency,
      interCallDelayMs,
      sleepFn,
    )) as [
      Awaited<ReturnType<AIProvider['evaluateLogic']>>,
      Awaited<ReturnType<AIProvider['evaluateEvidence']>>,
      Awaited<ReturnType<AIProvider['evaluatePushback']>>,
      Awaited<ReturnType<AIProvider['evaluatePerspective']>>,
    ];

  assertGrounded('eval_logic', logicRes.data, validTurnCodes, validTurnIds);
  assertGrounded('eval_evidence', evidenceRes.data, validTurnCodes, validTurnIds);
  assertGrounded('eval_pushback', pushbackRes.data, validTurnCodes, validTurnIds);
  assertGrounded(
    'eval_perspective',
    perspectiveRes.data,
    validTurnCodes,
    validTurnIds,
  );

  const cleanLogic = sanitizeEvalLogicUserCitations(
    logicRes.data,
    prePass.indexed_turns,
  );
  const cleanEvidence = sanitizeEvalEvidenceUserCitations(
    evidenceRes.data,
    prePass.indexed_turns,
  );
  const cleanPushback = sanitizeEvalPushbackUserCitations(
    pushbackRes.data,
    prePass.indexed_turns,
  );
  const cleanPerspective = sanitizeEvalPerspectiveUserCitations(
    perspectiveRes.data,
    prePass.indexed_turns,
  );

  stageUsage.push(
    summarizeStage('eval_logic', logicRes),
    summarizeStage('eval_evidence', evidenceRes),
    summarizeStage('eval_pushback', pushbackRes),
    summarizeStage('eval_perspective', perspectiveRes),
  );

  // Step 3: Cross-Side Comparison
  const crossSideRes = await input.aiProvider.compareSides({
    topic: input.topic,
    assigned_round1_position: input.assignedRound1Position,
    indexed_turns: prePass.indexed_turns,
    claims: cleanClaims,
    locale,
    context: callCtx,
  });
  assertGrounded('cross_side', crossSideRes.data, validTurnCodes, validTurnIds);
  const cleanCrossSide = sanitizeCrossSideUserCitations(
    crossSideRes.data,
    prePass.indexed_turns,
  );
  stageUsage.push(summarizeStage('cross_side', crossSideRes));

  // Step 4: Deterministic Aggregator (locks bands, annotations, confidence, XP)
  const lockedAggregated = aggregateEvaluation({
    evaluation_id: input.evaluationId,
    debate_id: input.debateId,
    created_at: createdAt,
    locale,
    topic: input.topic,
    versions,
    pre_pass: prePass,
    claim_extraction: cleanClaims,
    eval_logic: cleanLogic,
    eval_evidence: cleanEvidence,
    eval_pushback: cleanPushback,
    eval_perspective: cleanPerspective,
    cross_side: cleanCrossSide,
    newly_unlocked_achievements: input.newlyUnlockedAchievements,
  });

  // Step 5: Reflection Writer (prose only — CANNOT alter locked Step 4 outputs)
  const roundExitReasons: Record<DebateRound, ExitReason | null> = {
    ROUND_1: input.round1ExitReason,
    ROUND_2: input.round2ExitReason,
    STEELMAN: input.steelmanExitReason,
  };

  const reflectionRes = await input.aiProvider.generateReflection({
    topic: input.topic,
    assigned_round1_position: input.assignedRound1Position,
    pre_pass: prePass,
    bands: lockedAggregated.bands,
    annotations: lockedAggregated.annotations,
    round_exit_reasons: roundExitReasons,
    cross_side: cleanCrossSide,
    locale,
    context: callCtx,
  });
  assertGrounded(
    'reflection_writer',
    reflectionRes.data,
    validTurnCodes,
    validTurnIds,
  );
  const cleanReflection = sanitizeReflectionUserCitations(
    reflectionRes.data,
    prePass.indexed_turns,
  );
  stageUsage.push(summarizeStage('reflection_writer', reflectionRes));

  // Attach verified Step 5 prose onto the locked Step 4 report without mutating
  // bands, annotations, overall_confidence, or xp_awarded.
  const finalAggregated = aggregateEvaluation({
    evaluation_id: input.evaluationId,
    debate_id: input.debateId,
    created_at: createdAt,
    locale,
    topic: input.topic,
    versions,
    pre_pass: prePass,
    claim_extraction: cleanClaims,
    eval_logic: cleanLogic,
    eval_evidence: cleanEvidence,
    eval_pushback: cleanPushback,
    eval_perspective: cleanPerspective,
    cross_side: cleanCrossSide,
    reflection_writer: cleanReflection,
    newly_unlocked_achievements: input.newlyUnlockedAchievements,
  });

  const evaluationRow: PersistedEvaluationRow = {
    id: input.evaluationId,
    debate_id: input.debateId,
    user_id: input.userId,
    is_active: true,
    provider: logicRes.provider,
    model: logicRes.model,
    prompt_version: versions.prompt_version,
    rubric_version: versions.rubric_version,
    pipeline_version: versions.pipeline_version,
    qualification_rules_version: versions.qualification_rules_version,
    scoring_config_version: versions.scoring_config_version,
    clarity_band: lockedAggregated.bands.clarity,
    evidence_band: lockedAggregated.bands.evidence,
    logic_band: lockedAggregated.bands.logic,
    pushback_band: lockedAggregated.bands.pushback,
    steelman_band: lockedAggregated.bands.steelman,
    consistency_band: lockedAggregated.bands.consistency,
    overall_confidence: lockedAggregated.overall_confidence,
    checklist_flags_json: lockedAggregated.checklist_flags,
    cross_side_analysis_json: {
      round1_strength_band: cleanCrossSide.round1_strength_band,
      round2_strength_band: cleanCrossSide.round2_strength_band,
      evidential_asymmetry_count: cleanCrossSide.evidential_asymmetry_count,
      double_standard_detected: cleanCrossSide.double_standard_detected,
      double_standard_citations: cleanCrossSide.double_standard_citations,
    },
    report_json: finalAggregated.client_report,
    input_hash: inputHash,
  };

  const bundle: EvaluationPipelineBundle = {
    evaluationRow,
    annotationRows: lockedAggregated.annotations,
    clientReport: finalAggregated.client_report,
    inputHash,
    servedFromCache: false,
    stageUsage,
  };

  if (input.cache) {
    await input.cache.set(inputHash, bundle);
  }

  return bundle;
}

export interface PreparedEvaluationContext {
  readonly prePass: PrePassResult;
  readonly inputHash: string;
  readonly locale: Locale;
  readonly versions: EvaluationVersionBundle;
  readonly validTurnCodes: readonly string[];
  readonly validTurnIds: readonly string[];
  readonly callCtx: {
    readonly userId: string;
    readonly debateId: string;
    readonly validTurnCodes: readonly string[];
    readonly validTurnIds: readonly string[];
  };
}

export async function prepareEvaluationContext(input: {
  readonly debateId: string;
  readonly userId: string;
  readonly topicId: string;
  readonly locale?: Locale;
  readonly assignedRound1Position: DebatePosition;
  readonly turns: readonly RawTurnInput[];
  readonly round1ExitReason: ExitReason | null;
  readonly round2ExitReason: ExitReason | null;
  readonly steelmanExitReason: ExitReason | null;
  readonly versions?: EvaluationVersionBundle;
}): Promise<PreparedEvaluationContext> {
  const versions = input.versions ?? getDefaultEvaluationVersions();
  const locale: Locale = input.locale ?? 'en';
  const prePass = runPrePass({
    turns: input.turns,
    round1_exit_reason: input.round1ExitReason,
    round2_exit_reason: input.round2ExitReason,
    steelman_exit_reason: input.steelmanExitReason,
  });
  const inputHash = await computeEvaluationInputHash({
    topic_id: input.topicId,
    assigned_round1_position: input.assignedRound1Position,
    turns: prePass.indexed_turns,
    locale,
    pipeline_version: versions.pipeline_version,
    rubric_version: versions.rubric_version,
    qualification_rules_version: versions.qualification_rules_version,
    scoring_config_version: versions.scoring_config_version,
    prompt_version: versions.prompt_version,
  });
  const validTurnCodes = prePass.indexed_turns.map((t) => t.turn_code);
  const validTurnIds = prePass.indexed_turns.map((t) => t.id);

  return {
    prePass,
    inputHash,
    locale,
    versions,
    validTurnCodes,
    validTurnIds,
    callCtx: {
      userId: input.userId,
      debateId: input.debateId,
      validTurnCodes,
      validTurnIds,
    },
  };
}

function extractGroundedFallbackQuote(turnContent: string): string | null {
  const normalized = turnContent.trim().replace(/\s+/g, ' ');
  if (!normalized) return null;

  // Prefer the first sentence when concise, otherwise clip cleanly at word boundary <= 140 chars
  const sentenceMatch = normalized.match(/^.{12,160}?[.!?](?:\s|$)/);
  let candidate = sentenceMatch ? sentenceMatch[0].trim() : normalized;
  if (candidate.length > 140) {
    const slice = candidate.slice(0, 140);
    const lastSpace = slice.lastIndexOf(' ');
    candidate = (lastSpace >= 40 ? slice.slice(0, lastSpace) : slice).trim();
  }
  return groundQuoteExcerpt(candidate, turnContent);
}

export function restampCachedEvaluationBundle(
  cached: EvaluationPipelineBundle,
  params: {
    readonly evaluationId: string;
    readonly debateId: string;
    readonly userId: string;
    readonly inputHash: string;
    readonly turns?: readonly IndexedTurn[];
    readonly newlyUnlockedAchievements?: readonly AchievementBadgeViewDTO[];
    readonly createdAt?: string;
  },
): EvaluationPipelineBundle {
  const createdAt = params.createdAt ?? new Date().toISOString();

  const userTurnByCode = new Map<string, IndexedTurn>();
  const firstUserTurnByRound = new Map<DebateRound, IndexedTurn>();
  if (params.turns) {
    for (const t of params.turns) {
      if (t.speaker !== 'user') continue;
      userTurnByCode.set(t.turn_code, t);
      if (!firstUserTurnByRound.has(t.round)) {
        firstUserTurnByRound.set(t.round, t);
      }
    }
  }

  const resolveTargetTurn = (
    turnCode: string | null,
    round: DebateRound,
    isOmission: boolean,
  ): IndexedTurn | null => {
    if (isOmission || !params.turns) return null;
    if (turnCode && userTurnByCode.has(turnCode)) {
      return userTurnByCode.get(turnCode)!;
    }
    return firstUserTurnByRound.get(round) ?? null;
  };

  const regroundQuote = (
    existingQuote: string | null,
    targetTurn: IndexedTurn | null,
  ): string | null => {
    if (!targetTurn) return existingQuote;
    if (existingQuote) {
      const verified = groundQuoteExcerpt(existingQuote, targetTurn.content);
      if (verified) return verified;
    }
    return extractGroundedFallbackQuote(targetTurn.content);
  };

  const restampedAnnotationRows: readonly PersistedAnnotationRecord[] =
    cached.annotationRows.map((ann) => {
      const targetTurn = resolveTargetTurn(
        ann.turn_code,
        ann.round,
        ann.is_omission,
      );
      if (!targetTurn) {
        return ann;
      }
      return {
        ...ann,
        turn_id: targetTurn.id,
        turn_code: targetTurn.turn_code,
        quote_excerpt: regroundQuote(ann.quote_excerpt, targetTurn),
      };
    });

  const restampedClientAnnotations = cached.clientReport.annotations.map(
    (ann) => {
      const targetTurn = resolveTargetTurn(
        ann.turn_code,
        ann.round,
        ann.is_omission,
      );
      if (!targetTurn) {
        return ann;
      }
      return {
        ...ann,
        turn_id: targetTurn.id,
        turn_code: targetTurn.turn_code,
        quote_excerpt: regroundQuote(ann.quote_excerpt, targetTurn),
      };
    },
  );

  const restampedReport: ThinkingReportDTO = {
    ...cached.clientReport,
    evaluation_id: params.evaluationId,
    debate_id: params.debateId,
    annotations: restampedClientAnnotations,
    newly_unlocked_achievements: params.newlyUnlockedAchievements ?? [],
    created_at: createdAt,
  };
  const restampedRow: PersistedEvaluationRow = {
    ...cached.evaluationRow,
    id: params.evaluationId,
    debate_id: params.debateId,
    user_id: params.userId,
    report_json: restampedReport,
    input_hash: params.inputHash,
  };
  return {
    ...cached,
    evaluationRow: restampedRow,
    annotationRows: restampedAnnotationRows,
    clientReport: restampedReport,
    inputHash: params.inputHash,
    servedFromCache: true,
    stageUsage: [],
  };
}

export interface RunSingleStageInput {
  readonly stage: EvaluationJobStage;
  readonly evaluationId: string;
  readonly debateId: string;
  readonly userId: string;
  readonly topic: TopicPromptContext;
  readonly assignedRound1Position: DebatePosition;
  readonly round1ExitReason: ExitReason | null;
  readonly round2ExitReason: ExitReason | null;
  readonly steelmanExitReason: ExitReason | null;
  readonly prepared: PreparedEvaluationContext;
  readonly priorOutputs: EvaluationStageOutputs;
  readonly aiProvider: AIProvider;
  readonly createdAt?: string;
}

export interface RunSingleStageResult {
  readonly stage: EvaluationJobStage;
  readonly output: unknown;
  readonly nextStage: EvaluationJobStage | 'completed';
  readonly usage: StageCallSummary;
}

/**
 * Executes exactly ONE checkpointed stage of the 7-stage evaluation pipeline
 * using validated prior stage outputs from durable storage.
 */
export async function runSingleEvaluationStage(
  input: RunSingleStageInput,
): Promise<RunSingleStageResult> {
  const { stage, prepared, priorOutputs } = input;
  const { prePass, validTurnCodes, validTurnIds, callCtx, versions, locale } = prepared;
  const createdAt = input.createdAt ?? new Date().toISOString();
  const nextStage = getNextEvaluationStage(stage);

  switch (stage) {
    case 'claim_extraction': {
      const res = await input.aiProvider.extractClaims({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        locale,
        context: callCtx,
      });
      assertGrounded('claim_extraction', res.data, validTurnCodes, validTurnIds);
      const clean = sanitizeClaimExtractionUserCitations(
        res.data,
        prePass.indexed_turns,
      );
      return {
        stage,
        output: clean,
        nextStage,
        usage: summarizeStage('claim_extraction', res),
      };
    }

    case 'eval_logic': {
      if (!priorOutputs.claim_extraction) {
        throw new EvaluationPipelineError(
          'MISSING_PRIOR_STAGE',
          'eval_logic',
          'Missing claim_extraction output before eval_logic.',
        );
      }
      const res = await input.aiProvider.evaluateLogic({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        claims: priorOutputs.claim_extraction,
        locale,
        context: callCtx,
      });
      assertGrounded('eval_logic', res.data, validTurnCodes, validTurnIds);
      const clean = sanitizeEvalLogicUserCitations(
        res.data,
        prePass.indexed_turns,
      );
      return {
        stage,
        output: clean,
        nextStage,
        usage: summarizeStage('eval_logic', res),
      };
    }

    case 'eval_evidence': {
      if (!priorOutputs.claim_extraction) {
        throw new EvaluationPipelineError(
          'MISSING_PRIOR_STAGE',
          'eval_evidence',
          'Missing claim_extraction output before eval_evidence.',
        );
      }
      const res = await input.aiProvider.evaluateEvidence({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        claims: priorOutputs.claim_extraction,
        locale,
        context: callCtx,
      });
      assertGrounded('eval_evidence', res.data, validTurnCodes, validTurnIds);
      const clean = sanitizeEvalEvidenceUserCitations(
        res.data,
        prePass.indexed_turns,
      );
      return {
        stage,
        output: clean,
        nextStage,
        usage: summarizeStage('eval_evidence', res),
      };
    }

    case 'eval_pushback': {
      if (!priorOutputs.claim_extraction) {
        throw new EvaluationPipelineError(
          'MISSING_PRIOR_STAGE',
          'eval_pushback',
          'Missing claim_extraction output before eval_pushback.',
        );
      }
      const res = await input.aiProvider.evaluatePushback({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        claims: priorOutputs.claim_extraction,
        locale,
        context: callCtx,
      });
      assertGrounded('eval_pushback', res.data, validTurnCodes, validTurnIds);
      const clean = sanitizeEvalPushbackUserCitations(
        res.data,
        prePass.indexed_turns,
      );
      return {
        stage,
        output: clean,
        nextStage,
        usage: summarizeStage('eval_pushback', res),
      };
    }

    case 'eval_perspective': {
      if (!priorOutputs.claim_extraction) {
        throw new EvaluationPipelineError(
          'MISSING_PRIOR_STAGE',
          'eval_perspective',
          'Missing claim_extraction output before eval_perspective.',
        );
      }
      const res = await input.aiProvider.evaluatePerspective({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        claims: priorOutputs.claim_extraction,
        locale,
        context: callCtx,
      });
      assertGrounded('eval_perspective', res.data, validTurnCodes, validTurnIds);
      const clean = sanitizeEvalPerspectiveUserCitations(
        res.data,
        prePass.indexed_turns,
      );
      return {
        stage,
        output: clean,
        nextStage,
        usage: summarizeStage('eval_perspective', res),
      };
    }

    case 'cross_side': {
      if (!priorOutputs.claim_extraction) {
        throw new EvaluationPipelineError(
          'MISSING_PRIOR_STAGE',
          'cross_side',
          'Missing claim_extraction output before cross_side.',
        );
      }
      const res = await input.aiProvider.compareSides({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        indexed_turns: prePass.indexed_turns,
        claims: priorOutputs.claim_extraction,
        locale,
        context: callCtx,
      });
      assertGrounded('cross_side', res.data, validTurnCodes, validTurnIds);
      const clean = sanitizeCrossSideUserCitations(
        res.data,
        prePass.indexed_turns,
      );
      return {
        stage,
        output: clean,
        nextStage,
        usage: summarizeStage('cross_side', res),
      };
    }

    case 'reflection_writer': {
      if (
        !priorOutputs.claim_extraction ||
        !priorOutputs.eval_logic ||
        !priorOutputs.eval_evidence ||
        !priorOutputs.eval_pushback ||
        !priorOutputs.eval_perspective ||
        !priorOutputs.cross_side
      ) {
        throw new EvaluationPipelineError(
          'MISSING_PRIOR_STAGE',
          'reflection_writer',
          'Missing prior stage outputs before reflection_writer.',
        );
      }

      // Lock Step 4 deterministic scores/bands/annotations BEFORE Step 5 prose
      const lockedAggregated = aggregateEvaluation({
        evaluation_id: input.evaluationId,
        debate_id: input.debateId,
        created_at: createdAt,
        locale,
        versions,
        pre_pass: prePass,
        claim_extraction: priorOutputs.claim_extraction,
        eval_logic: priorOutputs.eval_logic,
        eval_evidence: priorOutputs.eval_evidence,
        eval_pushback: priorOutputs.eval_pushback,
        eval_perspective: priorOutputs.eval_perspective,
        cross_side: priorOutputs.cross_side,
      });

      const roundExitReasons: Record<DebateRound, ExitReason | null> = {
        ROUND_1: input.round1ExitReason,
        ROUND_2: input.round2ExitReason,
        STEELMAN: input.steelmanExitReason,
      };

      const res = await input.aiProvider.generateReflection({
        topic: input.topic,
        assigned_round1_position: input.assignedRound1Position,
        pre_pass: prePass,
        bands: lockedAggregated.bands,
        annotations: lockedAggregated.annotations,
        round_exit_reasons: roundExitReasons,
        cross_side: priorOutputs.cross_side,
        locale,
        context: callCtx,
      });
      assertGrounded(
        'reflection_writer',
        res.data,
        validTurnCodes,
        validTurnIds,
      );
      const clean = sanitizeReflectionUserCitations(
        res.data,
        prePass.indexed_turns,
      );
      return {
        stage,
        output: clean,
        nextStage,
        usage: summarizeStage('reflection_writer', res),
      };
    }
  }
}

/**
 * Deterministically assembles the final EvaluationPipelineBundle from all 7
 * checkpointed stage outputs without re-invoking any LLM.
 */
export function buildEvaluationBundleFromStageOutputs(input: {
  readonly evaluationId: string;
  readonly debateId: string;
  readonly userId: string;
  readonly prepared: PreparedEvaluationContext;
  readonly stageOutputs: Required<EvaluationStageOutputs>;
  readonly primaryProvider: AIProviderName;
  readonly primaryModel: string;
  readonly topic?: Pick<TopicPromptContext, 'position_a_label' | 'position_b_label'>;
  readonly newlyUnlockedAchievements?: readonly AchievementBadgeViewDTO[];
  readonly createdAt?: string;
}): EvaluationPipelineBundle {
  const createdAt = input.createdAt ?? new Date().toISOString();
  const { prePass, inputHash, versions, locale } = input.prepared;
  const {
    claim_extraction,
    eval_logic,
    eval_evidence,
    eval_pushback,
    eval_perspective,
    cross_side,
    reflection_writer,
  } = input.stageOutputs;

  const lockedAggregated = aggregateEvaluation({
    evaluation_id: input.evaluationId,
    debate_id: input.debateId,
    created_at: createdAt,
    locale,
    topic: input.topic,
    versions,
    pre_pass: prePass,
    claim_extraction,
    eval_logic,
    eval_evidence,
    eval_pushback,
    eval_perspective,
    cross_side,
    newly_unlocked_achievements: input.newlyUnlockedAchievements,
  });

  const finalAggregated = aggregateEvaluation({
    evaluation_id: input.evaluationId,
    debate_id: input.debateId,
    created_at: createdAt,
    locale,
    topic: input.topic,
    versions,
    pre_pass: prePass,
    claim_extraction,
    eval_logic,
    eval_evidence,
    eval_pushback,
    eval_perspective,
    cross_side,
    reflection_writer,
    newly_unlocked_achievements: input.newlyUnlockedAchievements,
  });

  const evaluationRow: PersistedEvaluationRow = {
    id: input.evaluationId,
    debate_id: input.debateId,
    user_id: input.userId,
    is_active: true,
    provider: input.primaryProvider,
    model: input.primaryModel,
    prompt_version: versions.prompt_version,
    rubric_version: versions.rubric_version,
    pipeline_version: versions.pipeline_version,
    qualification_rules_version: versions.qualification_rules_version,
    scoring_config_version: versions.scoring_config_version,
    clarity_band: lockedAggregated.bands.clarity,
    evidence_band: lockedAggregated.bands.evidence,
    logic_band: lockedAggregated.bands.logic,
    pushback_band: lockedAggregated.bands.pushback,
    steelman_band: lockedAggregated.bands.steelman,
    consistency_band: lockedAggregated.bands.consistency,
    overall_confidence: lockedAggregated.overall_confidence,
    checklist_flags_json: lockedAggregated.checklist_flags,
    cross_side_analysis_json: {
      round1_strength_band: cross_side.round1_strength_band,
      round2_strength_band: cross_side.round2_strength_band,
      evidential_asymmetry_count: cross_side.evidential_asymmetry_count,
      double_standard_detected: cross_side.double_standard_detected,
      double_standard_citations: cross_side.double_standard_citations,
    },
    report_json: finalAggregated.client_report,
    input_hash: inputHash,
  };

  return {
    evaluationRow,
    annotationRows: lockedAggregated.annotations,
    clientReport: finalAggregated.client_report,
    inputHash,
    servedFromCache: false,
    stageUsage: [],
  };
}
