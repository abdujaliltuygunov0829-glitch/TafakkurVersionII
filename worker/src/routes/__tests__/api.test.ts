import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  AICallResult,
  AIProvider,
  AIUsageLogRecord,
} from '../../ai/types.js';
import {
  resetSharedLocalInMemoryRepo,
} from '../../db/inMemoryRepo.js';
import {
  RepositoryConflictError,
  type AchievementCatalogItem,
  type AppendTurnInput,
  type ClaimEvaluationJobResult,
  type DebateRecord,
  type EvaluationJobRecord,
  type FinalizeEvaluationAtomicInput,
  type FinalizeEvaluationAtomicResult,
  type StoredEvaluationRecord,
  type TafakkurRepository,
  type ThinkingProfileRecord,
  type TopicRecord,
  type TurnRecord,
  type UnlockedAchievementView,
  type UserProfileRecord,
} from '../../db/repository.js';
import type { DebateHistorySummary } from '../../engine/achievements.js';
import type { PersistedAnnotationRecord } from '../../engine/aggregator.js';
import { normalizeSupabaseUrl, type WorkerBindings } from '../../env.js';
import { createApp, handleScheduled } from '../../index.js';
import {
  EVALUATION_JOB_STAGES,
  type EvaluationCacheAdapter,
  type EvaluationJobStage,
  type EvaluationPipelineBundle,
  type PersistedEvaluationRow,
} from '../../pipeline/evaluationPipeline.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const TOPIC_ID = '33333333-3333-4333-8333-333333333333';

const TEST_ENV: WorkerBindings = {
  SUPABASE_URL: 'https://test-project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-secret',
  ALLOWED_ORIGIN: 'http://localhost:5173',
};

const FORBIDDEN_CLIENT_KEYS = new Set([
  'hidden_criteria_json',
  'eval_guidance_json',
  'common_args_json',
  'counterargs_json',
  'factual_claims_json',
  'ethical_dimensions_json',
  'overall_confidence',
  'confidence',
  'checklist_flags',
  'checklist_flags_json',
]);

function assertNoForbiddenKeys(payload: unknown, path = '$'): void {
  if (Array.isArray(payload)) {
    payload.forEach((item, idx) => assertNoForbiddenKeys(item, `${path}[${idx}]`));
    return;
  }
  if (typeof payload !== 'object' || payload === null) return;
  for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
    expect(
      FORBIDDEN_CLIENT_KEYS.has(k),
      `Forbidden server-only key "${k}" leaked at ${path}.${k}`,
    ).toBe(false);
    assertNoForbiddenKeys(v, `${path}.${k}`);
  }
}

class InMemoryRepository implements TafakkurRepository {
  profiles = new Map<string, UserProfileRecord>();
  thinkingProfiles = new Map<string, ThinkingProfileRecord>();
  topics = new Map<string, TopicRecord>();
  debates = new Map<string, DebateRecord>();
  turns = new Map<string, TurnRecord[]>();
  evaluations = new Map<string, StoredEvaluationRecord>();
  evaluationJobs = new Map<string, EvaluationJobRecord>();
  annotations = new Map<string, readonly PersistedAnnotationRecord[]>();
  unlockedAchievements = new Map<string, UnlockedAchievementView[]>();
  cache = new Map<string, EvaluationPipelineBundle>();
  usageLogs: AIUsageLogRecord[] = [];
  rateLimitCounts = new Map<string, number>();
  deletedAuthUsers: string[] = [];
  rateLimitOverride: number | null = null;

  catalog: AchievementCatalogItem[] = [
    {
      id: 'ach-1',
      code: 'curious_mind',
      name: 'Curious Mind',
      rarity: 'common',
      public_description: 'Complete your first full debate.',
    },
  ];

