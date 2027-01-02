// =============================================================================
// src/lib/api/types.ts — Typed Frontend API Client Contracts
// Imports canonical domain types from `shared/types/domain.ts` (never `worker/`).
// =============================================================================

import type {
  AchievementBadgeViewDTO,
  AchievementCode,
  AchievementRarity,
  ArgumentQualification,
  DebatePosition,
  DebateStatus,
  ExitReason,
  Locale,
  ReadinessFlag,
  ThinkingReportDTO,
  TopicCategory,
  TopicDifficulty,
  TurnViewDTO,
} from '../../../shared/types/domain.js';

export interface PublicTopicResponse {
  readonly id: string;
  readonly slug: string;
  readonly question: string;
  readonly neutral_context: string;
  readonly category: TopicCategory;
  readonly difficulty: TopicDifficulty;
  readonly position_a_label: string | null;
  readonly position_b_label: string | null;
  readonly key_concepts_json: readonly string[];
}

export interface ClientDebateView {
  readonly id: string;
  readonly topic: PublicTopicResponse;
  readonly locale?: Locale;
  readonly assigned_round1_position: DebatePosition;
  readonly status: DebateStatus;
  readonly round1_exit_reason: ExitReason | null;
  readonly round2_exit_reason: ExitReason | null;
  readonly steelman_exit_reason: ExitReason | null;
  readonly round1_readiness: ReadinessFlag | null;
  readonly round2_readiness: ReadinessFlag | null;
  readonly steelman_readiness: ReadinessFlag | null;
  readonly user_reflection_text: string | null;
  readonly completed_at: string | null;
  readonly abandoned_at: string | null;
  readonly abandoned_from_status: DebateStatus | null;
  readonly turns: readonly TurnViewDTO[];
  readonly created_at: string;
  readonly updated_at: string;
}

export interface DebateSummaryItem {
  readonly id: string;
  readonly topic_id: string;
  readonly topic_title?: string | null;
  readonly locale?: Locale;
  readonly assigned_round1_position: DebatePosition;
  readonly status: DebateStatus;
  readonly completed_at: string | null;
  readonly abandoned_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface UnlockedAchievementItem {
  readonly code: AchievementCode;
  readonly name: string;
  readonly rarity: AchievementRarity;
  readonly public_description: string;
  readonly unlocked_at: string;
}

export interface ThinkingProfileView {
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
  readonly last_evaluated_at: string | null;
}

export interface MeResponse {
  readonly profile: {
    readonly id: string;
    readonly display_name: string | null;
    readonly handle: string | null;
    readonly weekly_goal: number;
    readonly timezone: string;
    readonly locale?: Locale;
    readonly onboarding_completed: boolean;
    readonly created_at: string;
  };
  readonly thinking_profile: ThinkingProfileView | null;
  readonly achievements: readonly UnlockedAchievementItem[];
}

export interface SoftWarningPreview {
  readonly shouldWarn: boolean;
  readonly reasons: readonly string[];
  readonly overlapScore: number;
  readonly message: string | null;
}

export interface SubmitTurnResponse {
  readonly userTurn: TurnViewDTO;
  readonly aiTurn: TurnViewDTO;
  readonly reply: string;
  readonly readiness_flag: ReadinessFlag;
  readonly safetyCeilingReached: boolean;
  readonly softWarningPreview: SoftWarningPreview;
}

export interface FinishRoundResponse {
  readonly transitioned: boolean;
  readonly requiresConfirmation: boolean;
  readonly warning?: SoftWarningPreview;
  readonly status?: DebateStatus;
  readonly exit_reason?: ExitReason | null;
}

export type EvaluationJobStage =
  | 'claim_extraction'
  | 'eval_logic'
  | 'eval_evidence'
  | 'eval_pushback'
  | 'eval_perspective'
  | 'cross_side'
  | 'reflection_writer';

export type EvaluationJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export type EvaluationJobNextAction =
  | 'advance'
  | 'poll_status'
  | 'done'
  | 'retry';

export interface EvaluationJobError {
  readonly code: string;
  readonly message: string;
}

export interface EvaluationJobSnapshot {
  readonly job_id: string | null;
  readonly debate_id: string;
  readonly status: EvaluationJobStatus;
  readonly current_stage: EvaluationJobStage | 'completed';
  readonly completed_stages: readonly EvaluationJobStage[];
  readonly total_stages: number;
  readonly progress_pct: number;
  readonly is_leased: boolean;
  readonly poll_after_ms: number;
  readonly retry_after_ms: number | null;
  readonly next_action: EvaluationJobNextAction;
  readonly error: EvaluationJobError | null;
  readonly evaluation: ThinkingReportDTO | null;
}

export interface EvaluateCompletedResponse {
  readonly status: 'completed';
  readonly idempotent_hit?: boolean;
  readonly idempotentHit?: boolean;
  readonly cache_hit?: boolean;
  readonly evaluation: ThinkingReportDTO | null;
  readonly report: ThinkingReportDTO | null;
  readonly newly_unlocked_achievements?: readonly AchievementBadgeViewDTO[];
  readonly job_id?: string | null;
}

export type EvaluateDebateResponse =
  | EvaluateCompletedResponse
  | EvaluationJobSnapshot;

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly savedUserTurn?: TurnViewDTO;
  readonly retryAfterMs?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    savedUserTurn?: TurnViewDTO,
    retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.savedUserTurn = savedUserTurn;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface ApiRequestOptions {
  readonly signal?: AbortSignal;
  readonly forceRefresh?: boolean;
  readonly locale?: Locale;
}

export interface TafakkurApiClient {
  getHealth(options?: { signal?: AbortSignal }): Promise<{ status: string }>;
  getMe(options?: ApiRequestOptions): Promise<MeResponse>;
  updatePreferences(patch: {
    handle?: string;
    timezone?: string;
    weekly_goal?: number;
    locale?: Locale;
  }): Promise<{ profile: MeResponse['profile'] }>;
  exportMyData(): Promise<Record<string, unknown>>;
  deleteAccount(): Promise<{ deleted: boolean }>;

