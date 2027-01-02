// =============================================================================
// Project TAFAKKUR — Thin Typed Supabase PostgREST + Auth Admin Client
// Uses native `fetch` (zero `@supabase/supabase-js` bloat, fast Workers startup).
// =============================================================================

import type {
  DebatePosition,
  Locale,
  ThinkingReportDTO,
} from '../../../shared/types/domain.js';
import type { FetchLike } from '../ai/openaiCompatClient.js';
import type { AIUsageLogRecord } from '../ai/types.js';
import { normalizeSupabaseUrl } from '../env.js';
import type { DebateHistorySummary } from '../engine/achievements.js';
import type { PersistedAnnotationRecord } from '../engine/aggregator.js';
import type {
  EvaluationCacheAdapter,
  EvaluationJobStage,
  EvaluationPipelineBundle,
  PersistedEvaluationRow,
} from '../pipeline/evaluationPipeline.js';
import {
  achievementCatalogIsolateCache,
  activeTopicsIsolateCache,
  ISOLATE_CACHE_TTLS,
  topicTranslationsIsolateCache,
} from './isolateCache.js';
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
  type TopicTranslationRecord,
  type TurnRecord,
  type UnlockedAchievementView,
  type UserProfileRecord,
} from './repository.js';

export interface SupabaseRestConfig {
  readonly supabaseUrl: string;
  readonly serviceRoleKey: string;
  readonly fetchImpl?: FetchLike;
}

/**
 * Strips personal identifiers and long raw personal quotes before persisting
 * canonical stage results into `evaluation_cache`.
 */
function sanitizeBundleForCache(
  bundle: EvaluationPipelineBundle,
): Record<string, unknown> {
  const safeAnnotations = bundle.annotationRows.map((a) => ({
    ...a,
    quote_excerpt: null,
  }));
  const safeReport: ThinkingReportDTO = {
    ...bundle.clientReport,
    annotations: bundle.clientReport.annotations.map((a) => ({
      ...a,
      quote_excerpt: null,
    })),
  };

  return {
    bands: {
      clarity: bundle.evaluationRow.clarity_band,
      evidence: bundle.evaluationRow.evidence_band,
      logic: bundle.evaluationRow.logic_band,
      pushback: bundle.evaluationRow.pushback_band,
      steelman: bundle.evaluationRow.steelman_band,
      consistency: bundle.evaluationRow.consistency_band,
    },
    overall_confidence: bundle.evaluationRow.overall_confidence,
    checklist_flags_json: bundle.evaluationRow.checklist_flags_json,
    cross_side_analysis_json: bundle.evaluationRow.cross_side_analysis_json,
    annotationRows: safeAnnotations,
    clientReport: safeReport,
    provider: bundle.evaluationRow.provider,
    model: bundle.evaluationRow.model,
    versions: {
      prompt_version: bundle.evaluationRow.prompt_version,
      rubric_version: bundle.evaluationRow.rubric_version,
      pipeline_version: bundle.evaluationRow.pipeline_version,
      qualification_rules_version:
        bundle.evaluationRow.qualification_rules_version,
      scoring_config_version: bundle.evaluationRow.scoring_config_version,
    },
  };
}

export class SupabaseRestRepository implements TafakkurRepository {
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;
  private readonly fetchImpl: FetchLike;
  private readonly useIsolateCache: boolean;

