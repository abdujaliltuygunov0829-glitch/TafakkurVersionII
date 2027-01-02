// =============================================================================
// Project TAFAKKUR — Debate Lifecycle, Turns & Evaluation API Routes
// Enforces ownership checks (404 on missing or cross-tenant), Zod validation,
// state machine transitions, idempotent evaluation, and AI outage resilience.
// =============================================================================

import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { computeLevelFromXp } from '../../../shared/config/scoring_config_v1.js';
import {
  isSupportedLocale,
  SUPPORTED_LOCALES,
  type AchievementBadgeViewDTO,
  type ArgumentQualification,
  type DebateRound,
  type DebateStatus,
  type ExitReason,
  type Locale,
  type ThinkingReportDTO,
} from '../../../shared/types/domain.js';
import { AllProvidersFailedError } from '../ai/fallbackProvider.js';
import { CompatClientError } from '../ai/openaiCompatClient.js';
import type { AIProvider, AIProviderName } from '../ai/types.js';
import type {
  DebateRecord,
  EvaluationJobRecord,
  TafakkurRepository,
  ThinkingProfileRecord,
  TopicRecord,
  TurnRecord,
} from '../db/repository.js';
import {
  resolveDevNoDbMode,
  type WorkerBindings,
} from '../env.js';
import { evaluateAchievements } from '../engine/achievements.js';
import { assignRound1Position } from '../engine/positionAssigner.js';
import {
  DebateTransitionError,
  evaluateSoftWarning,
  transitionDebate,
  type DebateStateSnapshot,
} from '../engine/stateMachine.js';
import {
  assessDebateEvaluationReadiness,
  assessRoundSubstance,
  assessTurnSubstance,
} from '../engine/substanceGate.js';
import type { AuthContextVariables } from '../middleware/auth.js';
import {
  createRateLimitMiddleware,
  parseBoundedJsonBody,
} from '../middleware/rateLimit.js';
import {
  DebateEngineError,
  MAX_USER_TURNS_PER_ROUND,
  resolveUserPositionForRound,
  runDebateTurn,
} from '../pipeline/debateEngine.js';
import {
  buildEvaluationBundleFromStageOutputs,
  EVALUATION_JOB_STAGES,
  EvaluationPipelineError,
  prepareEvaluationContext,
  restampCachedEvaluationBundle,
  runSingleEvaluationStage,
  type EvaluationJobStage,
  type EvaluationPipelineBundle,
  type EvaluationStageOutputs,
} from '../pipeline/evaluationPipeline.js';
import {
  applyTopicTranslation,
  toDebateViewDTO,
  toSafeThinkingReportDTO,
  toTurnViewDTO,
} from './dto.js';

const createDebateSchema = z.object({
  topic_id: z.string().min(1),
  locale: z.enum(SUPPORTED_LOCALES).optional(),
});

async function resolveLocalizedTopic(
  repo: TafakkurRepository,
  topic: TopicRecord,
  locale: Locale | undefined,
): Promise<TopicRecord> {
  const effective: Locale = locale ?? 'en';
  if (effective === 'en') return topic;
  if (repo.getTopicTranslation) {
    const tr = await repo.getTopicTranslation(topic.id, effective);
    return applyTopicTranslation(topic, tr);
  }
  if (repo.listTopicTranslations) {
    const map = await repo.listTopicTranslations(effective);
    return applyTopicTranslation(topic, map.get(topic.id));
  }
  return topic;
}

const postTurnSchema = z.object({
  content: z.string().trim().min(1).max(3000),
});

const finishRoundSchema = z.object({
  forceEarly: z.boolean().optional(),
});

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function toSnapshot(debate: DebateRecord): DebateStateSnapshot {
  return {
    id: debate.id,
    user_id: debate.user_id,
    topic_id: debate.topic_id,
    assigned_round1_position: debate.assigned_round1_position,
    status: debate.status,
    round1_exit_reason: debate.round1_exit_reason,
    round2_exit_reason: debate.round2_exit_reason,
    steelman_exit_reason: debate.steelman_exit_reason,
    completed_at: debate.completed_at,
    abandoned_at: debate.abandoned_at,
    abandoned_from_status: debate.abandoned_from_status,
  };
}

function computeRollingAvg(
  prevAvg: number | null,
  prevCount: number,
  nextBand: number,
): number {
  if (prevAvg === null || prevCount <= 0) {
    return Number(nextBand.toFixed(2));
  }
  return Number(((prevAvg * prevCount + nextBand) / (prevCount + 1)).toFixed(2));
}

function getLatestReadinessForRound(
  debate: DebateRecord,
  round: DebateRound,
) {
  if (round === 'ROUND_1') return debate.round1_readiness;
  if (round === 'ROUND_2') return debate.round2_readiness;
  return debate.steelman_readiness;
}

function getUserTurnCountForRound(
  turns: readonly TurnRecord[],
  round: DebateRound,
): number {
  return turns.filter((t) => t.round === round && t.speaker === 'user').length;
}

function tryGetExecutionCtx(
  c: Context,
): { waitUntil(p: Promise<unknown>): void } | undefined {
  try {
    return c.executionCtx as { waitUntil(p: Promise<unknown>): void };
  } catch {
    return undefined;
  }
}

const EVAL_JOB_LEASE_SECONDS = 45;
const EVAL_JOB_MAX_STAGE_ATTEMPTS = 3;
const EVAL_ADVANCE_MAX_AI_REQUESTS = 12;
const EVAL_RATE_LIMIT_RULE = {
  endpoint: 'debate_evaluate',
  windowSeconds: 60,
  maxRequests: 5,
} as const;

function buildEvaluationJobSnapshot(
  job: EvaluationJobRecord,
  evaluation: ThinkingReportDTO | null = null,
  overrides?: {
    readonly retry_after_ms?: number | null;
    readonly poll_after_ms?: number;
  },
) {
  const totalStages = EVALUATION_JOB_STAGES.length;
  const completedCount = job.completed_stages.length;
  const progressPct =
    job.status === 'completed'
      ? 100
      : Math.min(99, Math.round((completedCount / totalStages) * 100));
  const isLeased = Boolean(
    job.lease_until && new Date(job.lease_until).getTime() > Date.now(),
  );

  const nextAction: 'advance' | 'poll_status' | 'done' | 'retry' =
    job.status === 'completed'
      ? 'done'
      : job.status === 'failed'
        ? 'retry'
        : isLeased
          ? 'poll_status'
          : 'advance';

  const pollAfterMs =
    overrides?.poll_after_ms ??
    (job.status === 'completed' || job.status === 'failed'
      ? 0
      : isLeased
        ? 1500
        : 250);

  return {
    job_id: job.id,
    debate_id: job.debate_id,
    status: job.status,
    current_stage: job.current_stage,
    completed_stages: job.completed_stages,
    total_stages: totalStages,
    progress_pct: progressPct,
    is_leased: isLeased,
    poll_after_ms: pollAfterMs,
    retry_after_ms: overrides?.retry_after_ms ?? null,
    next_action: nextAction,
    error:
      job.error_code || job.error_message
        ? {
            code: job.error_code ?? 'STAGE_FAILED',
            message: job.error_message ?? 'Evaluation stage failed.',
          }
        : null,
    evaluation,
  };
}

