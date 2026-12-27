// =============================================================================
// Project TAFAKKUR — Zero-Database Local Dev In-Memory Repository
// Strictly for local loopback `DEV_NO_DB=true` development and tests.
// Persists in module memory across requests while `wrangler dev` is running.
// Resets cleanly on Worker restart. Never logs raw transcript text or API keys.
// =============================================================================

import type {
  DebatePosition,
  SkillBand,
} from '../../../shared/types/domain.js';
import type { AIUsageLogRecord } from '../ai/types.js';
import type { DebateHistorySummary } from '../engine/achievements.js';
import type { PersistedAnnotationRecord } from '../engine/aggregator.js';
import type {
  EvaluationCacheAdapter,
  EvaluationPipelineBundle,
  PersistedEvaluationRow,
} from '../pipeline/evaluationPipeline.js';
import {
  RepositoryConflictError,
  type AchievementCatalogItem,
  type AppendTurnInput,
  type DebateRecord,
  type FinalizeEvaluationAtomicInput,
  type FinalizeEvaluationAtomicResult,
  type StoredEvaluationRecord,
  type TafakkurRepository,
  type ThinkingProfileRecord,
  type TopicRecord,
  type TurnRecord,
  type UnlockedAchievementView,
  type UserProfileRecord,
} from './repository.js';
import { SEED_ACHIEVEMENTS, SEED_TOPICS } from './seedData.js';

export const LOCAL_DEV_USER_ID = '00000000-0000-4000-8000-000000000001';

interface StoredEvaluationDetail {
  readonly record: StoredEvaluationRecord;
  readonly row: PersistedEvaluationRow;
  readonly annotations: readonly PersistedAnnotationRecord[];
}

interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}

export interface InMemoryRepoOptions {
  readonly logUsageToConsole?: boolean;
}

export class InMemoryTafakkurRepository implements TafakkurRepository {
  private readonly profiles = new Map<string, UserProfileRecord>();
  private readonly thinkingProfiles = new Map<string, ThinkingProfileRecord>();
  private readonly topics = new Map<string, TopicRecord>();
  private readonly achievementsCatalog: readonly AchievementCatalogItem[] =
    SEED_ACHIEVEMENTS;
  private readonly debates = new Map<string, DebateRecord>();
  private readonly turns = new Map<string, TurnRecord[]>();
  private readonly evaluations = new Map<string, StoredEvaluationDetail>();
  private readonly unlockedAchievements = new Map<
    string,
    UnlockedAchievementView[]
  >();
  private readonly evaluationCache = new Map<
    string,
    EvaluationPipelineBundle
  >();
  private readonly usageLogs: AIUsageLogRecord[] = [];
  private readonly rateLimits = new Map<string, RateLimitBucket>();
  private readonly logUsageToConsole: boolean;

  constructor(options?: InMemoryRepoOptions) {
    this.logUsageToConsole = options?.logUsageToConsole ?? true;

    for (const topic of SEED_TOPICS) {
      this.topics.set(topic.id, topic);
    }

    this.ensureLocalUser(LOCAL_DEV_USER_ID);
  }

  private ensureLocalUser(userId: string): void {
    const now = new Date().toISOString();
    if (!this.profiles.has(userId)) {
      this.profiles.set(userId, {
        id: userId,
        display_name: 'Local Thinker',
        handle: 'local_thinker',
        training_rhythm_target: 3,
        timezone: 'UTC',
        onboarding_completed: true,
        created_at: now,
        updated_at: now,
      });
    }
    if (!this.thinkingProfiles.has(userId)) {
      this.thinkingProfiles.set(userId, {
        user_id: userId,
        completed_debates_count: 0,
        clarity_avg: null,
        evidence_avg: null,
        logic_avg: null,
        pushback_avg: null,
        steelman_avg: null,
        consistency_avg: null,
        weekly_sessions_completed: 0,
        current_rhythm_weeks: 0,
        total_xp: 0,
        level: 1,
        qualification_counts_json: {},
        observed_patterns_json: {},
        last_evaluated_at: null,
        created_at: now,
        updated_at: now,
      });
    }
    if (!this.unlockedAchievements.has(userId)) {
      this.unlockedAchievements.set(userId, []);
    }
  }

  getCachedEvaluationsCount(): number {
    return this.evaluationCache.size;
  }