  constructor() {
    const now = '2026-12-26T12:00:00.000Z';
    for (const uid of [USER_A, USER_B]) {
      this.profiles.set(uid, {
        id: uid,
        display_name: uid === USER_A ? 'User A' : 'User B',
        handle: uid === USER_A ? 'user_a' : 'user_b',
        training_rhythm_target: 3,
        timezone: 'UTC',
        onboarding_completed: true,
        created_at: now,
        updated_at: now,
      });
      this.thinkingProfiles.set(uid, {
        user_id: uid,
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
      this.unlockedAchievements.set(uid, []);
    }

    this.topics.set(TOPIC_ID, {
      id: TOPIC_ID,
      slug: 'ai-generated-art-copyright',
      title: 'Should AI-generated art qualify for copyright?',
      category: 'technology',
      difficulty: 'medium',
      neutral_context: 'Copyright balances human authorship with public domain access.',
      position_a_label: 'AI art with human direction should qualify for copyright',
      position_b_label: 'AI art should remain in the public domain',
      key_concepts_json: ['human authorship', 'public domain'],
      common_args_json: { POSITION_A: ['Human curation'], POSITION_B: ['Public domain'] },
      counterargs_json: { POSITION_A: ['Probabilistic weights'] },
      factual_claims_json: ['Courts distinguish human selection from raw output.'],
      ethical_dimensions_json: ['Creator incentives'],
      eval_guidance_json: { strong_signals: ['distinguishes raw vs curated'] },
      is_active: true,
    });
  }

  async getUserProfile(userId: string) {
    return this.profiles.get(userId) ?? null;
  }

  async updateUserPreferences(
    userId: string,
    patch: { handle?: string; timezone?: string; weekly_goal?: number },
  ) {
    const existing = this.profiles.get(userId);
    if (!existing) return null;
    if (patch.handle) {
      for (const [otherId, prof] of this.profiles.entries()) {
        if (otherId !== userId && prof.handle === patch.handle) {
          throw new RepositoryConflictError('Handle taken');
        }
      }
    }
    const updated: UserProfileRecord = {
      ...existing,
      handle: patch.handle ?? existing.handle,
      timezone: patch.timezone ?? existing.timezone,
      training_rhythm_target: patch.weekly_goal ?? existing.training_rhythm_target,
      updated_at: new Date().toISOString(),
    };
    this.profiles.set(userId, updated);
    return updated;
  }

  async getThinkingProfile(userId: string) {
    return this.thinkingProfiles.get(userId) ?? null;
  }

  async updateThinkingProfile(
    userId: string,
    patch: Partial<ThinkingProfileRecord>,
  ) {
    const existing = this.thinkingProfiles.get(userId)!;
    const updated = { ...existing, ...patch, updated_at: new Date().toISOString() };
    this.thinkingProfiles.set(userId, updated);
    return updated;
  }

  async listUnlockedAchievements(userId: string) {
    return this.unlockedAchievements.get(userId) ?? [];
  }

  async listAchievementCatalog() {
    return this.catalog;
  }

  async insertUserAchievements(
    userId: string,
    items: readonly {
      achievement_id: string;
      debate_id: string | null;
      evaluation_id: string | null;
      evidence_debate_ids: readonly string[];
    }[],
  ) {
    const list = this.unlockedAchievements.get(userId) ?? [];
    for (const item of items) {
      const meta = this.catalog.find((c) => c.id === item.achievement_id);
      if (!meta || list.some((x) => x.code === meta.code)) continue;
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

  async listActiveTopics() {
    return [...this.topics.values()].filter((t) => t.is_active);
  }

  async getTopicById(topicId: string) {
    return this.topics.get(topicId) ?? null;
  }

  async getUserPositionHistoryCounts(userId: string) {
    let a = 0;
    let b = 0;
    for (const d of this.debates.values()) {
      if (d.user_id !== userId) continue;
      if (d.assigned_round1_position === 'POSITION_A') a += 1;
      else b += 1;
    }
    return { POSITION_A: a, POSITION_B: b };
  }

  async createDebate(input: {
    userId: string;
    topicId: string;
    assignedRound1Position: 'POSITION_A' | 'POSITION_B';
  }) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const rec: DebateRecord = {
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
    this.debates.set(id, rec);
    this.turns.set(id, []);
    return rec;
  }

  async listUserDebates(userId: string, limit: number, offset: number) {
    return [...this.debates.values()]
      .filter((d) => d.user_id === userId)
      .slice(offset, offset + limit);
  }

  async getDebateByIdForUser(debateId: string, userId: string) {
    const d = this.debates.get(debateId);
    if (!d || d.user_id !== userId) return null;
    return d;
  }

  async updateDebate(
    debateId: string,
    userId: string,
    patch: Partial<DebateRecord>,
  ) {
    const d = await this.getDebateByIdForUser(debateId, userId);
    if (!d) throw new Error('Not found');
    const updated = { ...d, ...patch, updated_at: new Date().toISOString() };
    this.debates.set(debateId, updated);
    return updated;
  }

  async deleteDebate(debateId: string, userId: string) {
    const d = await this.getDebateByIdForUser(debateId, userId);
    if (!d) return false;
    this.debates.delete(debateId);
    this.turns.delete(debateId);
    return true;
  }

  async listTurnsForDebate(debateId: string, userId: string) {
    const d = await this.getDebateByIdForUser(debateId, userId);
    if (!d) return [];
    return this.turns.get(debateId) ?? [];
  }

  async appendDebateTurn(input: AppendTurnInput): Promise<TurnRecord> {
    const d = await this.getDebateByIdForUser(input.debateId, input.userId);
    if (!d) throw new Error('Debate not found');
    const list = this.turns.get(input.debateId) ?? [];
    const nextIdx = list.length + 1;
    const rec: TurnRecord = {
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
      created_at: new Date().toISOString(),
    };
    list.push(rec);
    this.turns.set(input.debateId, list);

    if (input.speaker === 'ai' && input.readinessFlag) {
      const patch: Partial<DebateRecord> =
        input.round === 'ROUND_1'
          ? { round1_readiness: input.readinessFlag }
          : input.round === 'ROUND_2'
            ? { round2_readiness: input.readinessFlag }
            : { steelman_readiness: input.readinessFlag };
      await this.updateDebate(input.debateId, input.userId, patch);
    }
    return rec;
  }

  async getActiveEvaluation(debateId: string, userId: string) {
    const ev = this.evaluations.get(debateId);
    if (!ev || ev.user_id !== userId) return null;
    return ev;
  }

  async listActiveEvaluationsForUser(userId: string) {
    return [...this.evaluations.values()].filter((e) => e.user_id === userId);
  }

  async persistEvaluationAndAnnotations(input: {
    evaluationRow: PersistedEvaluationRow;
    annotationRows: readonly PersistedAnnotationRecord[];
  }) {
    const stored: StoredEvaluationRecord = {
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
    this.evaluations.set(input.evaluationRow.debate_id, stored);
    this.annotations.set(input.evaluationRow.debate_id, input.annotationRows);
    return stored;
  }

  async finalizeEvaluationAtomic(
    input: FinalizeEvaluationAtomicInput,
  ): Promise<FinalizeEvaluationAtomicResult> {
    const debateId = input.evaluationRow.debate_id;
    const userId = input.evaluationRow.user_id;
    const debate = await this.getDebateByIdForUser(debateId, userId);
    if (!debate) throw new Error('Debate not found');

    const existing = this.evaluations.get(debateId);
    if (existing && existing.user_id === userId) {
      if (input.advanceToReflection && debate.status === 'EVALUATING') {
        await this.updateDebate(debateId, userId, { status: 'REFLECTION' });
      }
      return { already_existed: true, evaluation_id: existing.id };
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
    return { already_existed: false, evaluation_id: saved.id };
  }

  async getEvaluationJob(
    debateId: string,
    userId: string,
  ): Promise<EvaluationJobRecord | null> {
    const job = this.evaluationJobs.get(debateId);
    if (!job || job.user_id !== userId) return null;
    return job;
  }

  async createOrResetEvaluationJob(input: {
    debateId: string;
    userId: string;
    resetIfFailed?: boolean;
  }): Promise<EvaluationJobRecord> {
    const existing = await this.getEvaluationJob(input.debateId, input.userId);
    const now = new Date().toISOString();
    if (existing) {
      if (existing.status === 'failed' && input.resetIfFailed) {
        const reset: EvaluationJobRecord = {
          ...existing,
          status: 'queued',
          stage_attempts: {},
          lease_token: null,
          lease_until: null,
          error_code: null,
          error_message: null,
          updated_at: now,
        };
        this.evaluationJobs.set(input.debateId, reset);
        return reset;
      }
      return existing;
    }
    const created: EvaluationJobRecord = {
      id: crypto.randomUUID(),
      debate_id: input.debateId,
      user_id: input.userId,
      status: 'queued',
      current_stage: 'claim_extraction',
      completed_stages: [],
      stage_outputs: {},
      meta: {},
      stage_attempts: {},
      lease_token: null,
      lease_until: null,
      evaluation_id: null,
      error_code: null,
      error_message: null,
      created_at: now,
      updated_at: now,
      completed_at: null,
    };
    this.evaluationJobs.set(input.debateId, created);
    return created;
  }

  async claimEvaluationJobStep(input: {
    debateId: string;
    userId: string;
    leaseToken: string;
    leaseSeconds: number;
  }): Promise<ClaimEvaluationJobResult> {
    const job = await this.getEvaluationJob(input.debateId, input.userId);
    if (!job) return { claimed: false, reason: 'not_found', job: null };
    if (job.status === 'completed') return { claimed: false, reason: 'completed', job };
    if (job.status === 'failed') return { claimed: false, reason: 'failed', job };
    const nowMs = Date.now();
    if (job.lease_until && new Date(job.lease_until).getTime() > nowMs) {
      return { claimed: false, reason: 'leased', job };
    }
    const claimed: EvaluationJobRecord = {
      ...job,
      status: 'running',
      lease_token: input.leaseToken,
      lease_until: new Date(nowMs + Math.max(input.leaseSeconds, 5) * 1000).toISOString(),
      updated_at: new Date(nowMs).toISOString(),
    };
    this.evaluationJobs.set(input.debateId, claimed);
    return { claimed: true, reason: 'claimed', job: claimed };
  }

  async saveEvaluationJobStage(input: {
    jobId: string;
    leaseToken: string;
    stage: EvaluationJobStage;
    output: unknown;
    nextStage: EvaluationJobStage | 'completed';
    completedStages: readonly EvaluationJobStage[];
    meta?: Readonly<Record<string, unknown>>;
  }): Promise<EvaluationJobRecord> {
    const job = [...this.evaluationJobs.values()].find((j) => j.id === input.jobId);
    if (!job || job.lease_token !== input.leaseToken) {
      throw new Error('Invalid or expired lease token');
    }
    const updated: EvaluationJobRecord = {
      ...job,
      status: 'queued',
      current_stage: input.nextStage,
      completed_stages: [...input.completedStages],
      stage_outputs: { ...job.stage_outputs, [input.stage]: input.output },
      meta: { ...job.meta, ...(input.meta ?? {}) },
      lease_token: null,
      lease_until: null,
      error_code: null,
      error_message: null,
      updated_at: new Date().toISOString(),
    };
    this.evaluationJobs.set(job.debate_id, updated);
    return updated;
  }

  async failEvaluationJobStage(input: {
    jobId: string;
    leaseToken: string;
    stage: EvaluationJobStage;
    errorCode: string;
    errorMessage: string;
    permanent: boolean;
    maxAttempts?: number;
  }): Promise<EvaluationJobRecord> {
    const job = [...this.evaluationJobs.values()].find((j) => j.id === input.jobId);
    if (!job || job.lease_token !== input.leaseToken) {
      throw new Error('Invalid or expired lease token');
    }
    const nextAttempts = (job.stage_attempts[input.stage] ?? 0) + 1;
    const isFailed = input.permanent || nextAttempts >= Math.max(input.maxAttempts ?? 3, 1);
    const updated: EvaluationJobRecord = {
      ...job,
      status: isFailed ? 'failed' : 'queued',
      stage_attempts: { ...job.stage_attempts, [input.stage]: nextAttempts },
      lease_token: null,
      lease_until: null,
      error_code: input.errorCode,
      error_message: input.errorMessage.slice(0, 500),
      updated_at: new Date().toISOString(),
    };
    this.evaluationJobs.set(job.debate_id, updated);
    return updated;
  }

  async completeEvaluationJob(input: {
    jobId: string;
    leaseToken: string;
    evaluationId: string;
  }): Promise<EvaluationJobRecord> {
    const job = [...this.evaluationJobs.values()].find((j) => j.id === input.jobId);
    if (!job || job.lease_token !== input.leaseToken) {
      throw new Error('Invalid or expired lease token');
    }
    const now = new Date().toISOString();
    const updated: EvaluationJobRecord = {
      ...job,
      status: 'completed',
      current_stage: 'completed',
      completed_stages: [...EVALUATION_JOB_STAGES],
      stage_outputs: {},
      evaluation_id: input.evaluationId,
      lease_token: null,
      lease_until: null,
      error_code: null,
      error_message: null,
      completed_at: now,
      updated_at: now,
    };
    this.evaluationJobs.set(job.debate_id, updated);
    return updated;
  }

  async listCompletedHistoryForAchievements(
    userId: string,
  ): Promise<readonly DebateHistorySummary[]> {
    const evals = await this.listActiveEvaluationsForUser(userId);
    return evals.map((e) => ({
      debate_id: e.debate_id,
      topic_category: 'technology',
      completed_at: e.created_at,
      all_rounds_completed: true,
      round1_readiness: 'developed',
      round2_readiness: 'developed',
      round1_strength_band: 3,
      round2_strength_band: 3,
      evidential_asymmetry_count: 0,
      overall_confidence: e.overall_confidence,
      bands: e.bands,
      checklist_flags: {},
      annotations: [],
    }));
  }

  getEvaluationCacheAdapter(): EvaluationCacheAdapter {
    return {
      get: async (hash) => this.cache.get(hash) ?? null,
      set: async (hash, bundle) => {
        this.cache.set(hash, bundle);
      },
    };
  }

  async insertAIUsageLog(record: AIUsageLogRecord) {
    this.usageLogs.push(record);
  }

  async insertAIUsageLogsBatch(records: readonly AIUsageLogRecord[]) {
    this.usageLogs.push(...records);
  }

  async checkAndIncrementRateLimit(input: {
    bucketKey: string;
    maxRequests: number;
  }) {
    const limit = this.rateLimitOverride ?? input.maxRequests;
    const count = (this.rateLimitCounts.get(input.bucketKey) ?? 0) + 1;
    this.rateLimitCounts.set(input.bucketKey, count);
    return count <= limit;
  }

  async cleanupExpiredData() {
    return { deleted_rate_limits: 0, deleted_abandoned_debates: 0 };
  }

  async deleteAuthUser(userId: string) {
    this.deletedAuthUsers.push(userId);
    this.profiles.delete(userId);
  }
}

function wrapAI<T>(data: T): AICallResult<T> {
  return {
    data,
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    promptVersion: 'v1.0.0',
    inputTokens: 80,
    outputTokens: 40,
    latencyMs: 10,
    retries: 0,
    status: 'ok',
  };
}

function createMockProvider() {
  let failNextTurn = false;
  let failNextEval = false;
  let evalCalls = 0;

  const provider: AIProvider = {
    async generateDebateTurn(input) {
      if (failNextTurn) {
        failNextTurn = false;
        throw new Error('Simulated provider outage');
      }
      return wrapAI({
        opponent_reply: `Challenge for ${input.round}: defend your core premise.`,
        readiness_flag: input.incoming_user_message.split(/\s+/).length < 15 ? 'thin' : 'developed',
        missed_point: null,
        cited_turn_codes: [input.incoming_turn_code],
        probe_focus: 'premise boundary',
      });
    },
    async extractClaims(input) {
      evalCalls += 1;
      if (failNextEval) {
        failNextEval = false;
        throw new Error('Simulated evaluation outage');
      }
      const firstUser = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        claims: [
          {
            claim_id: 'c1',
            round: firstUser.round,
            position: firstUser.position,
            turn_id: firstUser.id,
            turn_code: firstUser.turn_code,
            claim_text: 'Core user claim.',
            is_central_thesis: true,
            matches_common_argument: false,
          },
        ],
        cited_turn_codes: [firstUser.turn_code],
        confidence: 'high',
      });
    },
    async evaluateLogic(input) {
      evalCalls += 1;
      const firstUser = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        clarity_flags: {
          clear_thesis_stated: true,
          terms_defined_consistently: true,
          structured_line_of_reasoning: true,
          minimal_ambiguity_or_ramblings: false,
        },
        logic_flags: {
          valid_premise_to_conclusion_links: true,
          surfaced_hidden_premise: true,
          tested_scope_boundary: false,
          no_major_fallacies: true,
        },
        move_observations: [
          {
            turn_id: firstUser.id,
            turn_code: firstUser.turn_code,
            round: firstUser.round,
            on_assigned_side: true,
            good_faith: true,
            fallacy_flags: [],
            has_double_standard: false,
            is_textbook_argument: false,
            is_strong_synthesis: true,
            is_original_insight: false,
            verified_structural_pivot: false,
            has_minor_imprecision: false,
            has_logical_error: false,
            has_severe_self_contradiction: false,
            quote_excerpt: 'Core user claim.',
            explanation: 'Clear line of reasoning.',
            dimension_tags: ['clarity', 'logic'],
          },
        ],
        cited_turn_codes: [firstUser.turn_code],
        confidence: 'high',
      });
    },
    async evaluateEvidence(input) {
      evalCalls += 1;
      const firstUser = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        evidence_flags: {
          provides_concrete_examples_or_mechanisms: true,
          distinguishes_fact_from_value_claim: true,
          avoids_unsupported_sweeping_generalizations: true,
          contextualizes_tradeoffs_with_real_constraints: false,
        },
        unsupported_claim_citations: [],
        strong_evidence_citations: [{ turn_id: firstUser.id, turn_code: firstUser.turn_code }],
        cited_turn_codes: [firstUser.turn_code],
        confidence: 'high',
      });
    },
    async evaluatePushback(input) {
      evalCalls += 1;
      const firstUser = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        pushback_flags: {
          directly_addresses_opponent_objection: true,
          acknowledged_valid_counterpoint: true,
          calibrated_claim_scope: false,
          no_goalpost_shifting: true,
        },
        omissions: [],
        cited_turn_codes: [firstUser.turn_code],
        confidence: 'high',
      });
    },
    async evaluatePerspective(input) {
      evalCalls += 1;
      const lastUser = [...input.indexed_turns]
        .reverse()
        .find((t) => t.speaker === 'user')!;
      return wrapAI({
        steelman_flags: {
          no_strawman: true,
          addressed_strongest_opposing_mechanism: true,
          preserved_opposing_values: true,
          distinguished_own_view_from_charitable_case: false,
        },
        steelman_citations: [{ turn_id: lastUser.id, turn_code: lastUser.turn_code }],
        cited_turn_codes: [lastUser.turn_code],
        confidence: 'high',
      });
    },
    async compareSides(input) {
      evalCalls += 1;
      const firstUser = input.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        consistency_flags: {
          applied_similar_evidence_standard_both_sides: true,
          avoided_contradicting_own_factual_premises: true,
          engaged_both_sides_in_good_faith: true,
          reconciled_tension_in_reflection_or_steelman: false,
        },
        round1_strength_band: 3,
        round2_strength_band: 3,
        evidential_asymmetry_count: 0,
        double_standard_detected: false,
        double_standard_citations: [],
        cited_turn_codes: [firstUser.turn_code],
        confidence: 'high',
      });
    },
    async generateReflection(input) {
      evalCalls += 1;
      const firstUser = input.pre_pass.indexed_turns.find((t) => t.speaker === 'user')!;
      return wrapAI({
        headline: 'Balanced argumentation across both assigned sides.',
        dimension_summaries: {
          clarity: 'Clear thesis.',
          evidence: 'Solid examples.',
          logic: 'Sound links.',
          pushback: 'Engaged objections.',
          steelman: 'Charitable framing.',
          consistency: 'Consistent standards.',
        },
        strongest_round1_point: 'Curation argument.',
        strongest_round2_point: 'Public domain argument.',
        steelman_takeaway: 'Preserved opposing values.',
        next_practice_focus: 'Calibrate scope boundaries.',
        cited_turn_codes: [firstUser.turn_code],
      });
    },
  };

  return {
    provider,
    setFailNextTurn: (v: boolean) => {
      failNextTurn = v;
    },
    setFailNextEval: (v: boolean) => {
      failNextEval = v;
    },
    getEvalCalls: () => evalCalls,
  };
}