  listTopics(
    options?: ApiRequestOptions,
  ): Promise<{
    topics: readonly PublicTopicResponse[];
    daily_topic_id: string | null;
    locale?: Locale;
  }>;
  getDailyTopic(
    options?: ApiRequestOptions,
  ): Promise<{ topic: PublicTopicResponse; locale?: Locale }>;
  createDebate(
    topicId: string,
    locale?: Locale,
  ): Promise<{ debate: ClientDebateView }>;
  listDebates(
    limit?: number,
    offset?: number,
    options?: ApiRequestOptions,
  ): Promise<{ debates: readonly DebateSummaryItem[] }>;
  getDebate(
    debateId: string,
    options?: { signal?: AbortSignal; locale?: Locale },
  ): Promise<{ debate: ClientDebateView }>;
  deleteDebate(debateId: string): Promise<{ deleted: boolean }>;
  startDebate(debateId: string): Promise<{ status: DebateStatus }>;
  submitTurn(debateId: string, content: string): Promise<SubmitTurnResponse>;
  finishRound(
    debateId: string,
    forceEarly?: boolean,
  ): Promise<FinishRoundResponse>;
  abandonDebate(
    debateId: string,
  ): Promise<{ status: DebateStatus; abandoned_from_status: DebateStatus }>;
  resumeDebate(debateId: string): Promise<{ status: DebateStatus }>;
  evaluateDebate(
    debateId: string,
    options?: { signal?: AbortSignal },
  ): Promise<EvaluateDebateResponse>;
  getEvaluationStatus(
    debateId: string,
    options?: { signal?: AbortSignal },
  ): Promise<EvaluationJobSnapshot>;
  advanceEvaluation(
    debateId: string,
    options?: { signal?: AbortSignal },
  ): Promise<EvaluateDebateResponse>;
  getReport(
    debateId: string,
    options?: ApiRequestOptions,
  ): Promise<{ report: ThinkingReportDTO }>;
  completeDebate(
    debateId: string,
  ): Promise<{ status: DebateStatus; completed_at: string }>;
}