  getUsageLogsSnapshot(): readonly AIUsageLogRecord[] {
    return [...this.usageLogs];
  }

  async getUserProfile(userId: string): Promise<UserProfileRecord | null> {
    if (userId === LOCAL_DEV_USER_ID) {
      this.ensureLocalUser(userId);
    }
    return this.profiles.get(userId) ?? null;
  }

  async updateUserPreferences(
    userId: string,
    patch: {
      readonly handle?: string;
      readonly timezone?: string;
      readonly weekly_goal?: number;
    },
  ): Promise<UserProfileRecord | null> {
    const existing = await this.getUserProfile(userId);
    if (!existing) return null;

    if (patch.handle) {
      for (const [otherId, prof] of this.profiles.entries()) {
        if (otherId !== userId && prof.handle === patch.handle) {
          throw new RepositoryConflictError('Handle is already in use.');
        }
      }
    }

    const updated: UserProfileRecord = {
      ...existing,
      handle: patch.handle ?? existing.handle,
      timezone: patch.timezone ?? existing.timezone,
      training_rhythm_target:
        patch.weekly_goal ?? existing.training_rhythm_target,
      updated_at: new Date().toISOString(),
    };
    this.profiles.set(userId, updated);
    return updated;
  }

  async getThinkingProfile(
    userId: string,
  ): Promise<ThinkingProfileRecord | null> {
    if (userId === LOCAL_DEV_USER_ID) {
      this.ensureLocalUser(userId);
    }
    return this.thinkingProfiles.get(userId) ?? null;
  }

  async updateThinkingProfile(
    userId: string,
    patch: Partial<ThinkingProfileRecord>,
  ): Promise<ThinkingProfileRecord> {
    const existing = await this.getThinkingProfile(userId);
    if (!existing) {
      throw new Error('Thinking profile not found.');
    }
    const updated: ThinkingProfileRecord = {
      ...existing,
      ...patch,
      user_id: userId,
      updated_at: new Date().toISOString(),
    };
    this.thinkingProfiles.set(userId, updated);
    return updated;
  }

  async listUnlockedAchievements(
    userId: string,
  ): Promise<readonly UnlockedAchievementView[]> {
    return [...(this.unlockedAchievements.get(userId) ?? [])].sort((a, b) =>
      b.unlocked_at.localeCompare(a.unlocked_at),
    );
  }

  async listAchievementCatalog(): Promise<readonly AchievementCatalogItem[]> {
    return this.achievementsCatalog;
  }

  async insertUserAchievements(
    userId: string,
    items: readonly {
      readonly achievement_id: string;
      readonly debate_id: string | null;
      readonly evaluation_id: string | null;
      readonly evidence_debate_ids: readonly string[];
    }[],
  ): Promise<void> {
    const list = this.unlockedAchievements.get(userId) ?? [];
    for (const item of items) {
      const meta = this.achievementsCatalog.find(
        (a) => a.id === item.achievement_id,
      );
      if (!meta || list.some((u) => u.code === meta.code)) continue;
      list.push({
        code: meta.code,
        name: meta.name,
        rarity: meta.rarity,
        public_description: meta.public_description,
        unlocked_at: new Date().toISOString(),
      });
    }
    this.unlockedAchievements.set(userId, list);
  }

  async listActiveTopics(): Promise<readonly TopicRecord[]> {
    return [...this.topics.values()]
      .filter((t) => t.is_active)
      .sort((a, b) => a.slug.localeCompare(b.slug));
  }

  async getTopicById(topicId: string): Promise<TopicRecord | null> {
    return this.topics.get(topicId) ?? null;
  }

  async getUserPositionHistoryCounts(
    userId: string,
  ): Promise<Readonly<Record<DebatePosition, number>>> {
    let a = 0;
    let b = 0;
    for (const debate of this.debates.values()) {
      if (debate.user_id !== userId) continue;
      if (debate.assigned_round1_position === 'POSITION_A') a += 1;
      else b += 1;
    }
    return { POSITION_A: a, POSITION_B: b };
  }

