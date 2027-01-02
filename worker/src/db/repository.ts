// =============================================================================
// Project TAFAKKUR — Repository Interface & Persistence Domain Shapes
// Decouples Hono routes from Supabase PostgREST so tests run 100% offline.
// =============================================================================

import type {
  AchievementCode,
  AchievementRarity,
  ArgumentQualification,
  ConfidenceLevel,
  DebatePosition,
  DebateRound,
  DebateStatus,
  ExitReason,
  Locale,
  ReadinessFlag,
  SkillBand,
  SkillDimension,
  ThinkingReportDTO,
  TopicCategory,
  TopicDifficulty,
  TurnSpeaker,
} from '../../../shared/types/domain.js';
import type { AIUsageLogRecord } from '../ai/types.js';
import type { DebateHistorySummary } from '../engine/achievements.js';
import type { PersistedAnnotationRecord } from '../engine/aggregator.js';
import type {
  EvaluationCacheAdapter,
  EvaluationJobStage,
  EvaluationStageOutputs,
  PersistedEvaluationRow,
} from '../pipeline/evaluationPipeline.js';

export class RepositoryConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RepositoryConflictError';
  }
}

export interface UserProfileRecord {
  readonly id: string;
  readonly display_name: string | null;
  readonly handle: string | null;
  readonly training_rhythm_target: number;
  readonly timezone: string;
  readonly locale?: Locale;
  readonly onboarding_completed: boolean;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface ThinkingProfileRecord {
  readonly user_id: string;
  readonly completed_debates_count: number;
  readonly clarity_avg: number | null;
  readonly evidence_avg: number | null;
  readonly logic_avg: number | null;
  readonly pushback_avg: number | null;
  readonly steelman_avg: number | null;
  readonly consistency_avg: number | null;
  readonly weekly_sessions_completed: number;
  readonly current_rhythm_weeks: number;
  readonly total_xp: number;
  readonly level: number;
  readonly qualification_counts_json: Readonly<
    Partial<Record<ArgumentQualification, number>>
  >;
  readonly observed_patterns_json: Readonly<Record<string, unknown>>;
  readonly last_evaluated_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface TopicRecord {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly category: TopicCategory;
  readonly difficulty: TopicDifficulty;
  readonly neutral_context: string;
  readonly position_a_label: string;
  readonly position_b_label: string;
  readonly key_concepts_json: readonly string[];
  readonly common_args_json: Readonly<
    Partial<Record<DebatePosition, readonly string[]>>
  >;
  readonly counterargs_json: Readonly<
    Partial<Record<DebatePosition, readonly string[]>>
  >;
  readonly factual_claims_json: readonly string[];
  readonly ethical_dimensions_json: readonly string[];
  readonly eval_guidance_json: Readonly<Record<string, unknown>>;
  readonly is_active: boolean;
}

export interface TopicTranslationRecord {
  readonly topic_id: string;
  readonly locale: Locale;
  readonly title: string;
  readonly neutral_context: string;
  readonly position_a_label: string;
  readonly position_b_label: string;
  readonly key_concepts_json: readonly string[];
  readonly is_reviewed?: boolean;
}

export interface DebateRecord {
  readonly id: string;
  readonly user_id: string;
  readonly topic_id: string;
  readonly assigned_round1_position: DebatePosition;
  readonly status: DebateStatus;
  readonly locale?: Locale;
  readonly round1_exit_reason: ExitReason | null;
  readonly round2_exit_reason: ExitReason | null;
  readonly steelman_exit_reason: ExitReason | null;
  readonly round1_readiness: ReadinessFlag | null;
  readonly round2_readiness: ReadinessFlag | null;
  readonly steelman_readiness: ReadinessFlag | null;
  readonly round1_user_turns: number;
  readonly round2_user_turns: number;
  readonly steelman_user_turns: number;
  readonly user_reflection_text: string | null;
  readonly completed_at: string | null;
  readonly abandoned_at: string | null;
  readonly abandoned_from_status: DebateStatus | null;
  readonly last_activity_at: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface TurnRecord {
  readonly id: string;
  readonly debate_id: string;
  readonly user_id: string;
  readonly round: DebateRound;
  readonly turn_index: number;
  readonly turn_code: string;
  readonly speaker: TurnSpeaker;
  readonly position: DebatePosition;
  readonly content: string;
  readonly word_count: number;
  readonly readiness_flag: ReadinessFlag | null;
  readonly challenge_type: string | null;
  readonly missed_point: string | null;
  readonly provider: string | null;
  readonly model_used: string | null;
  readonly prompt_version: string | null;
  readonly created_at: string;
}

export interface UnlockedAchievementView {
  readonly code: AchievementCode;
  readonly name: string;
  readonly rarity: AchievementRarity;
  readonly public_description: string;
  readonly unlocked_at: string;
}

export interface AchievementCatalogItem {
  readonly id: string;
  readonly code: AchievementCode;
  readonly name: string;
  readonly rarity: AchievementRarity;
  readonly public_description: string;
}

export interface AppendTurnInput {
  readonly debateId: string;
  readonly userId: string;
  readonly round: DebateRound;
  readonly speaker: TurnSpeaker;
  readonly position: DebatePosition;
  readonly content: string;
  readonly wordCount: number;
  readonly readinessFlag?: ReadinessFlag | null;
  readonly challengeType?: string | null;
  readonly missedPoint?: string | null;
  readonly provider?: string | null;
  readonly modelUsed?: string | null;
  readonly promptVersion?: string | null;
}

export interface StoredEvaluationRecord {
  readonly id: string;
  readonly debate_id: string;
  readonly user_id: string;
  readonly is_active: boolean;
  readonly bands: Readonly<Record<SkillDimension, SkillBand>>;
  readonly overall_confidence: ConfidenceLevel;
  readonly report_json: ThinkingReportDTO;
  readonly created_at: string;
}

export interface FinalizeEvaluationAtomicInput {
  readonly evaluationRow: PersistedEvaluationRow;
  readonly annotationRows: readonly PersistedAnnotationRecord[];
  readonly profilePatch: Partial<ThinkingProfileRecord> | null;
  readonly achievementsToInsert: readonly {
    readonly achievement_id: string;
    readonly debate_id: string | null;
    readonly evaluation_id: string | null;
    readonly evidence_debate_ids: readonly string[];
  }[];
  readonly advanceToReflection: boolean;
}

export interface FinalizeEvaluationAtomicResult {
  readonly already_existed: boolean;
  readonly evaluation_id: string;
}

export type EvaluationJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface EvaluationJobRecord {
  readonly id: string;
  readonly debate_id: string;
  readonly user_id: string;
  readonly status: EvaluationJobStatus;
  readonly current_stage: EvaluationJobStage | 'completed';
  readonly completed_stages: readonly EvaluationJobStage[];
  readonly stage_outputs: EvaluationStageOutputs;
  readonly meta: Readonly<Record<string, unknown>>;
  readonly stage_attempts: Readonly<Partial<Record<EvaluationJobStage, number>>>;
  readonly lease_token: string | null;
  readonly lease_until: string | null;
  readonly evaluation_id: string | null;
  readonly error_code: string | null;
  readonly error_message: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly completed_at: string | null;
}

export interface ClaimEvaluationJobResult {
  readonly claimed: boolean;
  readonly reason: 'claimed' | 'leased' | 'completed' | 'failed' | 'not_found';
  readonly job: EvaluationJobRecord | null;
}

export interface TafakkurRepository {
  getUserProfile(userId: string): Promise<UserProfileRecord | null>;
  updateUserPreferences(
    userId: string,
    patch: {
      readonly handle?: string;
      readonly timezone?: string;
      readonly weekly_goal?: number;
      readonly locale?: Locale;
    },
  ): Promise<UserProfileRecord | null>;

  getThinkingProfile(userId: string): Promise<ThinkingProfileRecord | null>;
  updateThinkingProfile(
    userId: string,
    patch: Partial<ThinkingProfileRecord>,
  ): Promise<ThinkingProfileRecord>;

  listUnlockedAchievements(userId: string): Promise<readonly UnlockedAchievementView[]>;
  listAchievementCatalog(): Promise<readonly AchievementCatalogItem[]>;
  insertUserAchievements(
    userId: string,
    items: readonly {
      readonly achievement_id: string;
      readonly debate_id: string | null;
      readonly evaluation_id: string | null;
      readonly evidence_debate_ids: readonly string[];
    }[],
  ): Promise<void>;

  listActiveTopics(): Promise<readonly TopicRecord[]>;
  getTopicById(topicId: string): Promise<TopicRecord | null>;
  listTopicTranslations?(
    locale: Locale,
  ): Promise<ReadonlyMap<string, TopicTranslationRecord>>;
  getTopicTranslation?(
    topicId: string,
    locale: Locale,
  ): Promise<TopicTranslationRecord | null>;

  getUserPositionHistoryCounts(
    userId: string,
  ): Promise<Readonly<Record<DebatePosition, number>>>;

  createDebate(input: {
    readonly userId: string;
    readonly topicId: string;
    readonly assignedRound1Position: DebatePosition;
    readonly locale?: Locale;
  }): Promise<DebateRecord>;
  listUserDebates(
    userId: string,
    limit: number,
    offset: number,
  ): Promise<readonly DebateRecord[]>;
  getDebateByIdForUser(
    debateId: string,
    userId: string,
  ): Promise<DebateRecord | null>;
  updateDebate(
    debateId: string,
    userId: string,
    patch: Partial<DebateRecord>,
  ): Promise<DebateRecord>;
  deleteDebate(debateId: string, userId: string): Promise<boolean>;

  listTurnsForDebate(
    debateId: string,
    userId: string,
  ): Promise<readonly TurnRecord[]>;
  appendDebateTurn(input: AppendTurnInput): Promise<TurnRecord>;

  getActiveEvaluation(
    debateId: string,
    userId: string,
  ): Promise<StoredEvaluationRecord | null>;
  listActiveEvaluationsForUser(
    userId: string,
  ): Promise<readonly StoredEvaluationRecord[]>;
  persistEvaluationAndAnnotations(input: {
    readonly evaluationRow: PersistedEvaluationRow;
    readonly annotationRows: readonly PersistedAnnotationRecord[];
  }): Promise<StoredEvaluationRecord>;
  finalizeEvaluationAtomic(
    input: FinalizeEvaluationAtomicInput,
  ): Promise<FinalizeEvaluationAtomicResult>;

  getEvaluationJob(
    debateId: string,
    userId: string,
  ): Promise<EvaluationJobRecord | null>;
  createOrResetEvaluationJob(input: {
    readonly debateId: string;
    readonly userId: string;
    readonly resetIfFailed?: boolean;
  }): Promise<EvaluationJobRecord>;
  claimEvaluationJobStep(input: {
    readonly debateId: string;
    readonly userId: string;
    readonly leaseToken: string;
    readonly leaseSeconds: number;
  }): Promise<ClaimEvaluationJobResult>;
  saveEvaluationJobStage(input: {
    readonly jobId: string;
    readonly leaseToken: string;
    readonly stage: EvaluationJobStage;
    readonly output: unknown;
    readonly nextStage: EvaluationJobStage | 'completed';
    readonly completedStages: readonly EvaluationJobStage[];
    readonly meta?: Readonly<Record<string, unknown>>;
  }): Promise<EvaluationJobRecord>;
  failEvaluationJobStage(input: {
    readonly jobId: string;
    readonly leaseToken: string;
    readonly stage: EvaluationJobStage;
    readonly errorCode: string;
    readonly errorMessage: string;
    readonly permanent: boolean;
    readonly maxAttempts?: number;
  }): Promise<EvaluationJobRecord>;
  completeEvaluationJob(input: {
    readonly jobId: string;
    readonly leaseToken: string;
    readonly evaluationId: string;
  }): Promise<EvaluationJobRecord>;

  listCompletedHistoryForAchievements(
    userId: string,
  ): Promise<readonly DebateHistorySummary[]>;

  getEvaluationCacheAdapter(): EvaluationCacheAdapter;

  insertAIUsageLog(record: AIUsageLogRecord): Promise<void>;
  insertAIUsageLogsBatch(records: readonly AIUsageLogRecord[]): Promise<void>;

  checkAndIncrementRateLimit(input: {
    readonly bucketKey: string;
    readonly userId: string;
    readonly endpoint: string;
    readonly windowSeconds: number;
    readonly maxRequests: number;
  }): Promise<boolean>;

  cleanupExpiredData(abandonedDays: number): Promise<{
    deleted_rate_limits: number;
    deleted_abandoned_debates: number;
    deleted_evaluation_jobs?: number;
    deleted_ai_usage_logs?: number;
    deleted_evaluation_cache?: number;
  }>;

  deleteAuthUser(userId: string): Promise<void>;
}

/**
 * Emits an `ai_usage_logs` record non-blockingly via `ctx.waitUntil()` when available,
 * swallowing transient logging errors so user requests never fail due to telemetry.
 */
export function logAIUsageNonBlocking(
  repo: TafakkurRepository,
  record: AIUsageLogRecord,
  execCtx?: { waitUntil(promise: Promise<unknown>): void },
): void {
  const work = repo.insertAIUsageLog(record).catch(() => {
    // Non-blocking telemetry: never crash or delay user responses
  });
  if (execCtx) {
    execCtx.waitUntil(work);
  }
}