function classifyStageError(err: unknown): {
  readonly code: string;
  readonly message: string;
  readonly permanent: boolean;
  readonly retryAfterSeconds: number;
} {
  if (err instanceof EvaluationPipelineError) {
    const permanent = err.code === 'MISSING_PRIOR_STAGE';
    return {
      code: err.code,
      message: err.message,
      permanent,
      retryAfterSeconds: 2,
    };
  }
  if (err instanceof AllProvidersFailedError) {
    const hasRateLimit = err.attempts.some((a) => a.errorCode === 'HTTP_429');
    return {
      code: hasRateLimit ? 'RATE_LIMITED' : 'AI_UNAVAILABLE',
      message: hasRateLimit
        ? 'Upstream AI providers are temporarily rate-limited. Retrying stage.'
        : 'Upstream AI providers failed for this stage. Retrying stage.',
      permanent: false,
      retryAfterSeconds: hasRateLimit ? 5 : 2,
    };
  }
  if (err instanceof CompatClientError) {
    const isRetryable =
      err.kind === 'RATE_LIMITED' ||
      err.kind === 'TIMEOUT' ||
      err.kind === 'SERVER_ERROR' ||
      err.kind === 'NETWORK';
    return {
      code: err.kind,
      message: `Upstream AI error (${err.kind}).`,
      permanent: !isRetryable,
      retryAfterSeconds: err.kind === 'RATE_LIMITED' ? 5 : 2,
    };
  }
  return {
    code: 'STAGE_ERROR',
    message: 'Evaluation stage encountered a transient error.',
    permanent: false,
    retryAfterSeconds: 2,
  };
}

async function finalizeAndPersistEvaluation(params: {
  readonly repo: TafakkurRepository;
  readonly debate: DebateRecord;
  readonly topic: TopicRecord;
  readonly turns: readonly TurnRecord[];
  readonly userId: string;
  readonly bundle: EvaluationPipelineBundle;
}): Promise<{
  readonly report: ThinkingReportDTO;
  readonly newly_unlocked_achievements: readonly AchievementBadgeViewDTO[];
  readonly already_existed: boolean;
  readonly evaluation_id: string;
}> {
  const { repo, debate, topic, turns, userId, bundle } = params;

  const [thinkingProfile, userProfile] = await Promise.all([
    repo.getThinkingProfile(userId),
    repo.getUserProfile(userId),
  ]);
  const userTotalWords = turns
    .filter((t) => t.speaker === 'user')
    .reduce((sum, t) => sum + t.word_count, 0);

  // Never pollute thinking_profiles or award achievements for completely unscored/off-topic runs
  const isUnscoredOffTopic =
    bundle.evaluationRow.clarity_band === 0 &&
    bundle.evaluationRow.evidence_band === 0 &&
    bundle.evaluationRow.logic_band === 0 &&
    bundle.evaluationRow.pushback_band === 0 &&
    bundle.evaluationRow.steelman_band === 0 &&
    bundle.evaluationRow.consistency_band === 0 &&
    bundle.clientReport.xp_awarded === 0;

  let profilePatch: Partial<ThinkingProfileRecord> | null = null;
  let nextRhythmWeeksToPersist: number | null = null;
  if (thinkingProfile && userTotalWords > 0 && !isUnscoredOffTopic) {
    const prevCount = thinkingProfile.completed_debates_count;
    const nextXp =
      thinkingProfile.total_xp + Math.max(0, bundle.clientReport.xp_awarded);
    const nextLevel = computeLevelFromXp(nextXp);
    const weeklyGoal = Math.max(1, userProfile?.training_rhythm_target ?? 3);
    const prevWeekly = thinkingProfile.weekly_sessions_completed;
    const nextWeekly = prevWeekly + 1;
    if (prevWeekly < weeklyGoal && nextWeekly >= weeklyGoal) {
      nextRhythmWeeksToPersist = thinkingProfile.current_rhythm_weeks + 1;
    }

    const qualCounts: Partial<Record<ArgumentQualification, number>> = {
      ...thinkingProfile.qualification_counts_json,
    };
    for (const ann of bundle.annotationRows) {
      qualCounts[ann.qualification] =
        (qualCounts[ann.qualification] ?? 0) + 1;
    }

    profilePatch = {
      completed_debates_count: prevCount + 1,
      clarity_avg: computeRollingAvg(
        thinkingProfile.clarity_avg,
        prevCount,
        bundle.evaluationRow.clarity_band,
      ),
      evidence_avg: computeRollingAvg(
        thinkingProfile.evidence_avg,
        prevCount,
        bundle.evaluationRow.evidence_band,
      ),
      logic_avg: computeRollingAvg(
        thinkingProfile.logic_avg,
        prevCount,
        bundle.evaluationRow.logic_band,
      ),
      pushback_avg: computeRollingAvg(
        thinkingProfile.pushback_avg,
        prevCount,
        bundle.evaluationRow.pushback_band,
      ),
      steelman_avg: computeRollingAvg(
        thinkingProfile.steelman_avg,
        prevCount,
        bundle.evaluationRow.steelman_band,
      ),
      consistency_avg: computeRollingAvg(
        thinkingProfile.consistency_avg,
        prevCount,
        bundle.evaluationRow.consistency_band,
      ),
      weekly_sessions_completed:
        thinkingProfile.weekly_sessions_completed + 1,
      total_xp: nextXp,
      level: nextLevel,
      qualification_counts_json: qualCounts,
      last_evaluated_at: new Date().toISOString(),
    };
  }

  const newBadges: AchievementBadgeViewDTO[] = [];
  const rowsToInsert: Array<{
    achievement_id: string;
    debate_id: string | null;
    evaluation_id: string | null;
    evidence_debate_ids: readonly string[];
  }> = [];

  if (!isUnscoredOffTopic) {
    const [unlockedNow, catalog, priorHistory] = await Promise.all([
      repo.listUnlockedAchievements(userId),
      repo.listAchievementCatalog(),
      repo.listCompletedHistoryForAchievements(userId),
    ]);

    const cross = bundle.evaluationRow.cross_side_analysis_json as {
      round1_strength_band?: typeof bundle.evaluationRow.clarity_band;
      round2_strength_band?: typeof bundle.evaluationRow.clarity_band;
      evidential_asymmetry_count?: number;
    };
    const currentHistoryEntry = {
      debate_id: debate.id,
      topic_category: topic.category,
      completed_at: bundle.evaluationRow.report_json.created_at,
      all_rounds_completed: Boolean(
        debate.round1_exit_reason &&
          debate.round2_exit_reason &&
          debate.steelman_exit_reason,
      ),
      round1_readiness: debate.round1_readiness,
      round2_readiness: debate.round2_readiness,
      round1_strength_band: cross.round1_strength_band ?? 0,
      round2_strength_band: cross.round2_strength_band ?? 0,
      evidential_asymmetry_count: cross.evidential_asymmetry_count ?? 0,
      overall_confidence: bundle.evaluationRow.overall_confidence,
      bands: {
        clarity: bundle.evaluationRow.clarity_band,
        evidence: bundle.evaluationRow.evidence_band,
        logic: bundle.evaluationRow.logic_band,
        pushback: bundle.evaluationRow.pushback_band,
        steelman: bundle.evaluationRow.steelman_band,
        consistency: bundle.evaluationRow.consistency_band,
      },
      checklist_flags: bundle.evaluationRow.checklist_flags_json,
      annotations: bundle.annotationRows.map((a) => ({
        round: a.round,
        qualification: a.qualification,
        confidence: a.confidence,
        has_fallacy: a.has_fallacy,
        good_faith: a.good_faith,
      })),
    };
    const combinedHistory = [
      ...priorHistory.filter((h) => h.debate_id !== debate.id),
      currentHistoryEntry,
    ];

    const candidates = evaluateAchievements({
      history: combinedHistory,
      already_unlocked: unlockedNow.map((a) => a.code),
      current_rhythm_weeks:
        nextRhythmWeeksToPersist ?? thinkingProfile?.current_rhythm_weeks ?? 0,
    });

    const catalogByCode = new Map(catalog.map((item) => [item.code, item]));
    for (const cand of candidates) {
      const meta = catalogByCode.get(cand.code);
      if (!meta) continue;
      rowsToInsert.push({
        achievement_id: meta.id,
        debate_id: debate.id,
        evaluation_id: bundle.evaluationRow.id,
        evidence_debate_ids: cand.evidence_debate_ids,
      });
      newBadges.push({
        code: meta.code,
        name: meta.name,
        rarity: meta.rarity,
        public_description: meta.public_description,
      });
    }
  }

  const shouldAdvance = debate.status === 'EVALUATING';
  if (shouldAdvance) {
    transitionDebate(toSnapshot(debate), 'REFLECTION', { turns });
  }

  const safeReport = toSafeThinkingReportDTO({
    ...bundle.clientReport,
    newly_unlocked_achievements: newBadges,
  });

  const finalized = await repo.finalizeEvaluationAtomic({
    evaluationRow: {
      ...bundle.evaluationRow,
      report_json: safeReport,
    },
    annotationRows: bundle.annotationRows,
    profilePatch,
    achievementsToInsert: rowsToInsert,
    advanceToReflection: shouldAdvance,
  });

  if (finalized.already_existed) {
    const existingEval = await repo.getActiveEvaluation(debate.id, userId);
    if (existingEval) {
      return {
        report: toSafeThinkingReportDTO(existingEval.report_json),
        newly_unlocked_achievements: [],
        already_existed: true,
        evaluation_id: existingEval.id,
      };
    }
  }

  // Persist incremented current_rhythm_weeks when user hits their weekly goal
  // (004_finalize_evaluation.sql does not include current_rhythm_weeks in its SQL patch).
  if (nextRhythmWeeksToPersist !== null) {
    await repo.updateThinkingProfile(userId, {
      current_rhythm_weeks: nextRhythmWeeksToPersist,
    });
  }

  return {
    report: safeReport,
    newly_unlocked_achievements: newBadges,
    already_existed: false,
    evaluation_id: finalized.evaluation_id,
  };
}