  async createDebate(input: {
    readonly userId: string;
    readonly topicId: string;
    readonly assignedRound1Position: DebatePosition;
  }): Promise<DebateRecord> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const debate: DebateRecord = {
      id,
      user_id: input.userId,
      topic_id: input.topicId,
      assigned_round1_position: input.assignedRound1Position,
      status: 'INTRO',
      round1_exit_reason: null,
      round2_exit_reason: null,
      steelman_exit_reason: null,
      round1_readiness: null,
      round2_readiness: null,
      steelman_readiness: null,
      round1_user_turns: 0,
      round2_user_turns: 0,
      steelman_user_turns: 0,
      user_reflection_text: null,
      completed_at: null,
      abandoned_at: null,
      abandoned_from_status: null,
      last_activity_at: now,
      created_at: now,
      updated_at: now,
    };
    this.debates.set(id, debate);
    this.turns.set(id, []);
    return debate;
  }

  async listUserDebates(
    userId: string,
    limit: number,
    offset: number,
  ): Promise<readonly DebateRecord[]> {
    return [...this.debates.values()]
      .filter((d) => d.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(offset, offset + limit);
  }

  async getDebateByIdForUser(
    debateId: string,
    userId: string,
  ): Promise<DebateRecord | null> {
    const debate = this.debates.get(debateId);
    if (!debate || debate.user_id !== userId) return null;
    return debate;
  }

  async updateDebate(
    debateId: string,
    userId: string,
    patch: Partial<DebateRecord>,
  ): Promise<DebateRecord> {
    const existing = await this.getDebateByIdForUser(debateId, userId);
    if (!existing) {
      throw new Error('Debate not found.');
    }
    const now = new Date().toISOString();
    const updated: DebateRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      user_id: existing.user_id,
      last_activity_at: patch.last_activity_at ?? now,
      updated_at: now,
    };
    this.debates.set(debateId, updated);
    return updated;
  }

  async deleteDebate(debateId: string, userId: string): Promise<boolean> {
    const existing = await this.getDebateByIdForUser(debateId, userId);
    if (!existing) return false;
    this.debates.delete(debateId);
    this.turns.delete(debateId);
    this.evaluations.delete(debateId);
    return true;
  }

  async listTurnsForDebate(
    debateId: string,
    userId: string,
  ): Promise<readonly TurnRecord[]> {
    const existing = await this.getDebateByIdForUser(debateId, userId);
    if (!existing) return [];
    return [...(this.turns.get(debateId) ?? [])];
  }

  async appendDebateTurn(input: AppendTurnInput): Promise<TurnRecord> {
    const debate = await this.getDebateByIdForUser(
      input.debateId,
      input.userId,
    );
    if (!debate) {
      throw new Error('Debate not found.');
    }
    if (debate.status !== input.round) {
      throw new Error(
        `Debate status ${debate.status} does not match target round ${input.round}`,
      );
    }

    // Append-only immutability: never mutate existing turn records
    const list = this.turns.get(input.debateId) ?? [];
    const nextIdx = list.length + 1;
    const now = new Date().toISOString();

    const turn: TurnRecord = {
      id: crypto.randomUUID(),
      debate_id: input.debateId,
      user_id: input.userId,
      round: input.round,
      turn_index: nextIdx,
      turn_code: `T${nextIdx}`,
      speaker: input.speaker,
      position: input.position,
      content: input.content,
      word_count: input.wordCount,
      readiness_flag: input.readinessFlag ?? null,
      challenge_type: input.challengeType ?? null,
      missed_point: input.missedPoint ?? null,
      provider: input.provider ?? null,
      model_used: input.modelUsed ?? null,
      prompt_version: input.promptVersion ?? null,
      created_at: now,
    };

    list.push(turn);
    this.turns.set(input.debateId, list);

    const patch: Partial<DebateRecord> = { last_activity_at: now };
    if (input.speaker === 'user') {
      if (input.round === 'ROUND_1') {
        Object.assign(patch, {
          round1_user_turns: debate.round1_user_turns + 1,
        });
      } else if (input.round === 'ROUND_2') {
        Object.assign(patch, {
          round2_user_turns: debate.round2_user_turns + 1,
        });
      } else {
        Object.assign(patch, {
          steelman_user_turns: debate.steelman_user_turns + 1,
        });
      }
    } else if (input.speaker === 'ai' && input.readinessFlag) {
      if (input.round === 'ROUND_1') {
        Object.assign(patch, { round1_readiness: input.readinessFlag });
      } else if (input.round === 'ROUND_2') {
        Object.assign(patch, { round2_readiness: input.readinessFlag });
      } else {
        Object.assign(patch, { steelman_readiness: input.readinessFlag });
      }
    }

    await this.updateDebate(input.debateId, input.userId, patch);
    return turn;
  }

  async getActiveEvaluation(
    debateId: string,
    userId: string,
  ): Promise<StoredEvaluationRecord | null> {
    const detail = this.evaluations.get(debateId);
    if (!detail || detail.record.user_id !== userId) return null;
    return detail.record;
  }

  async listActiveEvaluationsForUser(
    userId: string,
  ): Promise<readonly StoredEvaluationRecord[]> {
    const result: StoredEvaluationRecord[] = [];
    for (const detail of this.evaluations.values()) {
      if (detail.record.user_id === userId) {
        result.push(detail.record);
      }
    }
    return result.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async persistEvaluationAndAnnotations(input: {
    readonly evaluationRow: PersistedEvaluationRow;
    readonly annotationRows: readonly PersistedAnnotationRecord[];
  }): Promise<StoredEvaluationRecord> {
    const record: StoredEvaluationRecord = {
      id: input.evaluationRow.id,
      debate_id: input.evaluationRow.debate_id,
      user_id: input.evaluationRow.user_id,
      is_active: true,
      bands: {
        clarity: input.evaluationRow.clarity_band,
        evidence: input.evaluationRow.evidence_band,
        logic: input.evaluationRow.logic_band,
        pushback: input.evaluationRow.pushback_band,
        steelman: input.evaluationRow.steelman_band,
        consistency: input.evaluationRow.consistency_band,
      },
      overall_confidence: input.evaluationRow.overall_confidence,
      report_json: input.evaluationRow.report_json,
      created_at: input.evaluationRow.report_json.created_at,
    };

    this.evaluations.set(input.evaluationRow.debate_id, {
      record,
      row: input.evaluationRow,
      annotations: [...input.annotationRows],
    });
    return record;
  }

  async finalizeEvaluationAtomic(
    input: FinalizeEvaluationAtomicInput,
  ): Promise<FinalizeEvaluationAtomicResult> {
    const debateId = input.evaluationRow.debate_id;
    const userId = input.evaluationRow.user_id;
    const debate = await this.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      throw new Error('Debate not found or not owned by user.');
    }

    const existing = this.evaluations.get(debateId);
    if (existing && existing.record.user_id === userId) {
      if (input.advanceToReflection && debate.status === 'EVALUATING') {
        await this.updateDebate(debateId, userId, { status: 'REFLECTION' });
      }
      return {
        already_existed: true,
        evaluation_id: existing.record.id,
      };
    }

    const saved = await this.persistEvaluationAndAnnotations({
      evaluationRow: input.evaluationRow,
      annotationRows: input.annotationRows,
    });

    if (input.profilePatch) {
      await this.updateThinkingProfile(userId, input.profilePatch);
    }

    if (input.achievementsToInsert.length > 0) {
      await this.insertUserAchievements(userId, input.achievementsToInsert);
    }

    if (input.advanceToReflection && debate.status === 'EVALUATING') {
      await this.updateDebate(debateId, userId, { status: 'REFLECTION' });
    }

    return {
      already_existed: false,
      evaluation_id: saved.id,
    };
  }

  async listCompletedHistoryForAchievements(
    userId: string,
  ): Promise<readonly DebateHistorySummary[]> {
    const summaries: DebateHistorySummary[] = [];
    for (const detail of this.evaluations.values()) {
      if (detail.record.user_id !== userId) continue;
      const debate = this.debates.get(detail.record.debate_id);
      const topic = debate ? this.topics.get(debate.topic_id) : undefined;
      const cross = detail.row.cross_side_analysis_json as {
        round1_strength_band?: SkillBand;
        round2_strength_band?: SkillBand;
        evidential_asymmetry_count?: number;
      };

      summaries.push({
        debate_id: detail.record.debate_id,
        topic_category: topic?.category ?? 'technology',
        completed_at: debate?.completed_at ?? detail.record.created_at,
        all_rounds_completed: Boolean(
          debate?.round1_exit_reason &&
            debate?.round2_exit_reason &&
            debate?.steelman_exit_reason,
        ),
        round1_readiness: debate?.round1_readiness ?? null,
        round2_readiness: debate?.round2_readiness ?? null,
        round1_strength_band: cross.round1_strength_band ?? 0,
        round2_strength_band: cross.round2_strength_band ?? 0,
        evidential_asymmetry_count: cross.evidential_asymmetry_count ?? 0,
        overall_confidence: detail.record.overall_confidence,
        bands: detail.record.bands,
        checklist_flags: detail.row.checklist_flags_json,
        annotations: detail.annotations.map((a) => ({
          round: a.round,
          qualification: a.qualification,
          confidence: a.confidence,
          has_fallacy: a.has_fallacy,
          good_faith: a.good_faith,
        })),
      });
    }
    return summaries;
  }

  getEvaluationCacheAdapter(): EvaluationCacheAdapter {
    return {
      get: async (inputHash: string) =>
        this.evaluationCache.get(inputHash) ?? null,
      set: async (inputHash: string, bundle: EvaluationPipelineBundle) => {
        this.evaluationCache.set(inputHash, bundle);
      },
    };
  }

  async insertAIUsageLog(record: AIUsageLogRecord): Promise<void> {
    this.usageLogs.push(record);
    if (this.logUsageToConsole) {
      // STRICT PRIVACY: metadata only — zero transcript text, prompt bodies, or API keys
      console.info(
        `[ai_usage] stage=${record.stage} provider=${record.provider} model=${record.model} status=${record.status} cache_hit=${String(record.cache_hit)} tokens=${String(record.input_tokens ?? '-')}/${String(record.output_tokens ?? '-')} latency=${record.latency_ms}ms${record.error_code ? ` err=${record.error_code}` : ''}`,
      );
    }
  }

  async insertAIUsageLogsBatch(
    records: readonly AIUsageLogRecord[],
  ): Promise<void> {
    for (const record of records) {
      await this.insertAIUsageLog(record);
    }
  }

  async checkAndIncrementRateLimit(input: {
    readonly bucketKey: string;
    readonly userId: string;
    readonly endpoint: string;
    readonly windowSeconds: number;
    readonly maxRequests: number;
  }): Promise<boolean> {
    const now = Date.now();
    const existing = this.rateLimits.get(input.bucketKey);
    if (!existing || existing.resetAtMs <= now) {
      this.rateLimits.set(input.bucketKey, {
        count: 1,
        resetAtMs: now + input.windowSeconds * 1000,
      });
      return 1 <= input.maxRequests;
    }
    existing.count += 1;
    return existing.count <= input.maxRequests;
  }

  async cleanupExpiredData(
    abandonedDays: number,
  ): Promise<{ deleted_rate_limits: number; deleted_abandoned_debates: number }> {
    const now = Date.now();
    let deletedRateLimits = 0;
    for (const [key, bucket] of this.rateLimits.entries()) {
      if (bucket.resetAtMs <= now) {
        this.rateLimits.delete(key);
        deletedRateLimits += 1;
      }
    }

    const cutoffMs = now - abandonedDays * 86_400_000;
    let deletedDebates = 0;
    for (const [id, debate] of this.debates.entries()) {
      if (
        debate.status === 'ABANDONED' &&
        debate.abandoned_at &&
        Date.parse(debate.abandoned_at) < cutoffMs
      ) {
        this.debates.delete(id);
        this.turns.delete(id);
        this.evaluations.delete(id);
        deletedDebates += 1;
      }
    }

    return {
      deleted_rate_limits: deletedRateLimits,
      deleted_abandoned_debates: deletedDebates,
    };
  }

  async deleteAuthUser(userId: string): Promise<void> {
    this.profiles.delete(userId);
    this.thinkingProfiles.delete(userId);
    this.unlockedAchievements.delete(userId);
    for (const [id, debate] of this.debates.entries()) {
      if (debate.user_id === userId) {
        this.debates.delete(id);
        this.turns.delete(id);
        this.evaluations.delete(id);
      }
    }
  }
}

let sharedLocalInMemoryRepo: InMemoryTafakkurRepository | null = null;

export function getSharedLocalInMemoryRepo(): InMemoryTafakkurRepository {
  if (!sharedLocalInMemoryRepo) {
    sharedLocalInMemoryRepo = new InMemoryTafakkurRepository({
      logUsageToConsole: true,
    });
  }
  return sharedLocalInMemoryRepo;
}

export function resetSharedLocalInMemoryRepo(
  options?: InMemoryRepoOptions,
): InMemoryTafakkurRepository {
  sharedLocalInMemoryRepo = new InMemoryTafakkurRepository(options);
  return sharedLocalInMemoryRepo;
}