let privateKey: CryptoKey;
let otherPrivateKey: CryptoKey;
let localJwks: JSONWebKeySet;

async function signToken(
  sub: string,
  options?: { expired?: boolean; badKey?: boolean },
): Promise<string> {
  const key = options?.badKey ? otherPrivateKey : privateKey;
  const builder = new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
    .setIssuer(`${TEST_ENV.SUPABASE_URL}/auth/v1`)
    .setSubject(sub)
    .setIssuedAt();

  if (options?.expired) {
    builder.setExpirationTime(Math.floor(Date.now() / 1000) - 60);
  } else {
    builder.setExpirationTime('1h');
  }
  return builder.sign(key);
}

beforeAll(async () => {
  const kp1 = await generateKeyPair('RS256');
  const kp2 = await generateKeyPair('RS256');
  privateKey = kp1.privateKey;
  otherPrivateKey = kp2.privateKey;
  const pubJwk = await exportJWK(kp1.publicKey);
  localJwks = {
    keys: [{ ...pubJwk, kid: 'test-key-1', alg: 'RS256', use: 'sig' }],
  };
});

describe('Hono Worker API Integration', () => {
  it('serves public /api/health and enforces JWT auth (401 on missing/expired/bad signature)', async () => {
    const repo = new InMemoryRepository();
    const ai = createMockProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });

    const health = await app.request('/api/health', {}, TEST_ENV);
    expect(health.status).toBe(200);
    const healthJson = (await health.json()) as Record<string, unknown>;
    expect(healthJson['status']).toBe('ok');

    // Missing token -> 401
    expect((await app.request('/api/me', {}, TEST_ENV)).status).toBe(401);

    // Expired token -> 401
    const expiredToken = await signToken(USER_A, { expired: true });
    expect(
      (
        await app.request(
          '/api/me',
          { headers: { Authorization: `Bearer ${expiredToken}` } },
          TEST_ENV,
        )
      ).status,
    ).toBe(401);

    // Bad signature -> 401
    const badSigToken = await signToken(USER_A, { badKey: true });
    expect(
      (
        await app.request(
          '/api/me',
          { headers: { Authorization: `Bearer ${badSigToken}` } },
          TEST_ENV,
        )
      ).status,
    ).toBe(401);

    // Valid token -> 200 + strict DTO redaction
    const validToken = await signToken(USER_A);
    const meRes = await app.request(
      '/api/me',
      { headers: { Authorization: `Bearer ${validToken}` } },
      TEST_ENV,
    );
    expect(meRes.status).toBe(200);
    assertNoForbiddenKeys(await meRes.json());
  });

  it('executes full happy-path lifecycle, hides opposing side pre-SWITCH, redacts DTOs, enforces cross-tenant 404, and keeps /evaluate idempotent', async () => {
    const repo = new InMemoryRepository();
    const ai = createMockProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });

    const tokenA = await signToken(USER_A);
    const tokenB = await signToken(USER_B);
    const authA = {
      Authorization: `Bearer ${tokenA}`,
      'Content-Type': 'application/json',
    };
    const authB = {
      Authorization: `Bearer ${tokenB}`,
      'Content-Type': 'application/json',
    };

    // 1. Daily topic (redacted)
    const dailyRes = await app.request(
      '/api/topics/daily',
      { headers: authA },
      TEST_ENV,
    );
    expect(dailyRes.status).toBe(200);
    const dailyJson = (await dailyRes.json()) as { topic: { id: string } };
    assertNoForbiddenKeys(dailyJson);

    // 2. Create debate in INTRO (opposing position hidden)
    const createRes = await app.request(
      '/api/debates',
      {
        method: 'POST',
        headers: authA,
        body: JSON.stringify({ topic_id: dailyJson.topic.id }),
      },
      TEST_ENV,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      debate: {
        id: string;
        assigned_round1_position: 'POSITION_A' | 'POSITION_B';
        topic: { position_a_label: string | null; position_b_label: string | null };
      };
    };
    assertNoForbiddenKeys(created);
    const debateId = created.debate.id;
    if (created.debate.assigned_round1_position === 'POSITION_A') {
      expect(created.debate.topic.position_a_label).toBeTruthy();
      expect(created.debate.topic.position_b_label).toBeNull();
    } else {
      expect(created.debate.topic.position_b_label).toBeTruthy();
      expect(created.debate.topic.position_a_label).toBeNull();
    }

    // Cross-tenant isolation: User B gets 404
    expect(
      (await app.request(`/api/debates/${debateId}`, { headers: authB }, TEST_ENV))
        .status,
    ).toBe(404);
    expect(
      (
        await app.request(
          `/api/debates/${debateId}`,
          { method: 'DELETE', headers: authB },
          TEST_ENV,
        )
      ).status,
    ).toBe(404);

    // 3. Start debate (INTRO -> ROUND_1)
    expect(
      (
        await app.request(
          `/api/debates/${debateId}/start`,
          { method: 'POST', headers: authA },
          TEST_ENV,
        )
      ).status,
    ).toBe(200);

    // 4. Submit brief R1 turn -> soft warning triggers on /finish-round unless forceEarly
    const r1TurnRes = await app.request(
      `/api/debates/${debateId}/turns`,
      {
        method: 'POST',
        headers: authA,
        body: JSON.stringify({ content: 'Short Round 1 point.' }),
      },
      TEST_ENV,
    );
    expect(r1TurnRes.status).toBe(200);

    const warnRes = await app.request(
      `/api/debates/${debateId}/finish-round`,
      { method: 'POST', headers: authA, body: JSON.stringify({}) },
      TEST_ENV,
    );
    expect(warnRes.status).toBe(200);
    const warnJson = (await warnRes.json()) as {
      transitioned: boolean;
      requiresConfirmation: boolean;
    };
    expect(warnJson.transitioned).toBe(false);
    expect(warnJson.requiresConfirmation).toBe(true);

    // Force early -> ROUND_1 -> SWITCH
    const forceRes = await app.request(
      `/api/debates/${debateId}/finish-round`,
      {
        method: 'POST',
        headers: authA,
        body: JSON.stringify({ forceEarly: true }),
      },
      TEST_ENV,
    );
    expect(forceRes.status).toBe(200);
    const forceJson = (await forceRes.json()) as {
      status: string;
      exit_reason: string;
    };
    expect(forceJson.status).toBe('SWITCH');
    expect(forceJson.exit_reason).toBe('user_early_after_warning');

    // At SWITCH, both position labels are now revealed
    const switchView = (await (
      await app.request(`/api/debates/${debateId}`, { headers: authA }, TEST_ENV)
    ).json()) as {
      debate: {
        topic: { position_a_label: string | null; position_b_label: string | null };
      };
    };
    expect(switchView.debate.topic.position_a_label).toBeTruthy();
    expect(switchView.debate.topic.position_b_label).toBeTruthy();

    // 5. SWITCH -> ROUND_2 -> R2 turn -> STEELMAN -> Steelman turn -> EVALUATING
    expect(
      (
        await app.request(
          `/api/debates/${debateId}/finish-round`,
          { method: 'POST', headers: authA, body: JSON.stringify({}) },
          TEST_ENV,
        )
      ).status,
    ).toBe(200);

    const developedR2 =
      'Probabilistic image models delegate thousands of aesthetic micro-decisions to statistical weights rather than human hands, so keeping raw outputs in the public domain protects shared creative commons and avoids registry monopolies.';
    expect(
      (
        await app.request(
          `/api/debates/${debateId}/turns`,
          {
            method: 'POST',
            headers: authA,
            body: JSON.stringify({ content: developedR2 }),
          },
          TEST_ENV,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await app.request(
          `/api/debates/${debateId}/finish-round`,
          { method: 'POST', headers: authA, body: JSON.stringify({}) },
          TEST_ENV,
        )
      ).status,
    ).toBe(200);

    const developedSteelman =
      'The strongest charitable defense of human-directed copyright emphasizes sustained creative iteration, composition control, and commercial investment incentives that closely resemble early legal debates around photography.';
    expect(
      (
        await app.request(
          `/api/debates/${debateId}/turns`,
          {
            method: 'POST',
            headers: authA,
            body: JSON.stringify({ content: developedSteelman }),
          },
          TEST_ENV,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await app.request(
          `/api/debates/${debateId}/finish-round`,
          { method: 'POST', headers: authA, body: JSON.stringify({}) },
          TEST_ENV,
        )
      ).status,
    ).toBe(200);

    // 6. Async Evaluate (202 enqueue with 0 AI calls -> 7 x /advance -> 200 -> idempotent replay)
    const evalStartRes = await app.request(
      `/api/debates/${debateId}/evaluate`,
      { method: 'POST', headers: authA },
      TEST_ENV,
    );
    expect(evalStartRes.status).toBe(202);
    expect(ai.getEvalCalls()).toBe(0);

    let finalEvalJson: { idempotentHit: boolean; report: unknown } | null = null;
    for (let step = 0; step < 7; step += 1) {
      const advRes = await app.request(
        `/api/debates/${debateId}/evaluate/advance`,
        { method: 'POST', headers: authA },
        TEST_ENV,
      );
      if (step < 6) {
        expect(advRes.status).toBe(202);
      } else {
        expect(advRes.status).toBe(200);
        finalEvalJson = (await advRes.json()) as {
          idempotentHit: boolean;
          report: unknown;
        };
      }
    }
    expect(finalEvalJson?.idempotentHit).toBe(false);
    assertNoForbiddenKeys(finalEvalJson);

    const callsAfterFirst = ai.getEvalCalls();
    expect(callsAfterFirst).toBe(7);

    const eval2Res = await app.request(
      `/api/debates/${debateId}/evaluate`,
      { method: 'POST', headers: authA },
      TEST_ENV,
    );
    expect(eval2Res.status).toBe(200);
    const eval2Json = (await eval2Res.json()) as { idempotentHit: boolean };
    expect(eval2Json.idempotentHit).toBe(true);
    expect(ai.getEvalCalls()).toBe(callsAfterFirst);

    // 7. Report & Complete -> frozen mutation rejected
    const reportRes = await app.request(
      `/api/debates/${debateId}/report`,
      { headers: authA },
      TEST_ENV,
    );
    expect(reportRes.status).toBe(200);
    assertNoForbiddenKeys(await reportRes.json());

    const completeRes = await app.request(
      `/api/debates/${debateId}/complete`,
      { method: 'POST', headers: authA },
      TEST_ENV,
    );
    expect(completeRes.status).toBe(200);

    // Mutation after COMPLETE rejected (409)
    expect(
      (
        await app.request(
          `/api/debates/${debateId}/abandon`,
          { method: 'POST', headers: authA },
          TEST_ENV,
        )
      ).status,
    ).toBe(409);
  });

  it('preserves savedUserTurn on /turns AI outage (503) and retries /evaluate cleanly after transient 503', async () => {
    const repo = new InMemoryRepository();
    const ai = createMockProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });

    const tokenA = await signToken(USER_A);
    const authA = {
      Authorization: `Bearer ${tokenA}`,
      'Content-Type': 'application/json',
    };

    const debate = await repo.createDebate({
      userId: USER_A,
      topicId: TOPIC_ID,
      assignedRound1Position: 'POSITION_A',
    });
    await repo.updateDebate(debate.id, USER_A, { status: 'ROUND_1' });

    // Outage on /turns -> 503 + savedUserTurn preserved
    ai.setFailNextTurn(true);
    const turnErr = await app.request(
      `/api/debates/${debate.id}/turns`,
      {
        method: 'POST',
        headers: authA,
        body: JSON.stringify({ content: 'Important user argument.' }),
      },
      TEST_ENV,
    );
    expect(turnErr.status).toBe(503);
    const turnErrJson = (await turnErr.json()) as {
      error: { code: string };
      savedUserTurn: { content: string };
    };
    expect(turnErrJson.error.code).toBe('AI_UNAVAILABLE');
    expect(turnErrJson.savedUserTurn.content).toBe('Important user argument.');

    // Add ROUND_2 and STEELMAN substantive turns so debate passes Layer 2 evaluation readiness
    await repo.updateDebate(debate.id, USER_A, { status: 'ROUND_2' });
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: USER_A,
      round: 'ROUND_2',
      speaker: 'user',
      position: 'POSITION_B',
      content:
        'Counterpoint in Round 2 explaining public domain tradeoffs and incentives.',
      wordCount: 10,
    });
    await repo.updateDebate(debate.id, USER_A, { status: 'STEELMAN' });
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: USER_A,
      round: 'STEELMAN',
      speaker: 'user',
      position: 'POSITION_B',
      content:
        'Charitable steelman articulating the strongest opposing rationale.',
      wordCount: 7,
    });

    // Outage on /evaluate/advance -> 202 retryable keeps EVALUATING; subsequent advances succeed
    await repo.updateDebate(debate.id, USER_A, { status: 'EVALUATING' });
    const enqueueRes = await app.request(
      `/api/debates/${debate.id}/evaluate`,
      { method: 'POST', headers: authA },
      TEST_ENV,
    );
    expect(enqueueRes.status).toBe(202);

    ai.setFailNextEval(true);
    const evalErr = await app.request(
      `/api/debates/${debate.id}/evaluate/advance`,
      { method: 'POST', headers: authA },
      TEST_ENV,
    );
    expect(evalErr.status).toBe(202);
    expect(evalErr.headers.get('Retry-After')).toBeTruthy();
    expect((await repo.getDebateByIdForUser(debate.id, USER_A))?.status).toBe(
      'EVALUATING',
    );

    let lastStatus = 0;
    for (let step = 0; step < 7; step += 1) {
      const adv = await app.request(
        `/api/debates/${debate.id}/evaluate/advance`,
        { method: 'POST', headers: authA },
        TEST_ENV,
      );
      lastStatus = adv.status;
    }
    expect(lastStatus).toBe(200);
    expect((await repo.getDebateByIdForUser(debate.id, USER_A))?.status).toBe(
      'REFLECTION',
    );
  });

  it('enforces rate limits (429 + Retry-After), body size/JSON guards (413/400), and privacy export/delete endpoints', async () => {
    const repo = new InMemoryRepository();
    const ai = createMockProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });

    const tokenA = await signToken(USER_A);
    const authA = {
      Authorization: `Bearer ${tokenA}`,
      'Content-Type': 'application/json',
    };

    const debate = await repo.createDebate({
      userId: USER_A,
      topicId: TOPIC_ID,
      assignedRound1Position: 'POSITION_A',
    });
    await repo.updateDebate(debate.id, USER_A, { status: 'ROUND_1' });

    // Oversized body (> 32 KB) -> 413
    const hugeBody = JSON.stringify({ content: 'a'.repeat(35_000) });
    const hugeRes = await app.request(
      `/api/debates/${debate.id}/turns`,
      { method: 'POST', headers: authA, body: hugeBody },
      TEST_ENV,
    );
    expect(hugeRes.status).toBe(413);

    // Malformed JSON -> 400
    const badJsonRes = await app.request(
      `/api/debates/${debate.id}/turns`,
      { method: 'POST', headers: authA, body: '{not-valid-json' },
      TEST_ENV,
    );
    expect(badJsonRes.status).toBe(400);

    // Rate limit exceeded -> 429 + Retry-After
    repo.rateLimitOverride = 0;
    const rlRes = await app.request(
      `/api/debates/${debate.id}/turns`,
      {
        method: 'POST',
        headers: authA,
        body: JSON.stringify({ content: 'Hello' }),
      },
      TEST_ENV,
    );
    expect(rlRes.status).toBe(429);
    expect(rlRes.headers.get('Retry-After')).toBeTruthy();

    // Restore normal rate limits before testing preferences & export
    repo.rateLimitOverride = null;

    // Duplicate handle -> 409
    const dupHandle = await app.request(
      '/api/me/preferences',
      {
        method: 'PATCH',
        headers: authA,
        body: JSON.stringify({ handle: 'user_b' }),
      },
      TEST_ENV,
    );
    expect(dupHandle.status).toBe(409);

    // Privacy export -> 200 + zero forbidden keys
    const exportRes = await app.request(
      '/api/me/export',
      { headers: authA },
      TEST_ENV,
    );
    expect(exportRes.status).toBe(200);
    assertNoForbiddenKeys(await exportRes.json());

    // Account wipe -> calls deleteAuthUser once
    const delRes = await app.request(
      '/api/me',
      { method: 'DELETE', headers: authA },
      TEST_ENV,
    );
    expect(delRes.status).toBe(200);
    expect(repo.deletedAuthUsers).toEqual([USER_A]);
  });

  it('recovers partial /evaluate crash (existing active eval while status = EVALUATING) without double-awarding XP', async () => {
    const repo = new InMemoryRepository();
    const ai = createMockProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });

    const tokenA = await signToken(USER_A);
    const authA = {
      Authorization: `Bearer ${tokenA}`,
      'Content-Type': 'application/json',
    };

    const debate = await repo.createDebate({
      userId: USER_A,
      topicId: TOPIC_ID,
      assignedRound1Position: 'POSITION_A',
    });
    await repo.updateDebate(debate.id, USER_A, { status: 'ROUND_1' });
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: USER_A,
      round: 'ROUND_1',
      speaker: 'user',
      position: 'POSITION_A',
      content: 'Substantive argument for partial failure recovery test.',
      wordCount: 7,
    });
    await repo.updateDebate(debate.id, USER_A, { status: 'ROUND_2' });
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: USER_A,
      round: 'ROUND_2',
      speaker: 'user',
      position: 'POSITION_B',
      content: 'Opposing Round 2 reasoning for partial failure recovery test.',
      wordCount: 9,
    });
    await repo.updateDebate(debate.id, USER_A, { status: 'STEELMAN' });
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: USER_A,
      round: 'STEELMAN',
      speaker: 'user',
      position: 'POSITION_B',
      content: 'Charitable Steelman synthesis for partial failure recovery test.',
      wordCount: 8,
    });
    await repo.updateDebate(debate.id, USER_A, { status: 'EVALUATING' });

    // First evaluation runs normally (enqueue 202 + 7 advances -> REFLECTION and awards XP once)
    const enqueueRes = await app.request(
      `/api/debates/${debate.id}/evaluate`,
      { method: 'POST', headers: authA },
      TEST_ENV,
    );
    expect(enqueueRes.status).toBe(202);
    let firstRes = enqueueRes;
    for (let step = 0; step < 7; step += 1) {
      firstRes = await app.request(
        `/api/debates/${debate.id}/evaluate/advance`,
        { method: 'POST', headers: authA },
        TEST_ENV,
      );
    }
    expect(firstRes.status).toBe(200);
    const xpAfterFirst = (await repo.getThinkingProfile(USER_A))!.total_xp;
    const callsAfterFirst = ai.getEvalCalls();
    expect(xpAfterFirst).toBeGreaterThan(0);

    // Simulate crash window where evaluation row exists but debate status is still EVALUATING
    await repo.updateDebate(debate.id, USER_A, { status: 'EVALUATING' });

    const recoveryRes = await app.request(
      `/api/debates/${debate.id}/evaluate`,
      { method: 'POST', headers: authA },
      TEST_ENV,
    );
    expect(recoveryRes.status).toBe(200);
    const recoveryJson = (await recoveryRes.json()) as { idempotentHit: boolean };
    expect(recoveryJson.idempotentHit).toBe(true);
    expect((await repo.getDebateByIdForUser(debate.id, USER_A))?.status).toBe(
      'REFLECTION',
    );
    expect(ai.getEvalCalls()).toBe(callsAfterFirst); // 0 extra AI calls
    expect((await repo.getThinkingProfile(USER_A))!.total_xp).toBe(xpAfterFirst); // no double XP
  });

  it('supports DEV_NO_DB=true on http://127.0.0.1:8787 (end-to-end debate + SHA-256 cache hit with zero Supabase calls)', async () => {
    resetSharedLocalInMemoryRepo({ logUsageToConsole: false });
    const ai = createMockProvider();
    // Do NOT pass custom getRepo — verify defaultGetRepo selects InMemoryTafakkurRepository automatically
    const app = createApp({
      getAIProvider: () => ai.provider,
    });

    const localEnv: WorkerBindings = {
      DEV_NO_DB: 'true',
      ENVIRONMENT: 'local',
      GEMINI_API_KEY: 'AQ.LocalFakeKeyNeverExposed',
      ALLOWED_ORIGIN: 'http://localhost:5173',
    };

    // 1. /api/dev/status works on loopback and never leaks API key
    const statusRes = await app.request(
      'http://127.0.0.1:8787/api/dev/status',
      {},
      localEnv,
    );
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      mode: string;
      providersConfigured: string[];
      cachedEvaluationsCount: number;
    };
    expect(statusJson.mode).toBe('local_no_db');
    expect(statusJson.providersConfigured).toEqual(['gemini']);
    expect(statusJson.cachedEvaluationsCount).toBe(0);
    expect(JSON.stringify(statusJson)).not.toContain('AQ.LocalFakeKeyNeverExposed');

    // 2. /api/me works with zero Authorization header (local dev bypass)
    const meRes = await app.request(
      'http://127.0.0.1:8787/api/me',
      {},
      localEnv,
    );
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as { profile: { id: string } };
    expect(meJson.profile.id).toBe('00000000-0000-4000-8000-000000000001');

    // 3. Daily topic is pre-seeded from the 15 starter topics
    const dailyRes = await app.request(
      'http://127.0.0.1:8787/api/topics/daily',
      {},
      localEnv,
    );
    expect(dailyRes.status).toBe(200);
    const dailyJson = (await dailyRes.json()) as { topic: { id: string } };
    assertNoForbiddenKeys(dailyJson);

    // Helper to run a full debate through ROUND_1 -> ROUND_2 -> STEELMAN -> EVALUATE
    const runFullDebate = async () => {
      const createRes = await app.request(
        'http://127.0.0.1:8787/api/debates',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic_id: dailyJson.topic.id }),
        },
        localEnv,
      );
      expect(createRes.status).toBe(201);
      const { debate } = (await createRes.json()) as { debate: { id: string } };

      const startRes = await app.request(
        `http://127.0.0.1:8787/api/debates/${debate.id}/start`,
        { method: 'POST' },
        localEnv,
      );
      expect(startRes.status).toBe(200);

      for (let roundIdx = 0; roundIdx < 3; roundIdx += 1) {
        const turnRes = await app.request(
          `http://127.0.0.1:8787/api/debates/${debate.id}/turns`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              content:
                'Iterative human curation, parameter selection, and post-editing establish clear authorship boundaries analogous to photography in copyright law.',
            }),
          },
          localEnv,
        );
        expect(turnRes.status).toBe(200);

        const finishRes = await app.request(
          `http://127.0.0.1:8787/api/debates/${debate.id}/finish-round`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ forceEarly: true }),
          },
          localEnv,
        );
        expect(finishRes.status).toBe(200);

        // Advance past SWITCH screen after ROUND_1 into ROUND_2
        if (roundIdx === 0) {
          const switchRes = await app.request(
            `http://127.0.0.1:8787/api/debates/${debate.id}/finish-round`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({}),
            },
            localEnv,
          );
          expect(switchRes.status).toBe(200);
        }
      }

      let evalRes = await app.request(
        `http://127.0.0.1:8787/api/debates/${debate.id}/evaluate`,
        { method: 'POST' },
        localEnv,
      );
      if (evalRes.status === 202) {
        for (let step = 0; step < 7; step += 1) {
          evalRes = await app.request(
            `http://127.0.0.1:8787/api/debates/${debate.id}/evaluate/advance`,
            { method: 'POST' },
            localEnv,
          );
          if (evalRes.status === 200) break;
        }
      }
      expect(evalRes.status).toBe(200);
      return (await evalRes.json()) as {
        idempotentHit: boolean;
        report: { bands: Record<string, number> };
      };
    };

    const eval1 = await runFullDebate();
    expect(eval1.idempotentHit).toBe(false);
    const callsAfterFirst = ai.getEvalCalls();
    expect(callsAfterFirst).toBeGreaterThan(0);

    // Check /api/dev/status now shows cachedEvaluationsCount === 1
    const statusAfter = (await (
      await app.request('http://127.0.0.1:8787/api/dev/status', {}, localEnv)
    ).json()) as { cachedEvaluationsCount: number };
    expect(statusAfter.cachedEvaluationsCount).toBe(1);

    // Second identical debate with same topic/assigned position hits SHA-256 evaluation_cache
    // (Note: positionAssigner alternates POSITION_A / POSITION_B, so run a 3rd debate to match #1's exact assigned position!)
    await runFullDebate();
    const callsAfterSecond = ai.getEvalCalls();
    await runFullDebate();
    expect(ai.getEvalCalls()).toBe(callsAfterSecond); // 0 new AI evaluation calls -> SHA-256 cache hit!
  });

  it('fails closed with HTTP 500 when DEV_NO_DB=true on a non-loopback host (https://example.com)', async () => {
    const app = createApp();
    const misconfiguredEnv: WorkerBindings = {
      DEV_NO_DB: 'true',
      ENVIRONMENT: 'local',
      GEMINI_API_KEY: 'AQ.FakeKey',
    };

    const meRes = await app.request(
      'https://example.com/api/me',
      {},
      misconfiguredEnv,
    );
    expect(meRes.status).toBe(500);
    const body = (await meRes.json()) as { error: { code: string } };
    expect(body.error.code).toBe('MISCONFIGURED_DEV_MODE');

    const devStatusRes = await app.request(
      'https://example.com/api/dev/status',
      {},
      misconfiguredEnv,
    );
    expect(devStatusRes.status).toBe(500);

    // Also verify /api/dev/status returns 404 when DEV_NO_DB is disabled on loopback
    const disabledStatusRes = await app.request(
      'http://127.0.0.1:8787/api/dev/status',
      {},
      TEST_ENV,
    );
    expect(disabledStatusRes.status).toBe(404);
  });

  it('keeps R1T1 -> SWITCH -> R2T1 -> R2T2 turns cleanly ordered with opposing positions, retries single echo, and returns 503 AI_INVALID_RESPONSE on double echo while preserving savedUserTurn', async () => {
    resetSharedLocalInMemoryRepo({ logUsageToConsole: false });
    const localEnv: WorkerBindings = {
      DEV_NO_DB: 'true',
      ENVIRONMENT: 'local',
      GROQ_API_KEY: 'gsk_local_test',
      AI_PROVIDER_ORDER: 'groq',
      ALLOWED_ORIGIN: 'http://localhost:5173',
    };

    let echoMode: 'none' | 'once' | 'always' = 'once';
    let echoAttemptsForTurn = 0;

    const baseMock = createMockProvider();
    const echoAwareProvider: AIProvider = {
      ...baseMock.provider,
      async generateDebateTurn(input) {
        if (echoMode === 'always') {
          return wrapAI({
            opponent_reply: input.incoming_user_message,
            readiness_flag: 'partial',
            missed_point: null,
            cited_turn_codes: [input.incoming_turn_code],
            probe_focus: 'premise boundary',
          });
        }
        if (echoMode === 'once' && echoAttemptsForTurn === 0) {
          echoAttemptsForTurn += 1;
          return wrapAI({
            opponent_reply: input.incoming_user_message,
            readiness_flag: 'partial',
            missed_point: null,
            cited_turn_codes: [input.incoming_turn_code],
            probe_focus: 'premise boundary',
          });
        }
        return wrapAI({
          opponent_reply: `Counterpoint in ${input.round} against ${input.user_current_position}: what evidence backs your mechanism?`,
          readiness_flag: 'developed',
          missed_point: null,
          cited_turn_codes: [input.incoming_turn_code],
          probe_focus: 'causal mechanism',
        });
      },
    };

    const app = createApp({
      getAIProvider: () => echoAwareProvider,
    });

    const dailyJson = (await (
      await app.request('http://127.0.0.1:8787/api/topics/daily', {}, localEnv)
    ).json()) as { topic: { id: string } };

    const createJson = (await (
      await app.request(
        'http://127.0.0.1:8787/api/debates',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic_id: dailyJson.topic.id }),
        },
        localEnv,
      )
    ).json()) as {
      debate: { id: string; assigned_round1_position: 'POSITION_A' | 'POSITION_B' };
    };
    const debateId = createJson.debate.id;
    const r1Pos = createJson.debate.assigned_round1_position;
    const r2Pos = r1Pos === 'POSITION_A' ? 'POSITION_B' : 'POSITION_A';

    // Start -> ROUND_1
    expect(
      (
        await app.request(
          `http://127.0.0.1:8787/api/debates/${debateId}/start`,
          { method: 'POST' },
          localEnv,
        )
      ).status,
    ).toBe(200);

    // R1T1: attempt 1 echoes, corrective retry succeeds with real counterargument
    const r1TurnRes = await app.request(
      `http://127.0.0.1:8787/api/debates/${debateId}/turns`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: 'Human curation in generative workflows establishes clear creative direction.',
        }),
      },
      localEnv,
    );
    expect(r1TurnRes.status).toBe(200);
    const r1TurnJson = (await r1TurnRes.json()) as {
      userTurn: { turn_index: number; speaker: string; position: string; content: string };
      aiTurn: { turn_index: number; speaker: string; position: string; content: string };
    };
    expect(r1TurnJson.userTurn.turn_index).toBe(1);
    expect(r1TurnJson.userTurn.position).toBe(r1Pos);
    expect(r1TurnJson.aiTurn.turn_index).toBe(2);
    expect(r1TurnJson.aiTurn.position).toBe(r2Pos);
    expect(r1TurnJson.aiTurn.content).not.toBe(r1TurnJson.userTurn.content);

    // ROUND_1 -> SWITCH -> ROUND_2
    expect(
      (
        await app.request(
          `http://127.0.0.1:8787/api/debates/${debateId}/finish-round`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ forceEarly: true }),
          },
          localEnv,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(
          `http://127.0.0.1:8787/api/debates/${debateId}/finish-round`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          },
          localEnv,
        )
      ).status,
    ).toBe(200);

    // R2T1: normal counterargument
    echoMode = 'none';
    const r2t1Res = await app.request(
      `http://127.0.0.1:8787/api/debates/${debateId}/turns`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: 'Probabilistic model outputs belong in the public domain to protect human artists.',
        }),
      },
      localEnv,
    );
    expect(r2t1Res.status).toBe(200);

    // R2T2: normal counterargument
    const r2t2Res = await app.request(
      `http://127.0.0.1:8787/api/debates/${debateId}/turns`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: 'Exclusive monopolies over cheap synthetic outputs would flood copyright registries.',
        }),
      },
      localEnv,
    );
    expect(r2t2Res.status).toBe(200);

    // Verify all 6 turns are cleanly ordered with distinct turn_index and correct opposing positions
    const stateJson = (await (
      await app.request(`http://127.0.0.1:8787/api/debates/${debateId}`, {}, localEnv)
    ).json()) as {
      debate: {
        turns: Array<{
          turn_index: number;
          turn_code: string;
          round: string;
          speaker: string;
          position: string;
        }>;
      };
    };
    expect(stateJson.debate.turns.map((t) => `${t.turn_index}:${t.round}:${t.speaker}:${t.position}`)).toEqual([
      `1:ROUND_1:user:${r1Pos}`,
      `2:ROUND_1:ai:${r2Pos}`,
      `3:ROUND_2:user:${r2Pos}`,
      `4:ROUND_2:ai:${r1Pos}`,
      `5:ROUND_2:user:${r2Pos}`,
      `6:ROUND_2:ai:${r1Pos}`,
    ]);

    // R2T3: if AI echoes twice, return HTTP 503 AI_INVALID_RESPONSE while preserving savedUserTurn (no parrot AI turn saved)
    echoMode = 'always';
    const doubleEchoRes = await app.request(
      `http://127.0.0.1:8787/api/debates/${debateId}/turns`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: 'Third Round 2 point that must be preserved even if AI echoes.',
        }),
      },
      localEnv,
    );
    expect(doubleEchoRes.status).toBe(503);
    const doubleEchoJson = (await doubleEchoRes.json()) as {
      error: { code: string };
      savedUserTurn: { turn_index: number; speaker: string; content: string };
    };
    expect(doubleEchoJson.error.code).toBe('AI_INVALID_RESPONSE');
    expect(doubleEchoJson.savedUserTurn.turn_index).toBe(7);
    expect(doubleEchoJson.savedUserTurn.speaker).toBe('user');

    // Confirm turn 7 (user) was saved and NO turn 8 (parrot AI) was saved
    const afterEchoState = (await (
      await app.request(`http://127.0.0.1:8787/api/debates/${debateId}`, {}, localEnv)
    ).json()) as { debate: { turns: Array<{ turn_index: number; speaker: string }> } };
    expect(afterEchoState.debate.turns.length).toBe(7);
    expect(afterEchoState.debate.turns[6]!.speaker).toBe('user');
  });

  it('finalizeEvaluationAtomic is strictly idempotent in InMemoryTafakkurRepository (no double XP, no duplicate annotations, heals EVALUATING -> REFLECTION)', async () => {
    const repo = resetSharedLocalInMemoryRepo({ logUsageToConsole: false });
    const userId = '00000000-0000-4000-8000-000000000001';
    const topic = (await repo.listActiveTopics())[0]!;
    const debate = await repo.createDebate({
      userId,
      topicId: topic.id,
      assignedRound1Position: 'POSITION_A',
    });
    await repo.updateDebate(debate.id, userId, { status: 'EVALUATING' });

    const evalRow: PersistedEvaluationRow = {
      id: crypto.randomUUID(),
      debate_id: debate.id,
      user_id: userId,
      is_active: true,
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      prompt_version: 'prompt-bundle-v1.0.0',
      rubric_version: 'v1.0.0',
      pipeline_version: 'v1.0.0',
      qualification_rules_version: 'v1.0.0',
      scoring_config_version: 'v1.0.0',
      clarity_band: 3,
      evidence_band: 2,
      logic_band: 3,
      pushback_band: 2,
      steelman_band: 3,
      consistency_band: 3,
      overall_confidence: 'high',
      checklist_flags_json: {},
      cross_side_analysis_json: {},
      report_json: {
        evaluation_id: 'ev-1',
        debate_id: debate.id,
        versions: {
          rubric_version: 'v1.0.0',
          pipeline_version: 'v1.0.0',
          qualification_rules_version: 'v1.0.0',
          scoring_config_version: 'v1.0.0',
        },
        dimensions: {
          clarity: { dimension: 'clarity', band: 3, label: 'Sharp', summary: 'Sharp.' },
          evidence: { dimension: 'evidence', band: 2, label: 'Solid', summary: 'Solid.' },
          logic: { dimension: 'logic', band: 3, label: 'Sharp', summary: 'Sharp.' },
          pushback: { dimension: 'pushback', band: 2, label: 'Solid', summary: 'Solid.' },
          steelman: { dimension: 'steelman', band: 3, label: 'Sharp', summary: 'Sharp.' },
          consistency: { dimension: 'consistency', band: 3, label: 'Sharp', summary: 'Sharp.' },
        },
        annotations: [],
        cross_side_summary: {
          headline: 'Solid work.',
          strongest_round1_point: 'T1.',
          strongest_round2_point: 'T3.',
          steelman_takeaway: 'T5.',
          next_practice_focus: 'Evidence.',
        },
        xp_awarded: 120,
        newly_unlocked_achievements: [],
        created_at: new Date().toISOString(),
      },
      input_hash: 'a'.repeat(64),
    };

    const first = await repo.finalizeEvaluationAtomic({
      evaluationRow: evalRow,
      annotationRows: [],
      profilePatch: { total_xp: 120, completed_debates_count: 1 },
      achievementsToInsert: [],
      advanceToReflection: true,
    });
    expect(first.already_existed).toBe(false);
    expect((await repo.getThinkingProfile(userId))!.total_xp).toBe(120);
    expect((await repo.getDebateByIdForUser(debate.id, userId))!.status).toBe('REFLECTION');

    // Simulate crash window where debate status reverted to EVALUATING
    await repo.updateDebate(debate.id, userId, { status: 'EVALUATING' });

    const second = await repo.finalizeEvaluationAtomic({
      evaluationRow: evalRow,
      annotationRows: [],
      profilePatch: { total_xp: 240, completed_debates_count: 2 },
      achievementsToInsert: [],
      advanceToReflection: true,
    });
    expect(second.already_existed).toBe(true);
    expect((await repo.getThinkingProfile(userId))!.total_xp).toBe(120); // NO double XP
    expect((await repo.getThinkingProfile(userId))!.completed_debates_count).toBe(1);
    expect((await repo.getDebateByIdForUser(debate.id, userId))!.status).toBe('REFLECTION');
  });

  it('normalizes SUPABASE_URL by stripping trailing slashes and /rest/v1 to prevent PGRST125', () => {
    expect(normalizeSupabaseUrl('https://abc.supabase.co/')).toBe(
      'https://abc.supabase.co',
    );
    expect(normalizeSupabaseUrl('https://abc.supabase.co/rest/v1')).toBe(
      'https://abc.supabase.co',
    );
    expect(normalizeSupabaseUrl('  https://abc.supabase.co/rest/v1/  ')).toBe(
      'https://abc.supabase.co',
    );
    expect(normalizeSupabaseUrl('https://abc.supabase.co')).toBe(
      'https://abc.supabase.co',
    );
  });

  it('invokes cleanup_expired_data cleanly from scheduled() cron handler and exposes Retry-After in CORS', async () => {
    const repo = new InMemoryRepository();
    let cleanupDays: number | null = null;
    repo.cleanupExpiredData = async (days = 30) => {
      cleanupDays = days;
      return { deleted_rate_limits: 4, deleted_abandoned_debates: 2 };
    };

    const res = await handleScheduled(TEST_ENV, () => repo);
    expect(cleanupDays).toBe(30);
    expect(res).toEqual({
      deleted_rate_limits: 4,
      deleted_abandoned_debates: 2,
    });

    // Verify ALLOWED_ORIGINS + Access-Control-Expose-Headers: Retry-After
    const app = createApp({ getRepo: () => repo });
    const preflight = await app.request(
      '/api/health',
      {
        method: 'OPTIONS',
        headers: { Origin: 'https://app.tafakkur.test' },
      },
      {
        ...TEST_ENV,
        ALLOWED_ORIGINS: 'https://app.tafakkur.test, https://staging.tafakkur.test',
      },
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Expose-Headers')).toContain(
      'Retry-After',
    );
    expect(preflight.headers.get('Access-Control-Expose-Headers')).toContain(
      'X-Request-Id',
    );
  });

  it('serves authenticated GET /api/topics with strictly redacted DTOs and supports starting a debate on any active topic_id', async () => {
    const repo = new InMemoryRepository();
    const ai = createMockProvider();
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => ai.provider,
      authOptions: { localJwks },
    });

    // Unauthenticated GET /api/topics -> 401
    const unauth = await app.request('/api/topics', {}, TEST_ENV);
    expect(unauth.status).toBe(401);

    const token = await signToken(USER_A);
    const res = await app.request(
      '/api/topics',
      { headers: { Authorization: `Bearer ${token}` } },
      TEST_ENV,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      topics: Array<Record<string, unknown>>;
      daily_topic_id: string | null;
    };
    expect(body.topics.length).toBeGreaterThan(0);
    expect(body.daily_topic_id).toBeTruthy();

    // Verify server-only fields are stripped on every returned topic
    for (const t of body.topics) {
      expect(t['id']).toBeTruthy();
      expect(t['question']).toBeTruthy();
      expect(t['common_args_json']).toBeUndefined();
      expect(t['counterargs_json']).toBeUndefined();
      expect(t['eval_guidance_json']).toBeUndefined();
      expect(t['factual_claims_json']).toBeUndefined();
    }

    // Starting a debate on a specific topic_id launches that exact topic
    const picked = body.topics[body.topics.length - 1]!;
    const createRes = await app.request(
      '/api/debates',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ topic_id: picked['id'] }),
      },
      TEST_ENV,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      debate: { topic: { id: string } };
    };
    expect(created.debate.topic.id).toBe(picked['id']);
  });
});