export interface DebatesRouteDeps {
  readonly getRepo: (env: WorkerBindings) => TafakkurRepository;
  readonly getAIProvider: (
    env: WorkerBindings,
    execCtx?: { waitUntil(p: Promise<unknown>): void },
    options?: { readonly maxExternalRequests?: number },
  ) => AIProvider;
}

export function createDebatesRoutes(
  deps: DebatesRouteDeps,
): Hono<{ Bindings: WorkerBindings; Variables: AuthContextVariables }> {
  const app = new Hono<{
    Bindings: WorkerBindings;
    Variables: AuthContextVariables;
  }>();

  const debateCreateRateLimiter = createRateLimitMiddleware(deps.getRepo, {
    endpoint: 'debate_create',
    windowSeconds: 60,
    maxRequests: 10,
  });

  const turnRateLimiter = createRateLimitMiddleware(deps.getRepo, {
    endpoint: 'debate_turns',
    windowSeconds: 60,
    maxRequests: 20,
  });

  // POST /api/debates
  app.post('/', debateCreateRateLimiter, async (c) => {
    const userId = c.get('userId');
    const parsed = await parseBoundedJsonBody(c, 16_384);
    if (!parsed.ok) {
      return c.json(
        { error: { code: parsed.code, message: parsed.message } },
        parsed.status,
      );
    }

    const validated = createDebateSchema.safeParse(parsed.data);
    if (!validated.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: validated.error.issues[0]?.message ?? 'Invalid topic_id.',
          },
        },
        400,
      );
    }

    const repo = deps.getRepo(c.env);
    const [topic, historyCounts] = await Promise.all([
      repo.getTopicById(validated.data.topic_id),
      repo.getUserPositionHistoryCounts(userId),
    ]);
    if (!topic || !topic.is_active) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Topic not found.' } },
        404,
      );
    }

    const assigned = assignRound1Position({
      method: 'balanced_history',
      historyCounts,
      seed: `${userId}:${topic.id}`,
    });

    const debateLocale: Locale = validated.data.locale ?? 'en';
    const debate = await repo.createDebate({
      userId,
      topicId: topic.id,
      assignedRound1Position: assigned,
      locale: debateLocale,
    });

    const localizedTopic = await resolveLocalizedTopic(
      repo,
      topic,
      debate.locale ?? debateLocale,
    );

    return c.json({ debate: toDebateViewDTO(debate, localizedTopic, []) }, 201);
  });

  // GET /api/debates
  app.get('/', async (c) => {
    const userId = c.get('userId');
    const limitRaw = Number(c.req.query('limit') ?? '20');
    const offsetRaw = Number(c.req.query('offset') ?? '0');
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(1, Math.floor(limitRaw)), 50)
      : 20;
    const offset = Number.isFinite(offsetRaw)
      ? Math.max(0, Math.floor(offsetRaw))
      : 0;

    const queryLocaleRaw = c.req.query('locale');
    const requestedLocale: Locale | null = isSupportedLocale(queryLocaleRaw)
      ? queryLocaleRaw
      : null;

    const repo = deps.getRepo(c.env);
    const [debates, activeTopics, translationsMap] = await Promise.all([
      repo.listUserDebates(userId, limit, offset),
      repo.listActiveTopics(),
      requestedLocale && requestedLocale !== 'en' && repo.listTopicTranslations
        ? repo.listTopicTranslations(requestedLocale)
        : Promise.resolve(null),
    ]);

    const titleByTopicId = new Map<string, string>(
      activeTopics.map((t) => [
        t.id,
        translationsMap
          ? applyTopicTranslation(t, translationsMap.get(t.id)).title
          : t.title,
      ]),
    );
    const missingTopicIds = [
      ...new Set(
        debates
          .map((d) => d.topic_id)
          .filter((topicId) => !titleByTopicId.has(topicId)),
      ),
    ];
    if (missingTopicIds.length > 0) {
      const resolved = await Promise.all(
        missingTopicIds.map((topicId) => repo.getTopicById(topicId)),
      );
      for (const topic of resolved) {
        if (topic) {
          const localized = translationsMap
            ? applyTopicTranslation(topic, translationsMap.get(topic.id))
            : topic;
          titleByTopicId.set(topic.id, localized.title);
        }
      }
    }

    return c.json({
      debates: debates.map((d) => ({
        id: d.id,
        topic_id: d.topic_id,
        topic_title: titleByTopicId.get(d.topic_id) ?? null,
        locale: d.locale ?? 'en',
        assigned_round1_position: d.assigned_round1_position,
        status: d.status,
        completed_at: d.completed_at,
        abandoned_at: d.abandoned_at,
        created_at: d.created_at,
        updated_at: d.updated_at,
      })),
      pagination: { limit, offset, count: debates.length },
    });
  });

  // GET /api/debates/:id
  app.get('/:id', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    const [topic, turns] = await Promise.all([
      repo.getTopicById(debate.topic_id),
      repo.listTurnsForDebate(debate.id, userId),
    ]);
    if (!topic) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate topic not found.' } },
        404,
      );
    }

    const queryLocaleRaw = c.req.query('locale');
    const effectiveLocale: Locale = isSupportedLocale(queryLocaleRaw)
      ? queryLocaleRaw
      : (debate.locale ?? 'en');
    const localizedTopic = await resolveLocalizedTopic(
      repo,
      topic,
      effectiveLocale,
    );

    return c.json({ debate: toDebateViewDTO(debate, localizedTopic, turns) });
  });

  // DELETE /api/debates/:id
  app.delete('/:id', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const deleted = await repo.deleteDebate(debateId, userId);
    if (!deleted) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }
    return c.json({ deleted: true });
  });

  // POST /api/debates/:id/start (INTRO -> ROUND_1)
  app.post('/:id/start', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    try {
      const next = transitionDebate(toSnapshot(debate), 'ROUND_1', {
        turns: [],
      });
      const updated = await repo.updateDebate(debate.id, userId, {
        status: next.status,
      });
      return c.json({ status: updated.status });
    } catch (err) {
      if (err instanceof DebateTransitionError) {
        return c.json(
          { error: { code: err.code, message: err.message } },
          409,
        );
      }
      throw err;
    }
  });

  // POST /api/debates/:id/turns
  app.post('/:id/turns', turnRateLimiter, async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');

    const parsed = await parseBoundedJsonBody(c, 32_768);
    if (!parsed.ok) {
      return c.json(
        { error: { code: parsed.code, message: parsed.message } },
        parsed.status,
      );
    }

    const validated = postTurnSchema.safeParse(parsed.data);
    if (!validated.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message:
              validated.error.issues[0]?.message ?? 'Invalid turn content.',
          },
        },
        400,
      );
    }

    // Layer 1 turn substance gate: reject filler, gibberish, or repeated-word spam BEFORE saving or calling AI
    const turnSubstance = assessTurnSubstance(validated.data.content);
    if (!turnSubstance.ok) {
      return c.json(
        {
          error: {
            code: 'INSUFFICIENT_ARGUMENT',
            message:
              turnSubstance.reason ??
              'Please provide a substantive argument with a claim and reason.',
          },
        },
        422,
      );
    }

    const repo = deps.getRepo(c.env);
    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    if (
      debate.status !== 'ROUND_1' &&
      debate.status !== 'ROUND_2' &&
      debate.status !== 'STEELMAN'
    ) {
      return c.json(
        {
          error: {
            code: 'INVALID_DEBATE_STATUS',
            message: `Cannot submit turns while debate is in ${debate.status}.`,
          },
        },
        409,
      );
    }

    const round: DebateRound = debate.status;
    const [topic, existingTurns] = await Promise.all([
      repo.getTopicById(debate.topic_id),
      repo.listTurnsForDebate(debate.id, userId),
    ]);
    if (!topic) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Topic not found.' } },
        404,
      );
    }

    const userPosition = resolveUserPositionForRound(
      debate.assigned_round1_position,
      round,
    );

    // Append user turn atomically BEFORE calling AI so user text is never lost
    const savedUserTurn = await repo.appendDebateTurn({
      debateId: debate.id,
      userId,
      round,
      speaker: 'user',
      position: userPosition,
      content: validated.data.content,
      wordCount: countWords(validated.data.content),
    });

    const execCtx = tryGetExecutionCtx(c);
    const aiProvider = deps.getAIProvider(c.env, execCtx, {
      maxExternalRequests: 10,
    });

    const debateLocale: Locale = debate.locale ?? 'en';
    const localizedTopic = await resolveLocalizedTopic(
      repo,
      topic,
      debateLocale,
    );

    let aiOutcome;
    try {
      aiOutcome = await runDebateTurn({
        debate: toSnapshot(debate),
        topic: {
          title: localizedTopic.title,
          neutral_context: localizedTopic.neutral_context,
          position_a_label: localizedTopic.position_a_label,
          position_b_label: localizedTopic.position_b_label,
          common_args_json: localizedTopic.common_args_json,
          counterargs_json: localizedTopic.counterargs_json,
        },
        history: existingTurns,
        incomingUserMessage: validated.data.content,
        locale: debateLocale,
        aiProvider,
      });
    } catch (err) {
      await aiProvider.flushUsageLogs?.();
      const isInvalidResponse =
        err instanceof DebateEngineError && err.code === 'AI_INVALID_RESPONSE';
      return c.json(
        {
          error: {
            code: isInvalidResponse ? 'AI_INVALID_RESPONSE' : 'AI_UNAVAILABLE',
            message: isInvalidResponse
              ? err.message
              : 'Coach is temporarily unavailable. Your turn was saved safely—please retry.',
          },
          savedUserTurn: toTurnViewDTO(savedUserTurn),
        },
        503,
      );
    }

    await aiProvider.flushUsageLogs?.();

    const aiPosition =
      userPosition === 'POSITION_A' ? 'POSITION_B' : 'POSITION_A';

    let savedAiTurn;
    try {
      savedAiTurn = await repo.appendDebateTurn({
        debateId: debate.id,
        userId,
        round,
        speaker: 'ai',
        position: aiPosition,
        content: aiOutcome.reply,
        wordCount: countWords(aiOutcome.reply),
        readinessFlag: aiOutcome.readiness_flag,
        challengeType: aiOutcome.probe_focus,
        missedPoint: aiOutcome.missed_point,
        provider: aiOutcome.usage.provider,
        modelUsed: aiOutcome.usage.model,
        promptVersion: aiOutcome.usage.promptVersion,
      });
    } catch {
      return c.json(
        {
          error: {
            code: 'TURN_PERSIST_FAILED',
            message:
              'Your argument was saved safely, but storing the coach reply failed temporarily. Please refresh or continue.',
          },
          savedUserTurn: toTurnViewDTO(savedUserTurn),
        },
        503,
      );
    }

    const allTurns = [...existingTurns, savedUserTurn, savedAiTurn];
    const userTurnsInRound = getUserTurnCountForRound(allTurns, round);
    const safetyCeilingReached = userTurnsInRound >= MAX_USER_TURNS_PER_ROUND;

    if (resolveDevNoDbMode(c.env, c.req.url) === 'active') {
      // Compact dev-only telemetry (zero raw user text, zero API keys)
      console.info(
        `[dev_turn] round=${round} turnCount=${allTurns.length} provider=${aiOutcome.usage.provider} model=${aiOutcome.usage.model} finishReason=${aiOutcome.usage.finishReason ?? 'stop'} echoRetried=${String(Boolean(aiOutcome.usage.echoRetried))} promptVersion=${aiOutcome.usage.promptVersion}`,
      );
    }

    const softWarningPreview = evaluateSoftWarning({
      round,
      turns: allTurns,
      latestReadinessFlag: aiOutcome.readiness_flag,
    });

    return c.json({
      userTurn: toTurnViewDTO(savedUserTurn),
      aiTurn: toTurnViewDTO(savedAiTurn),
      reply: aiOutcome.reply,
      readiness_flag: aiOutcome.readiness_flag,
      safetyCeilingReached,
      softWarningPreview,
    });
  });

  // POST /api/debates/:id/finish-round
  app.post('/:id/finish-round', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');

    const parsed = await parseBoundedJsonBody(c, 16_384);
    if (!parsed.ok) {
      return c.json(
        { error: { code: parsed.code, message: parsed.message } },
        parsed.status,
      );
    }

    const validated = finishRoundSchema.safeParse(parsed.data);
    if (!validated.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid finish-round payload.',
          },
        },
        400,
      );
    }

    const repo = deps.getRepo(c.env);
    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    const nextTargetByStatus: Partial<Record<DebateStatus, DebateStatus>> = {
      ROUND_1: 'SWITCH',
      SWITCH: 'ROUND_2',
      ROUND_2: 'STEELMAN',
      STEELMAN: 'EVALUATING',
    };

    const targetStatus = nextTargetByStatus[debate.status];
    if (!targetStatus) {
      return c.json(
        {
          error: {
            code: 'INVALID_DEBATE_STATUS',
            message: `Cannot finish round from status ${debate.status}.`,
          },
        },
        409,
      );
    }

    const turns = await repo.listTurnsForDebate(debate.id, userId);
    let exitReason: ExitReason | null = null;

    if (
      debate.status === 'ROUND_1' ||
      debate.status === 'ROUND_2' ||
      debate.status === 'STEELMAN'
    ) {
      const userCount = getUserTurnCountForRound(turns, debate.status);
      if (userCount < 1) {
        return c.json(
          {
            error: {
              code: 'INSUFFICIENT_ARGUMENT',
              message: `At least one substantive argument in ${debate.status.replace('_', ' ')} is required before moving on.`,
              details: { round: debate.status },
            },
          },
          422,
        );
      }

      // Layer 1 hard round substance gate (cannot be bypassed via forceEarly)
      const roundSubstance = assessRoundSubstance(turns, debate.status);
      if (!roundSubstance.ok) {
        return c.json(
          {
            error: {
              code: 'INSUFFICIENT_ARGUMENT',
              message:
                roundSubstance.reason ??
                'This round does not contain a substantive argument yet.',
              details: { round: debate.status },
            },
          },
          422,
        );
      }

      const warning = evaluateSoftWarning({
        round: debate.status,
        turns,
        latestReadinessFlag: getLatestReadinessForRound(debate, debate.status),
      });

      if (warning.shouldWarn && validated.data.forceEarly !== true) {
        return c.json({
          transitioned: false,
          requiresConfirmation: true,
          warning,
        });
      }

      if (warning.shouldWarn) {
        exitReason = 'user_early_after_warning';
      } else if (userCount >= MAX_USER_TURNS_PER_ROUND) {
        exitReason = 'safety_ceiling';
      } else {
        exitReason = 'user_normal';
      }
    }

    try {
      const next = transitionDebate(toSnapshot(debate), targetStatus, {
        turns,
        exit_reason: exitReason,
      });

      const updated = await repo.updateDebate(debate.id, userId, {
        status: next.status,
        round1_exit_reason: next.round1_exit_reason,
        round2_exit_reason: next.round2_exit_reason,
        steelman_exit_reason: next.steelman_exit_reason,
      });

      return c.json({
        transitioned: true,
        requiresConfirmation: false,
        status: updated.status,
        exit_reason: exitReason,
      });
    } catch (err) {
      if (err instanceof DebateTransitionError) {
        return c.json(
          { error: { code: err.code, message: err.message } },
          409,
        );
      }
      throw err;
    }
  });

  // POST /api/debates/:id/abandon
  app.post('/:id/abandon', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    try {
      const next = transitionDebate(toSnapshot(debate), 'ABANDONED', {
        turns: [],
      });
      const updated = await repo.updateDebate(debate.id, userId, {
        status: next.status,
        abandoned_at: next.abandoned_at,
        abandoned_from_status: next.abandoned_from_status,
      });
      return c.json({
        status: updated.status,
        abandoned_from_status: updated.abandoned_from_status,
      });
    } catch (err) {
      if (err instanceof DebateTransitionError) {
        return c.json(
          { error: { code: err.code, message: err.message } },
          409,
        );
      }
      throw err;
    }
  });

  // POST /api/debates/:id/resume
  app.post('/:id/resume', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    if (debate.status !== 'ABANDONED' || !debate.abandoned_from_status) {
      return c.json(
        {
          error: {
            code: 'INVALID_DEBATE_STATUS',
            message: 'Only abandoned debates can be resumed.',
          },
        },
        409,
      );
    }

    try {
      const next = transitionDebate(
        toSnapshot(debate),
        debate.abandoned_from_status,
        { turns: [] },
      );
      const updated = await repo.updateDebate(debate.id, userId, {
        status: next.status,
        abandoned_at: null,
        abandoned_from_status: null,
      });
      return c.json({ status: updated.status });
    } catch (err) {
      if (err instanceof DebateTransitionError) {
        return c.json(
          { error: { code: err.code, message: err.message } },
          409,
        );
      }
      throw err;
    }
  });

  // POST /api/debates/:id/evaluate (Async Job Start / Cache Hit / Idempotent Replay)
  // Zero AI calls in this handler. Charges rate limit once only when creating/resetting a job.
  app.post('/:id/evaluate', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    if (
      debate.status !== 'EVALUATING' &&
      debate.status !== 'REFLECTION' &&
      debate.status !== 'COMPLETE'
    ) {
      return c.json(
        {
          error: {
            code: 'INVALID_DEBATE_STATUS',
            message: `Debate cannot be evaluated from status ${debate.status}.`,
          },
        },
        409,
      );
    }

    // 1. Idempotency: active evaluation already exists -> 200 (0 AI calls, 0 rate limit charge)
    const [existingEval, existingJob] = await Promise.all([
      repo.getActiveEvaluation(debate.id, userId),
      repo.getEvaluationJob(debate.id, userId),
    ]);
    if (existingEval) {
      if (debate.status === 'EVALUATING') {
        const turns = await repo.listTurnsForDebate(debate.id, userId);
        const next = transitionDebate(toSnapshot(debate), 'REFLECTION', {
          turns,
        });
        await repo.updateDebate(debate.id, userId, { status: next.status });
      }
      const safeReport = toSafeThinkingReportDTO(existingEval.report_json);
      return c.json({
        status: 'completed',
        idempotent_hit: true,
        idempotentHit: true,
        evaluation: safeReport,
        report: safeReport,
        newly_unlocked_achievements: [],
        job_id: existingJob?.id ?? null,
      });
    }

    // 2. If an unfinished job already exists, return 202 snapshot without double-charging rate limit
    if (
      existingJob &&
      (existingJob.status === 'queued' || existingJob.status === 'running')
    ) {
      return c.json(buildEvaluationJobSnapshot(existingJob, null), 202);
    }

    // 3. Load topic + turns and run Layer 2 deterministic pre-flight substance audit
    //    BEFORE checking evaluation_cache, charging rate limits, or launching LLM stages.
    const [topic, turns] = await Promise.all([
      repo.getTopicById(debate.topic_id),
      repo.listTurnsForDebate(debate.id, userId),
    ]);
    if (!topic) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Topic not found.' } },
        404,
      );
    }

    const evalReadiness = assessDebateEvaluationReadiness(turns);
    if (!evalReadiness.ok) {
      return c.json(
        {
          error: {
            code: 'INSUFFICIENT_ARGUMENT',
            message:
              evalReadiness.message ??
              'Not enough substantive argument provided across rounds to evaluate.',
            details: {
              missing_rounds: evalReadiness.missingRounds,
              reasons: evalReadiness.reasons,
            },
          },
        },
        422,
      );
    }

    const prepared = await prepareEvaluationContext({
      debateId: debate.id,
      userId,
      topicId: topic.id,
      locale: debate.locale ?? 'en',
      assignedRound1Position: debate.assigned_round1_position,
      turns,
      round1ExitReason: debate.round1_exit_reason,
      round2ExitReason: debate.round2_exit_reason,
      steelmanExitReason: debate.steelman_exit_reason,
    });

    const cached = await repo.getEvaluationCacheAdapter().get(prepared.inputHash);
    if (cached) {
      const evaluationId = crypto.randomUUID();
      const restamped = restampCachedEvaluationBundle(cached, {
        evaluationId,
        debateId: debate.id,
        userId,
        inputHash: prepared.inputHash,
        turns: prepared.prePass.indexed_turns,
      });
      const finalized = await finalizeAndPersistEvaluation({
        repo,
        debate,
        topic,
        turns,
        userId,
        bundle: restamped,
      });
      return c.json({
        status: 'completed',
        cache_hit: true,
        idempotent_hit: finalized.already_existed,
        idempotentHit: finalized.already_existed,
        evaluation: finalized.report,
        report: finalized.report,
        newly_unlocked_achievements: finalized.newly_unlocked_achievements,
        job_id: existingJob?.id ?? null,
      });
    }

    // 4. Charge rate limit ONCE for new job creation (or failed-job resume)
    const allowed = await repo.checkAndIncrementRateLimit({
      bucketKey: `user:${userId}:${EVAL_RATE_LIMIT_RULE.endpoint}`,
      userId,
      endpoint: EVAL_RATE_LIMIT_RULE.endpoint,
      windowSeconds: EVAL_RATE_LIMIT_RULE.windowSeconds,
      maxRequests: EVAL_RATE_LIMIT_RULE.maxRequests,
    });
    if (!allowed) {
      c.header('Retry-After', String(EVAL_RATE_LIMIT_RULE.windowSeconds));
      return c.json(
        {
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many requests. Please try again shortly.',
          },
        },
        429,
      );
    }

    // 5. Enqueue (or resume failed) checkpointed job and return 202 (0 AI calls)
    const job = await repo.createOrResetEvaluationJob({
      debateId: debate.id,
      userId,
      resetIfFailed: true,
    });

    return c.json(buildEvaluationJobSnapshot(job, null), 202);
  });

  // GET /api/debates/:id/evaluate/status (Pure Read-Only, Zero AI Calls)
  app.get('/:id/evaluate/status', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    const [job, activeEval] = await Promise.all([
      repo.getEvaluationJob(debate.id, userId),
      repo.getActiveEvaluation(debate.id, userId),
    ]);

    if (!job && !activeEval) {
      return c.json(
        {
          error: {
            code: 'NOT_FOUND',
            message: 'Evaluation job not found.',
          },
        },
        404,
      );
    }

    if (activeEval) {
      const safeReport = toSafeThinkingReportDTO(activeEval.report_json);
      if (job) {
        return c.json(
          buildEvaluationJobSnapshot(
            {
              ...job,
              status: 'completed',
              current_stage: 'completed',
              completed_stages: [...EVALUATION_JOB_STAGES],
              evaluation_id: activeEval.id,
              lease_token: null,
              lease_until: null,
              error_code: null,
              error_message: null,
            },
            safeReport,
          ),
        );
      }
      return c.json({
        job_id: null,
        debate_id: debate.id,
        status: 'completed',
        current_stage: 'completed',
        completed_stages: [...EVALUATION_JOB_STAGES],
        total_stages: EVALUATION_JOB_STAGES.length,
        progress_pct: 100,
        is_leased: false,
        poll_after_ms: 0,
        retry_after_ms: null,
        next_action: 'done',
        error: null,
        evaluation: safeReport,
      });
    }

    return c.json(buildEvaluationJobSnapshot(job!, null));
  });

  // POST /api/debates/:id/evaluate/advance (Single-Stage Checkpointed Step)
  // Executes at most ONE stage per HTTP call under an atomic DB lease.
  app.post('/:id/evaluate/advance', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    if (
      debate.status !== 'EVALUATING' &&
      debate.status !== 'REFLECTION' &&
      debate.status !== 'COMPLETE'
    ) {
      return c.json(
        {
          error: {
            code: 'INVALID_DEBATE_STATUS',
            message: `Debate cannot be evaluated from status ${debate.status}.`,
          },
        },
        409,
      );
    }

    // Fast path: already evaluated
    const existingEval = await repo.getActiveEvaluation(debate.id, userId);
    if (existingEval) {
      const existingJob = await repo.getEvaluationJob(debate.id, userId);
      const safeReport = toSafeThinkingReportDTO(existingEval.report_json);
      return c.json({
        status: 'completed',
        idempotent_hit: true,
        idempotentHit: true,
        evaluation: safeReport,
        report: safeReport,
        newly_unlocked_achievements: [],
        job_id: existingJob?.id ?? null,
      });
    }

    const leaseToken = crypto.randomUUID();
    const claim = await repo.claimEvaluationJobStep({
      debateId: debate.id,
      userId,
      leaseToken,
      leaseSeconds: EVAL_JOB_LEASE_SECONDS,
    });

    if (claim.reason === 'not_found' || !claim.job) {
      return c.json(
        {
          error: {
            code: 'NOT_FOUND',
            message: 'Evaluation job not found. Call POST /evaluate first.',
          },
        },
        404,
      );
    }

    if (claim.reason === 'completed') {
      const activeEval = await repo.getActiveEvaluation(debate.id, userId);
      const safeReport = activeEval
        ? toSafeThinkingReportDTO(activeEval.report_json)
        : null;
      return c.json({
        status: 'completed',
        idempotent_hit: true,
        idempotentHit: true,
        evaluation: safeReport,
        report: safeReport,
        newly_unlocked_achievements: [],
        job_id: claim.job.id,
      });
    }

    if (claim.reason === 'failed') {
      return c.json(
        {
          ...buildEvaluationJobSnapshot(claim.job, null),
          error: {
            code: 'EVALUATION_JOB_FAILED',
            message:
              claim.job.error_message ??
              'Evaluation job failed. Call POST /evaluate to retry from the failed stage.',
          },
        },
        409,
      );
    }

    if (claim.reason === 'leased' || !claim.claimed) {
      return c.json(
        buildEvaluationJobSnapshot(claim.job, null, { poll_after_ms: 1500 }),
        202,
      );
    }

    const job = claim.job;
    if (job.current_stage === 'completed') {
      return c.json(
        {
          error: {
            code: 'INVALID_JOB_STATE',
            message: 'Evaluation job is already marked completed.',
          },
        },
        409,
      );
    }

    const stage: EvaluationJobStage = job.current_stage;
    const [topic, turns] = await Promise.all([
      repo.getTopicById(debate.topic_id),
      repo.listTurnsForDebate(debate.id, userId),
    ]);
    if (!topic) {
      await repo.failEvaluationJobStage({
        jobId: job.id,
        leaseToken,
        stage,
        errorCode: 'TOPIC_NOT_FOUND',
        errorMessage: 'Topic not found.',
        permanent: true,
        maxAttempts: EVAL_JOB_MAX_STAGE_ATTEMPTS,
      });
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Topic not found.' } },
        404,
      );
    }

    // Layer 2 guard inside /advance as well: never run LLM stages on empty/junk debates
    const evalReadiness = assessDebateEvaluationReadiness(turns);
    if (!evalReadiness.ok) {
      const reasonMsg =
        evalReadiness.message ??
        'Not enough substantive argument provided across rounds to evaluate.';
      await repo.failEvaluationJobStage({
        jobId: job.id,
        leaseToken,
        stage,
        errorCode: 'INSUFFICIENT_ARGUMENT',
        errorMessage: reasonMsg,
        permanent: true,
        maxAttempts: EVAL_JOB_MAX_STAGE_ATTEMPTS,
      });
      return c.json(
        {
          error: {
            code: 'INSUFFICIENT_ARGUMENT',
            message: reasonMsg,
            details: {
              missing_rounds: evalReadiness.missingRounds,
              reasons: evalReadiness.reasons,
            },
          },
        },
        422,
      );
    }

    const prepared = await prepareEvaluationContext({
      debateId: debate.id,
      userId,
      topicId: topic.id,
      locale: debate.locale ?? 'en',
      assignedRound1Position: debate.assigned_round1_position,
      turns,
      round1ExitReason: debate.round1_exit_reason,
      round2ExitReason: debate.round2_exit_reason,
      steelmanExitReason: debate.steelman_exit_reason,
    });

    const execCtx = tryGetExecutionCtx(c);
    const aiProvider = deps.getAIProvider(c.env, execCtx, {
      maxExternalRequests: EVAL_ADVANCE_MAX_AI_REQUESTS,
    });
    const evaluationId = crypto.randomUUID();

    const localizedTopic = await resolveLocalizedTopic(
      repo,
      topic,
      debate.locale ?? 'en',
    );

    let stageResult;
    try {
      stageResult = await runSingleEvaluationStage({
        stage,
        evaluationId,
        debateId: debate.id,
        userId,
        topic: {
          title: localizedTopic.title,
          neutral_context: localizedTopic.neutral_context,
          position_a_label: localizedTopic.position_a_label,
          position_b_label: localizedTopic.position_b_label,
          common_args_json: localizedTopic.common_args_json,
          counterargs_json: localizedTopic.counterargs_json,
          eval_guidance_json: localizedTopic.eval_guidance_json,
        },
        assignedRound1Position: debate.assigned_round1_position,
        round1ExitReason: debate.round1_exit_reason,
        round2ExitReason: debate.round2_exit_reason,
        steelmanExitReason: debate.steelman_exit_reason,
        prepared,
        priorOutputs: job.stage_outputs,
        aiProvider,
      });
    } catch (err) {
      await aiProvider.flushUsageLogs?.();
      const classified = classifyStageError(err);
      const failedJob = await repo.failEvaluationJobStage({
        jobId: job.id,
        leaseToken,
        stage,
        errorCode: classified.code,
        errorMessage: classified.message,
        permanent: classified.permanent,
        maxAttempts: EVAL_JOB_MAX_STAGE_ATTEMPTS,
      });

      if (failedJob.status === 'queued') {
        const retryMs = classified.retryAfterSeconds * 1000;
        c.header('Retry-After', String(classified.retryAfterSeconds));
        return c.json(
          buildEvaluationJobSnapshot(failedJob, null, {
            retry_after_ms: retryMs,
            poll_after_ms: retryMs,
          }),
          202,
        );
      }

      return c.json(
        {
          ...buildEvaluationJobSnapshot(failedJob, null),
          error: {
            code: 'EVALUATION_UNAVAILABLE',
            message:
              'Evaluation stage failed after maximum retries. Call POST /evaluate to resume.',
          },
        },
        503,
      );
    }

    await aiProvider.flushUsageLogs?.();

    const completedStages: EvaluationJobStage[] = job.completed_stages.includes(
      stage,
    )
      ? [...job.completed_stages]
      : [...job.completed_stages, stage];

    const stageMeta: Record<string, unknown> = {
      last_provider: stageResult.usage.provider,
      last_model: stageResult.usage.model,
    };
    if (stage === 'eval_logic') {
      stageMeta['primary_provider'] = stageResult.usage.provider;
      stageMeta['primary_model'] = stageResult.usage.model;
    }

    // Intermediate stages (1..6): checkpoint to DB and return 202
    if (stageResult.nextStage !== 'completed') {
      const savedJob = await repo.saveEvaluationJobStage({
        jobId: job.id,
        leaseToken,
        stage,
        output: stageResult.output,
        nextStage: stageResult.nextStage,
        completedStages,
        meta: stageMeta,
      });

      return c.json(
        buildEvaluationJobSnapshot(savedJob, null, { poll_after_ms: 250 }),
        202,
      );
    }

    // Final stage (7: reflection_writer): assemble, cache, finalize atomically, complete job
    const allOutputs = {
      ...job.stage_outputs,
      reflection_writer: stageResult.output,
    } as Required<EvaluationStageOutputs>;

    const primaryProvider =
      (job.meta['primary_provider'] as AIProviderName | undefined) ??
      stageResult.usage.provider;
    const primaryModel =
      (job.meta['primary_model'] as string | undefined) ??
      stageResult.usage.model;

    const bundle = buildEvaluationBundleFromStageOutputs({
      evaluationId,
      debateId: debate.id,
      userId,
      prepared,
      stageOutputs: allOutputs,
      primaryProvider,
      primaryModel,
      topic: localizedTopic,
    });

    const isUnscoredOffTopic =
      bundle.evaluationRow.clarity_band === 0 &&
      bundle.evaluationRow.evidence_band === 0 &&
      bundle.evaluationRow.logic_band === 0 &&
      bundle.evaluationRow.pushback_band === 0 &&
      bundle.evaluationRow.steelman_band === 0 &&
      bundle.evaluationRow.consistency_band === 0 &&
      bundle.clientReport.xp_awarded === 0;

    // Never poison evaluation_cache with completely off-topic / unscored submissions
    if (!isUnscoredOffTopic) {
      await repo.getEvaluationCacheAdapter().set(prepared.inputHash, bundle);
    }

    const finalized = await finalizeAndPersistEvaluation({
      repo,
      debate,
      topic,
      turns,
      userId,
      bundle,
    });

    await repo.completeEvaluationJob({
      jobId: job.id,
      leaseToken,
      evaluationId: finalized.evaluation_id,
    });

    return c.json({
      status: 'completed',
      idempotent_hit: finalized.already_existed,
      idempotentHit: finalized.already_existed,
      evaluation: finalized.report,
      report: finalized.report,
      newly_unlocked_achievements: finalized.newly_unlocked_achievements,
      job_id: job.id,
    });
  });

  // GET /api/debates/:id/report
  app.get('/:id/report', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const [debate, activeEval] = await Promise.all([
      repo.getDebateByIdForUser(debateId, userId),
      repo.getActiveEvaluation(debateId, userId),
    ]);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    if (debate.status !== 'REFLECTION' && debate.status !== 'COMPLETE') {
      return c.json(
        {
          error: {
            code: 'REPORT_NOT_READY',
            message: 'Thinking Report is only available after evaluation.',
          },
        },
        409,
      );
    }

    if (!activeEval) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Report not found.' } },
        404,
      );
    }

    return c.json({ report: toSafeThinkingReportDTO(activeEval.report_json) });
  });

  // POST /api/debates/:id/complete (REFLECTION -> COMPLETE; strictly idempotent on COMPLETE)
  app.post('/:id/complete', async (c) => {
    const userId = c.get('userId');
    const debateId = c.req.param('id');
    const repo = deps.getRepo(c.env);

    const debate = await repo.getDebateByIdForUser(debateId, userId);
    if (!debate) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Debate not found.' } },
        404,
      );
    }

    if (debate.status === 'COMPLETE') {
      return c.json({
        status: debate.status,
        completed_at: debate.completed_at,
        idempotent_hit: true,
      });
    }

    try {
      const next = transitionDebate(toSnapshot(debate), 'COMPLETE', {
        turns: [],
      });
      const updated = await repo.updateDebate(debate.id, userId, {
        status: next.status,
        completed_at: next.completed_at,
      });
      return c.json({
        status: updated.status,
        completed_at: updated.completed_at,
      });
    } catch (err) {
      if (err instanceof DebateTransitionError) {
        return c.json(
          { error: { code: err.code, message: err.message } },
          409,
        );
      }
      throw err;
    }
  });

  return app;
}