  constructor(config: SupabaseRestConfig) {
    this.baseUrl = normalizeSupabaseUrl(config.supabaseUrl);
    this.serviceRoleKey = config.serviceRoleKey;
    const providedFetch = config.fetchImpl;
    this.useIsolateCache = !providedFetch;
    this.fetchImpl = (input, init) =>
      providedFetch && providedFetch !== globalThis.fetch
        ? providedFetch(input, init)
        : globalThis.fetch(input, init);
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      apikey: this.serviceRoleKey,
      Authorization: `Bearer ${this.serviceRoleKey}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  private async restRequest<T>(
    path: string,
    init?: RequestInit & { extraHeaders?: Record<string, string> },
  ): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}/rest/v1/${path}`, {
      ...init,
      headers: this.headers(init?.extraHeaders),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (res.status === 409 || text.includes('23505')) {
        throw new RepositoryConflictError(
          `Unique constraint conflict on ${path}`,
        );
      }
      throw new Error(`PostgREST ${res.status} on ${path}: ${text.slice(0, 200)}`);
    }

    if (res.status === 204) {
      return undefined as T;
    }

    const text = await res.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  async getUserProfile(userId: string): Promise<UserProfileRecord | null> {
    const rows = await this.restRequest<UserProfileRecord[]>(
      `user_profiles?id=eq.${encodeURIComponent(userId)}&limit=1`,
    );
    return rows[0] ?? null;
  }

  async updateUserPreferences(
    userId: string,
    patch: {
      readonly handle?: string;
      readonly timezone?: string;
      readonly weekly_goal?: number;
      readonly locale?: Locale;
    },
  ): Promise<UserProfileRecord | null> {
    const body: Record<string, unknown> = {};
    if (patch.handle !== undefined) body['handle'] = patch.handle;
    if (patch.timezone !== undefined) body['timezone'] = patch.timezone;
    if (patch.weekly_goal !== undefined) {
      body['training_rhythm_target'] = patch.weekly_goal;
    }
    if (patch.locale !== undefined) body['locale'] = patch.locale;

    try {
      const rows = await this.restRequest<UserProfileRecord[]>(
        `user_profiles?id=eq.${encodeURIComponent(userId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(body),
          extraHeaders: { Prefer: 'return=representation' },
        },
      );
      return rows[0] ?? null;
    } catch (err) {
      // Graceful degradation if migration 008 (`user_profiles.locale`) has not been applied yet
      const msg = err instanceof Error ? err.message : '';
      if (
        patch.locale !== undefined &&
        (msg.includes('PGRST204') || msg.includes('locale'))
      ) {
        const fallbackBody = { ...body };
        delete fallbackBody['locale'];
        if (Object.keys(fallbackBody).length === 0) {
          const existing = await this.getUserProfile(userId);
          return existing ? { ...existing, locale: patch.locale } : null;
        }
        const rows = await this.restRequest<UserProfileRecord[]>(
          `user_profiles?id=eq.${encodeURIComponent(userId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(fallbackBody),
            extraHeaders: { Prefer: 'return=representation' },
          },
        );
        return rows[0] ? { ...rows[0], locale: patch.locale } : null;
      }
      throw err;
    }
  }

  async getThinkingProfile(
    userId: string,
  ): Promise<ThinkingProfileRecord | null> {
    const rows = await this.restRequest<ThinkingProfileRecord[]>(
      `thinking_profiles?user_id=eq.${encodeURIComponent(userId)}&limit=1`,
    );
    return rows[0] ?? null;
  }

  async updateThinkingProfile(
    userId: string,
    patch: Partial<ThinkingProfileRecord>,
  ): Promise<ThinkingProfileRecord> {
    const rows = await this.restRequest<ThinkingProfileRecord[]>(
      `thinking_profiles?user_id=eq.${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
        extraHeaders: { Prefer: 'return=representation' },
      },
    );
    if (!rows[0]) {
      throw new Error('Thinking profile not found for update.');
    }
    return rows[0];
  }

  async listUnlockedAchievements(
    userId: string,
  ): Promise<readonly UnlockedAchievementView[]> {
    interface JoinedRow {
      awarded_at: string;
      achievements: {
        code: UnlockedAchievementView['code'];
        name: string;
        rarity: UnlockedAchievementView['rarity'];
        public_description: string;
      };
    }

    const rows = await this.restRequest<JoinedRow[]>(
      `user_achievements?user_id=eq.${encodeURIComponent(userId)}&select=awarded_at,achievements(code,name,rarity,public_description)&order=awarded_at.desc`,
    );

    return rows.map((r) => ({
      code: r.achievements.code,
      name: r.achievements.name,
      rarity: r.achievements.rarity,
      public_description: r.achievements.public_description,
      unlocked_at: r.awarded_at,
    }));
  }

  async listAchievementCatalog(): Promise<readonly AchievementCatalogItem[]> {
    const cacheKey = `ach:${this.baseUrl}`;
    if (this.useIsolateCache) {
      const cached = achievementCatalogIsolateCache.get(cacheKey) as
        | readonly AchievementCatalogItem[]
        | undefined;
      if (cached) return cached;
    }

    const rows = await this.restRequest<AchievementCatalogItem[]>(
      'achievements?is_active=eq.true&select=id,code,name,rarity,public_description',
    );
    if (this.useIsolateCache) {
      achievementCatalogIsolateCache.set(
        cacheKey,
        rows,
        ISOLATE_CACHE_TTLS.ACHIEVEMENT_CATALOG_MS,
      );
    }
    return rows;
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
    if (items.length === 0) return;
    const payload = items.map((i) => ({
      user_id: userId,
      achievement_id: i.achievement_id,
      debate_id: i.debate_id,
      evaluation_id: i.evaluation_id,
      evidence_debate_ids: i.evidence_debate_ids,
    }));

    await this.restRequest<void>(
      'user_achievements?on_conflict=user_id,achievement_id',
      {
        method: 'POST',
        body: JSON.stringify(payload),
        extraHeaders: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      },
    );
  }

  async listActiveTopics(): Promise<readonly TopicRecord[]> {
    const cacheKey = `topics:${this.baseUrl}`;
    if (this.useIsolateCache) {
      const cached = activeTopicsIsolateCache.get(cacheKey) as
        | readonly TopicRecord[]
        | undefined;
      if (cached) return cached;
    }

    const rows = await this.restRequest<TopicRecord[]>(
      'topics?is_active=eq.true&order=slug.asc',
    );
    if (this.useIsolateCache) {
      activeTopicsIsolateCache.set(
        cacheKey,
        rows,
        ISOLATE_CACHE_TTLS.ACTIVE_TOPICS_MS,
      );
    }
    return rows;
  }

  async getTopicById(topicId: string): Promise<TopicRecord | null> {
    if (this.useIsolateCache) {
      const cacheKey = `topics:${this.baseUrl}`;
      const cachedList = activeTopicsIsolateCache.get(cacheKey) as
        | readonly TopicRecord[]
        | undefined;
      if (cachedList) {
        const hit = cachedList.find((t) => t.id === topicId);
        if (hit) return hit;
      }
    }

    const rows = await this.restRequest<TopicRecord[]>(
      `topics?id=eq.${encodeURIComponent(topicId)}&limit=1`,
    );
    return rows[0] ?? null;
  }

  async listTopicTranslations(
    locale: Locale,
  ): Promise<ReadonlyMap<string, TopicTranslationRecord>> {
    if (locale === 'en') {
      return new Map();
    }

    const cacheKey = `topic_tr:${this.baseUrl}:${locale}`;
    if (this.useIsolateCache) {
      const cached = topicTranslationsIsolateCache.get(cacheKey) as
        | ReadonlyMap<string, TopicTranslationRecord>
        | undefined;
      if (cached) return cached;
    }

    try {
      const rows = await this.restRequest<TopicTranslationRecord[]>(
        `topic_translations?locale=eq.${encodeURIComponent(locale)}&select=topic_id,locale,title,neutral_context,position_a_label,position_b_label,key_concepts_json,is_reviewed`,
      );
      const map = new Map<string, TopicTranslationRecord>();
      for (const r of rows) {
        map.set(r.topic_id, r);
      }
      if (this.useIsolateCache) {
        topicTranslationsIsolateCache.set(
          cacheKey,
          map,
          ISOLATE_CACHE_TTLS.ACTIVE_TOPICS_MS,
        );
      }
      return map;
    } catch (err) {
      // Graceful fallback to English if migration 008 table is not yet applied
      const msg = err instanceof Error ? err.message : '';
      if (
        msg.includes('404') ||
        msg.includes('PGRST205') ||
        msg.includes('topic_translations')
      ) {
        return new Map();
      }
      throw err;
    }
  }

  async getTopicTranslation(
    topicId: string,
    locale: Locale,
  ): Promise<TopicTranslationRecord | null> {
    if (locale === 'en') return null;
    const map = await this.listTopicTranslations(locale);
    return map.get(topicId) ?? null;
  }

  async getUserPositionHistoryCounts(
    userId: string,
  ): Promise<Readonly<Record<DebatePosition, number>>> {
    const rows = await this.restRequest<
      Array<{ assigned_round1_position: DebatePosition }>
    >(
      `debates?user_id=eq.${encodeURIComponent(userId)}&select=assigned_round1_position`,
    );
    let countA = 0;
    let countB = 0;
    for (const r of rows) {
      if (r.assigned_round1_position === 'POSITION_A') countA += 1;
      else countB += 1;
    }
    return { POSITION_A: countA, POSITION_B: countB };
  }

  async createDebate(input: {
    readonly userId: string;
    readonly topicId: string;
    readonly assignedRound1Position: DebatePosition;
    readonly locale?: Locale;
  }): Promise<DebateRecord> {
    const requestedLocale: Locale = input.locale ?? 'en';
    try {
      const rows = await this.restRequest<DebateRecord[]>('debates', {
        method: 'POST',
        body: JSON.stringify({
          user_id: input.userId,
          topic_id: input.topicId,
          assigned_round1_position: input.assignedRound1Position,
          status: 'INTRO',
          locale: requestedLocale,
        }),
        extraHeaders: { Prefer: 'return=representation' },
      });
      if (!rows[0]) throw new Error('Failed to create debate.');
      return rows[0];
    } catch (err) {
      // Graceful fallback if migration 008 (`debates.locale`) has not been applied yet
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('PGRST204') || msg.includes('locale')) {
        const rows = await this.restRequest<DebateRecord[]>('debates', {
          method: 'POST',
          body: JSON.stringify({
            user_id: input.userId,
            topic_id: input.topicId,
            assigned_round1_position: input.assignedRound1Position,
            status: 'INTRO',
          }),
          extraHeaders: { Prefer: 'return=representation' },
        });
        if (!rows[0]) throw new Error('Failed to create debate.');
        return { ...rows[0], locale: requestedLocale };
      }
      throw err;
    }
  }

  async listUserDebates(
    userId: string,
    limit: number,
    offset: number,
  ): Promise<readonly DebateRecord[]> {
    return this.restRequest<DebateRecord[]>(
      `debates?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=${limit}&offset=${offset}`,
    );
  }

  async getDebateByIdForUser(
    debateId: string,
    userId: string,
  ): Promise<DebateRecord | null> {
    const rows = await this.restRequest<DebateRecord[]>(
      `debates?id=eq.${encodeURIComponent(debateId)}&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
    );
    return rows[0] ?? null;
  }

  async updateDebate(
    debateId: string,
    userId: string,
    patch: Partial<DebateRecord>,
  ): Promise<DebateRecord> {
    const rows = await this.restRequest<DebateRecord[]>(
      `debates?id=eq.${encodeURIComponent(debateId)}&user_id=eq.${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
        extraHeaders: { Prefer: 'return=representation' },
      },
    );
    if (!rows[0]) throw new Error('Debate not found for update.');
    return rows[0];
  }

  async deleteDebate(debateId: string, userId: string): Promise<boolean> {
    const rows = await this.restRequest<Array<{ id: string }>>(
      `debates?id=eq.${encodeURIComponent(debateId)}&user_id=eq.${encodeURIComponent(userId)}`,
      {
        method: 'DELETE',
        extraHeaders: { Prefer: 'return=representation' },
      },
    );
    return rows.length > 0;
  }

  async listTurnsForDebate(
    debateId: string,
    userId: string,
  ): Promise<readonly TurnRecord[]> {
    return this.restRequest<TurnRecord[]>(
      `turns?debate_id=eq.${encodeURIComponent(debateId)}&user_id=eq.${encodeURIComponent(userId)}&order=turn_index.asc`,
    );
  }

  async appendDebateTurn(input: AppendTurnInput): Promise<TurnRecord> {
    return this.restRequest<TurnRecord>('rpc/append_debate_turn', {
      method: 'POST',
      body: JSON.stringify({
        p_debate_id: input.debateId,
        p_user_id: input.userId,
        p_round: input.round,
        p_speaker: input.speaker,
        p_position: input.position,
        p_content: input.content,
        p_word_count: input.wordCount,
        p_readiness_flag: input.readinessFlag ?? null,
        p_challenge_type: input.challengeType ?? null,
        p_missed_point: input.missedPoint ?? null,
        p_provider: input.provider ?? null,
        p_model_used: input.modelUsed ?? null,
        p_prompt_version: input.promptVersion ?? null,
      }),
    });
  }

  async getActiveEvaluation(
    debateId: string,
    userId: string,
  ): Promise<StoredEvaluationRecord | null> {
    interface RawEvalRow {
      id: string;
      debate_id: string;
      user_id: string;
      is_active: boolean;
      clarity_band: StoredEvaluationRecord['bands']['clarity'];
      evidence_band: StoredEvaluationRecord['bands']['evidence'];
      logic_band: StoredEvaluationRecord['bands']['logic'];
      pushback_band: StoredEvaluationRecord['bands']['pushback'];
      steelman_band: StoredEvaluationRecord['bands']['steelman'];
      consistency_band: StoredEvaluationRecord['bands']['consistency'];
      overall_confidence: StoredEvaluationRecord['overall_confidence'];
      report_json: ThinkingReportDTO;
      created_at: string;
    }

    const rows = await this.restRequest<RawEvalRow[]>(
      `evaluations?debate_id=eq.${encodeURIComponent(debateId)}&user_id=eq.${encodeURIComponent(userId)}&is_active=eq.true&limit=1`,
    );
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      debate_id: r.debate_id,
      user_id: r.user_id,
      is_active: r.is_active,
      bands: {
        clarity: r.clarity_band,
        evidence: r.evidence_band,
        logic: r.logic_band,
        pushback: r.pushback_band,
        steelman: r.steelman_band,
        consistency: r.consistency_band,
      },
      overall_confidence: r.overall_confidence,
      report_json: r.report_json,
      created_at: r.created_at,
    };
  }

  async listActiveEvaluationsForUser(
    userId: string,
  ): Promise<readonly StoredEvaluationRecord[]> {
    interface RawEvalRow {
      id: string;
      debate_id: string;
      user_id: string;
      is_active: boolean;
      clarity_band: StoredEvaluationRecord['bands']['clarity'];
      evidence_band: StoredEvaluationRecord['bands']['evidence'];
      logic_band: StoredEvaluationRecord['bands']['logic'];
      pushback_band: StoredEvaluationRecord['bands']['pushback'];
      steelman_band: StoredEvaluationRecord['bands']['steelman'];
      consistency_band: StoredEvaluationRecord['bands']['consistency'];
      overall_confidence: StoredEvaluationRecord['overall_confidence'];
      report_json: ThinkingReportDTO;
      created_at: string;
    }

    const rows = await this.restRequest<RawEvalRow[]>(
      `evaluations?user_id=eq.${encodeURIComponent(userId)}&is_active=eq.true&order=created_at.desc`,
    );
    return rows.map((r) => ({
      id: r.id,
      debate_id: r.debate_id,
      user_id: r.user_id,
      is_active: r.is_active,
      bands: {
        clarity: r.clarity_band,
        evidence: r.evidence_band,
        logic: r.logic_band,
        pushback: r.pushback_band,
        steelman: r.steelman_band,
        consistency: r.consistency_band,
      },
      overall_confidence: r.overall_confidence,
      report_json: r.report_json,
      created_at: r.created_at,
    }));
  }

  async persistEvaluationAndAnnotations(input: {
    readonly evaluationRow: PersistedEvaluationRow;
    readonly annotationRows: readonly PersistedAnnotationRecord[];
  }): Promise<StoredEvaluationRecord> {
    // Idempotency guard: if a partial previous attempt already saved an active evaluation, return it
    const existing = await this.getActiveEvaluation(
      input.evaluationRow.debate_id,
      input.evaluationRow.user_id,
    );
    if (existing) {
      return existing;
    }

    await this.restRequest<unknown>('evaluations', {
      method: 'POST',
      body: JSON.stringify(input.evaluationRow),
      extraHeaders: { Prefer: 'return=minimal' },
    });

    if (input.annotationRows.length > 0) {
      const annPayload = input.annotationRows.map((a) => ({
        evaluation_id: input.evaluationRow.id,
        debate_id: input.evaluationRow.debate_id,
        user_id: input.evaluationRow.user_id,
        turn_id: a.turn_id,
        round: a.round,
        qualification: a.qualification,
        confidence: a.confidence,
        is_primary: a.is_primary,
        is_omission: a.is_omission,
        has_fallacy: a.has_fallacy,
        good_faith: a.good_faith,
        quote_excerpt: a.quote_excerpt,
        explanation: a.explanation,
        dimension_tags: a.dimension_tags,
      }));

      await this.restRequest<unknown>('argument_annotations', {
        method: 'POST',
        body: JSON.stringify(annPayload),
        extraHeaders: { Prefer: 'return=minimal' },
      });
    }

    const saved = await this.getActiveEvaluation(
      input.evaluationRow.debate_id,
      input.evaluationRow.user_id,
    );
    if (!saved) {
      throw new Error('Evaluation persisted but could not be read back.');
    }
    return saved;
  }

  async finalizeEvaluationAtomic(
    input: FinalizeEvaluationAtomicInput,
  ): Promise<FinalizeEvaluationAtomicResult> {
    const annPayload = input.annotationRows.map((a) => ({
      turn_id: a.turn_id,
      round: a.round,
      qualification: a.qualification,
      confidence: a.confidence,
      is_primary: a.is_primary,
      is_omission: a.is_omission,
      has_fallacy: a.has_fallacy,
      good_faith: a.good_faith,
      quote_excerpt: a.quote_excerpt,
      explanation: a.explanation,
      dimension_tags: a.dimension_tags,
    }));

    return this.restRequest<FinalizeEvaluationAtomicResult>(
      'rpc/finalize_evaluation_atomic',
      {
        method: 'POST',
        body: JSON.stringify({
          p_debate_id: input.evaluationRow.debate_id,
          p_user_id: input.evaluationRow.user_id,
          p_evaluation_json: input.evaluationRow,
          p_annotations_json: annPayload,
          p_profile_patch_json: input.profilePatch,
          p_achievements_json: input.achievementsToInsert,
          p_advance_to_reflection: input.advanceToReflection,
        }),
      },
    );
  }

  async getEvaluationJob(
    debateId: string,
    userId: string,
  ): Promise<EvaluationJobRecord | null> {
    const rows = await this.restRequest<EvaluationJobRecord[]>(
      `evaluation_jobs?debate_id=eq.${encodeURIComponent(debateId)}&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
    );
    return rows[0] ?? null;
  }

  async createOrResetEvaluationJob(input: {
    readonly debateId: string;
    readonly userId: string;
    readonly resetIfFailed?: boolean;
  }): Promise<EvaluationJobRecord> {
    const existing = await this.getEvaluationJob(input.debateId, input.userId);
    if (existing) {
      if (existing.status === 'failed' && input.resetIfFailed) {
        const rows = await this.restRequest<EvaluationJobRecord[]>(
          `evaluation_jobs?id=eq.${encodeURIComponent(existing.id)}&user_id=eq.${encodeURIComponent(input.userId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'queued',
              stage_attempts: {},
              lease_token: null,
              lease_until: null,
              error_code: null,
              error_message: null,
              updated_at: new Date().toISOString(),
            }),
            extraHeaders: { Prefer: 'return=representation' },
          },
        );
        if (!rows[0]) {
          throw new Error('Failed to reset evaluation job.');
        }
        return rows[0];
      }
      return existing;
    }

    try {
      const rows = await this.restRequest<EvaluationJobRecord[]>(
        'evaluation_jobs',
        {
          method: 'POST',
          body: JSON.stringify({
            debate_id: input.debateId,
            user_id: input.userId,
            status: 'queued',
            current_stage: 'claim_extraction',
          }),
          extraHeaders: { Prefer: 'return=representation' },
        },
      );
      if (!rows[0]) {
        throw new Error('Failed to create evaluation job.');
      }
      return rows[0];
    } catch (err) {
      if (err instanceof RepositoryConflictError) {
        const raced = await this.getEvaluationJob(input.debateId, input.userId);
        if (raced) return raced;
      }
      throw err;
    }
  }

  async claimEvaluationJobStep(input: {
    readonly debateId: string;
    readonly userId: string;
    readonly leaseToken: string;
    readonly leaseSeconds: number;
  }): Promise<ClaimEvaluationJobResult> {
    return this.restRequest<ClaimEvaluationJobResult>(
      'rpc/claim_evaluation_job_step',
      {
        method: 'POST',
        body: JSON.stringify({
          p_debate_id: input.debateId,
          p_user_id: input.userId,
          p_lease_token: input.leaseToken,
          p_lease_seconds: input.leaseSeconds,
        }),
      },
    );
  }

  async saveEvaluationJobStage(input: {
    readonly jobId: string;
    readonly leaseToken: string;
    readonly stage: EvaluationJobStage;
    readonly output: unknown;
    readonly nextStage: EvaluationJobStage | 'completed';
    readonly completedStages: readonly EvaluationJobStage[];
    readonly meta?: Readonly<Record<string, unknown>>;
  }): Promise<EvaluationJobRecord> {
    return this.restRequest<EvaluationJobRecord>(
      'rpc/save_evaluation_job_stage',
      {
        method: 'POST',
        body: JSON.stringify({
          p_job_id: input.jobId,
          p_lease_token: input.leaseToken,
          p_stage: input.stage,
          p_output: input.output,
          p_next_stage: input.nextStage,
          p_completed_stages: input.completedStages,
          p_meta: input.meta ?? {},
        }),
      },
    );
  }

  async failEvaluationJobStage(input: {
    readonly jobId: string;
    readonly leaseToken: string;
    readonly stage: EvaluationJobStage;
    readonly errorCode: string;
    readonly errorMessage: string;
    readonly permanent: boolean;
    readonly maxAttempts?: number;
  }): Promise<EvaluationJobRecord> {
    return this.restRequest<EvaluationJobRecord>(
      'rpc/fail_evaluation_job_stage',
      {
        method: 'POST',
        body: JSON.stringify({
          p_job_id: input.jobId,
          p_lease_token: input.leaseToken,
          p_stage: input.stage,
          p_error_code: input.errorCode,
          p_error_message: input.errorMessage,
          p_permanent: input.permanent,
          p_max_attempts: input.maxAttempts ?? 3,
        }),
      },
    );
  }

  async completeEvaluationJob(input: {
    readonly jobId: string;
    readonly leaseToken: string;
    readonly evaluationId: string;
  }): Promise<EvaluationJobRecord> {
    return this.restRequest<EvaluationJobRecord>(
      'rpc/complete_evaluation_job',
      {
        method: 'POST',
        body: JSON.stringify({
          p_job_id: input.jobId,
          p_lease_token: input.leaseToken,
          p_evaluation_id: input.evaluationId,
        }),
      },
    );
  }

  async listCompletedHistoryForAchievements(
    userId: string,
  ): Promise<readonly DebateHistorySummary[]> {
    interface EvalHistoryRow {
      debate_id: string;
      clarity_band: DebateHistorySummary['bands']['clarity'];
      evidence_band: DebateHistorySummary['bands']['evidence'];
      logic_band: DebateHistorySummary['bands']['logic'];
      pushback_band: DebateHistorySummary['bands']['pushback'];
      steelman_band: DebateHistorySummary['bands']['steelman'];
      consistency_band: DebateHistorySummary['bands']['consistency'];
      overall_confidence: DebateHistorySummary['overall_confidence'];
      checklist_flags_json: Record<string, boolean>;
      cross_side_analysis_json: {
        round1_strength_band?: DebateHistorySummary['round1_strength_band'];
        round2_strength_band?: DebateHistorySummary['round2_strength_band'];
        evidential_asymmetry_count?: number;
      };
      created_at: string;
      debates: {
        round1_readiness: DebateHistorySummary['round1_readiness'];
        round2_readiness: DebateHistorySummary['round2_readiness'];
        completed_at: string | null;
        topics: { category: DebateHistorySummary['topic_category'] };
      };
      argument_annotations: Array<{
        round: DebateHistorySummary['annotations'][number]['round'];
        qualification: DebateHistorySummary['annotations'][number]['qualification'];
        confidence: DebateHistorySummary['annotations'][number]['confidence'];
        has_fallacy: boolean;
        good_faith: boolean;
      }>;
    }

    const rows = await this.restRequest<EvalHistoryRow[]>(
      `evaluations?user_id=eq.${encodeURIComponent(userId)}&is_active=eq.true&select=debate_id,clarity_band,evidence_band,logic_band,pushback_band,steelman_band,consistency_band,overall_confidence,checklist_flags_json,cross_side_analysis_json,created_at,debates(round1_readiness,round2_readiness,completed_at,topics(category)),argument_annotations(round,qualification,confidence,has_fallacy,good_faith)`,
    );

    return rows.map((r) => ({
      debate_id: r.debate_id,
      topic_category: r.debates.topics.category,
      completed_at: r.debates.completed_at ?? r.created_at,
      all_rounds_completed: true,
      round1_readiness: r.debates.round1_readiness,
      round2_readiness: r.debates.round2_readiness,
      round1_strength_band: r.cross_side_analysis_json?.round1_strength_band ?? 0,
      round2_strength_band: r.cross_side_analysis_json?.round2_strength_band ?? 0,
      evidential_asymmetry_count:
        r.cross_side_analysis_json?.evidential_asymmetry_count ?? 0,
      overall_confidence: r.overall_confidence,
      bands: {
        clarity: r.clarity_band,
        evidence: r.evidence_band,
        logic: r.logic_band,
        pushback: r.pushback_band,
        steelman: r.steelman_band,
        consistency: r.consistency_band,
      },
      checklist_flags: r.checklist_flags_json ?? {},
      annotations: r.argument_annotations ?? [],
    }));
  }

  getEvaluationCacheAdapter(): EvaluationCacheAdapter {
    return {
      get: async (inputHash: string) => {
        const rows = await this.restRequest<
          Array<{ output_json: Record<string, unknown> }>
        >(
          `evaluation_cache?input_hash=eq.${encodeURIComponent(inputHash)}&limit=1`,
        );
        const raw = rows[0]?.output_json;
        if (!raw) return null;

        // If already full bundle shape, return directly; otherwise rehydrate from sanitized cache payload
        if (raw['evaluationRow'] && raw['clientReport']) {
          return raw as unknown as EvaluationPipelineBundle;
        }

        const bands = raw['bands'] as {
          clarity: PersistedEvaluationRow['clarity_band'];
          evidence: PersistedEvaluationRow['evidence_band'];
          logic: PersistedEvaluationRow['logic_band'];
          pushback: PersistedEvaluationRow['pushback_band'];
          steelman: PersistedEvaluationRow['steelman_band'];
          consistency: PersistedEvaluationRow['consistency_band'];
        };
        const versions = raw['versions'] as {
          prompt_version: string;
          rubric_version: string;
          pipeline_version: string;
          qualification_rules_version: string;
          scoring_config_version: string;
        };
        const clientReport = raw['clientReport'] as ThinkingReportDTO;
        const annotationRows = (raw['annotationRows'] ??
          []) as readonly PersistedAnnotationRecord[];

        const evaluationRow: PersistedEvaluationRow = {
          id: clientReport.evaluation_id,
          debate_id: clientReport.debate_id,
          user_id: '',
          is_active: true,
          provider: raw['provider'] as PersistedEvaluationRow['provider'],
          model: String(raw['model'] ?? ''),
          prompt_version: versions.prompt_version,
          rubric_version: versions.rubric_version,
          pipeline_version: versions.pipeline_version,
          qualification_rules_version: versions.qualification_rules_version,
          scoring_config_version: versions.scoring_config_version,
          clarity_band: bands.clarity,
          evidence_band: bands.evidence,
          logic_band: bands.logic,
          pushback_band: bands.pushback,
          steelman_band: bands.steelman,
          consistency_band: bands.consistency,
          overall_confidence:
            raw['overall_confidence'] as PersistedEvaluationRow['overall_confidence'],
          checklist_flags_json: (raw['checklist_flags_json'] ??
            {}) as Readonly<Record<string, boolean>>,
          cross_side_analysis_json: (raw['cross_side_analysis_json'] ??
            {}) as Readonly<Record<string, unknown>>,
          report_json: clientReport,
          input_hash: inputHash,
        };

        return {
          evaluationRow,
          annotationRows,
          clientReport,
          inputHash,
          servedFromCache: true,
          stageUsage: [],
        };
      },
      set: async (inputHash: string, bundle: EvaluationPipelineBundle) => {
        const sanitized = sanitizeBundleForCache(bundle);
        await this.restRequest<void>('evaluation_cache?on_conflict=input_hash', {
          method: 'POST',
          body: JSON.stringify({
            input_hash: inputHash,
            stage: 'reflection_writer',
            provider: bundle.evaluationRow.provider,
            model: bundle.evaluationRow.model,
            prompt_version: bundle.evaluationRow.prompt_version,
            rubric_version: bundle.evaluationRow.rubric_version,
            pipeline_version: bundle.evaluationRow.pipeline_version,
            output_json: sanitized,
          }),
          extraHeaders: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        });
      },
    };
  }

  async insertAIUsageLog(record: AIUsageLogRecord): Promise<void> {
    await this.restRequest<void>('ai_usage_logs', {
      method: 'POST',
      body: JSON.stringify(record),
      extraHeaders: { Prefer: 'return=minimal' },
    });
  }

  async insertAIUsageLogsBatch(
    records: readonly AIUsageLogRecord[],
  ): Promise<void> {
    if (records.length === 0) return;
    await this.restRequest<void>('ai_usage_logs', {
      method: 'POST',
      body: JSON.stringify(records),
      extraHeaders: { Prefer: 'return=minimal' },
    });
  }

  async checkAndIncrementRateLimit(input: {
    readonly bucketKey: string;
    readonly userId: string;
    readonly endpoint: string;
    readonly windowSeconds: number;
    readonly maxRequests: number;
  }): Promise<boolean> {
    return this.restRequest<boolean>('rpc/check_and_increment_rate_limit', {
      method: 'POST',
      body: JSON.stringify({
        p_bucket_key: input.bucketKey,
        p_user_id: input.userId,
        p_endpoint: input.endpoint,
        p_window_seconds: input.windowSeconds,
        p_max_requests: input.maxRequests,
      }),
    });
  }

  async cleanupExpiredData(abandonedDays: number): Promise<{
    deleted_rate_limits: number;
    deleted_abandoned_debates: number;
    deleted_evaluation_jobs?: number;
    deleted_ai_usage_logs?: number;
    deleted_evaluation_cache?: number;
  }> {
    return this.restRequest<{
      deleted_rate_limits: number;
      deleted_abandoned_debates: number;
      deleted_evaluation_jobs?: number;
      deleted_ai_usage_logs?: number;
      deleted_evaluation_cache?: number;
    }>('rpc/cleanup_expired_data', {
      method: 'POST',
      body: JSON.stringify({ p_abandoned_days: abandonedDays }),
    });
  }

  async deleteAuthUser(userId: string): Promise<void> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
      {
        method: 'DELETE',
        headers: this.headers(),
      },
    );
    if (!res.ok) {
      throw new Error(`Supabase Auth Admin DELETE failed: HTTP ${res.status}`);
    }
  }
}
