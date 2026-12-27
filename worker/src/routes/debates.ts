// =============================================================================
// Project TAFAKKUR — Debate Lifecycle, Turns & Evaluation API Routes
// Enforces ownership checks (404 on missing or cross-tenant), Zod validation,
// state machine transitions, idempotent evaluation, and AI outage resilience.
// =============================================================================

import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { computeLevelFromXp } from '../../../shared/config/scoring_config_v1.js';
import type {
  AchievementBadgeViewDTO,
  ArgumentQualification,
  DebateRound,
  DebateStatus,
  ExitReason,
} from '../../../shared/types/domain.js';
import type { AIProvider } from '../ai/types.js';
import type {
  DebateRecord,
  TafakkurRepository,
  ThinkingProfileRecord,
  TurnRecord,
} from '../db/repository.js';
import {
  resolveDevNoDbMode,
  resolveEvalPipelineMode,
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
import type { AuthContextVariables } from '../middleware/auth.js';
import {
  createRateLimitMiddleware,
  parseBoundedJsonBody,
} from '../middleware/rateLimit.js';
import {
  DebateEngineError,
  resolveUserPositionForRound,
  runDebateTurn,
} from '../pipeline/debateEngine.js';
import { runEvaluationPipeline } from '../pipeline/evaluationPipeline.js';
import {
  toDebateViewDTO,
  toSafeThinkingReportDTO,
  toTurnViewDTO,
} from './dto.js';

const createDebateSchema = z.object({
  topic_id: z.string().min(1),
});

const postTurnSchema = z.object({
  content: z.string().trim().min(1).max(3000),
});

const finishRoundSchema = z.object({
  forceEarly: z.boolean().optional(),
});

const MAX_USER_TURNS_PER_ROUND = 6;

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

export interface DebatesRouteDeps {
  readonly getRepo: (env: WorkerBindings) => TafakkurRepository;
  readonly getAIProvider: (
    env: WorkerBindings,
    execCtx?: { waitUntil(p: Promise<unknown>): void },
  ) => AIProvider;
}

export function createDebatesRoutes(
  deps: DebatesRouteDeps,
): Hono<{ Bindings: WorkerBindings; Variables: AuthContextVariables }> {
  const app = new Hono<{
    Bindings: WorkerBindings;
    Variables: AuthContextVariables;
  }>();

  const turnRateLimiter = createRateLimitMiddleware(deps.getRepo, {
    endpoint: 'debate_turns',
    windowSeconds: 60,
    maxRequests: 20,
  });

  const evalRateLimiter = createRateLimitMiddleware(deps.getRepo, {
    endpoint: 'debate_evaluate',
    windowSeconds: 60,
    maxRequests: 5,
  });

  // POST /api/debates
  app.post('/', async (c) => {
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
    const topic = await repo.getTopicById(validated.data.topic_id);
    if (!topic || !topic.is_active) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Topic not found.' } },
        404,
      );
    }

    const historyCounts = await repo.getUserPositionHistoryCounts(userId);
    const assigned = assignRound1Position({
      method: 'balanced_history',
      historyCounts,
      seed: `${userId}:${topic.id}`,
    });

    const debate = await repo.createDebate({
      userId,
      topicId: topic.id,
      assignedRound1Position: assigned,
    });

    return c.json({ debate: toDebateViewDTO(debate, topic, []) }, 201);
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

    const repo = deps.getRepo(c.env);
    const debates = await repo.listUserDebates(userId, limit, offset);
    return c.json({
      debates: debates.map((d) => ({
        id: d.id,
        topic_id: d.topic_id,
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

    return c.json({ debate: toDebateViewDTO(debate, topic, turns) });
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
    const aiProvider = deps.getAIProvider(c.env, execCtx);

    let aiOutcome;
    try {
      aiOutcome = await runDebateTurn({
        debate: toSnapshot(debate),
        topic: {
          title: topic.title,
          neutral_context: topic.neutral_context,
          position_a_label: topic.position_a_label,
          position_b_label: topic.position_b_label,
          common_args_json: topic.common_args_json,
          counterargs_json: topic.counterargs_json,
        },
        history: existingTurns,
        incomingUserMessage: validated.data.content,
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

    const savedAiTurn = await repo.appendDebateTurn({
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
              code: 'MISSING_USER_TURN',
              message: `At least one user turn in ${debate.status} is required before finishing the round.`,
            },
          },
          409,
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

  // POST /api/debates/:id/evaluate (Idempotent)
  app.post('/:id/evaluate', evalRateLimiter, async (c) => {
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

    // Idempotency: if an active evaluation already exists, return it immediately (0 AI calls).
    // If a prior attempt crashed after persisting the evaluation but before advancing
    // EVALUATING -> REFLECTION, finish advancing state without double-awarding XP.
    const existingEval = await repo.getActiveEvaluation(debate.id, userId);
    if (existingEval) {
      if (debate.status === 'EVALUATING') {
        const turns = await repo.listTurnsForDebate(debate.id, userId);
        const next = transitionDebate(toSnapshot(debate), 'REFLECTION', {
          turns,
        });
        await repo.updateDebate(debate.id, userId, { status: next.status });
      }
      return c.json({
        report: toSafeThinkingReportDTO(existingEval.report_json),
        newly_unlocked_achievements: [],
        idempotentHit: true,
      });
    }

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

    const execCtx = tryGetExecutionCtx(c);
    const aiProvider = deps.getAIProvider(c.env, execCtx);
    const evaluationId = crypto.randomUUID();

    let bundle;
    try {
      bundle = await runEvaluationPipeline({
        evaluationId,
        debateId: debate.id,
        userId,
        topicId: topic.id,
        topic: {
          title: topic.title,
          neutral_context: topic.neutral_context,
          position_a_label: topic.position_a_label,
          position_b_label: topic.position_b_label,
          common_args_json: topic.common_args_json,
          counterargs_json: topic.counterargs_json,
          eval_guidance_json: topic.eval_guidance_json,
        },
        assignedRound1Position: debate.assigned_round1_position,
        turns,
        round1ExitReason: debate.round1_exit_reason,
        round2ExitReason: debate.round2_exit_reason,
        steelmanExitReason: debate.steelman_exit_reason,
        aiProvider,
        cache: repo.getEvaluationCacheAdapter(),
        pipelineMode: resolveEvalPipelineMode(c.env),
      });
    } catch {
      await aiProvider.flushUsageLogs?.();
      // Keep status in EVALUATING so client can retry cleanly
      return c.json(
        {
          error: {
            code: 'EVALUATION_UNAVAILABLE',
            message:
              'Evaluation pipeline is temporarily unavailable. Please retry.',
          },
        },
        503,
      );
    }

    await aiProvider.flushUsageLogs?.();

    // Prepare thinking_profiles patch (non-negative XP, rolling bands, Training Rhythm)
    const thinkingProfile = await repo.getThinkingProfile(userId);
    const userTotalWords = turns
      .filter((t) => t.speaker === 'user')
      .reduce((sum, t) => sum + t.word_count, 0);

    let profilePatch: Partial<ThinkingProfileRecord> | null = null;
    if (thinkingProfile && userTotalWords > 0) {
      const prevCount = thinkingProfile.completed_debates_count;
      const nextXp =
        thinkingProfile.total_xp + Math.max(0, bundle.clientReport.xp_awarded);
      const nextLevel = computeLevelFromXp(nextXp);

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

    // Evaluate newly unlocked rare achievements (including current debate in history)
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
      current_rhythm_weeks: thinkingProfile?.current_rhythm_weeks ?? 0,
    });

    const catalogByCode = new Map(catalog.map((item) => [item.code, item]));
    const newBadges: AchievementBadgeViewDTO[] = [];
    const rowsToInsert: Array<{
      achievement_id: string;
      debate_id: string | null;
      evaluation_id: string | null;
      evidence_debate_ids: readonly string[];
    }> = [];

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

    // Validate EVALUATING -> REFLECTION transition before atomic finalization
    const shouldAdvance = debate.status === 'EVALUATING';
    if (shouldAdvance) {
      transitionDebate(toSnapshot(debate), 'REFLECTION', { turns });
    }

    // Single atomic finalization: evaluation + annotations + profile + achievements + REFLECTION status
    const finalized = await repo.finalizeEvaluationAtomic({
      evaluationRow: {
        ...bundle.evaluationRow,
        report_json: toSafeThinkingReportDTO({
          ...bundle.clientReport,
          newly_unlocked_achievements: newBadges,
        }),
      },
      annotationRows: bundle.annotationRows,
      profilePatch,
      achievementsToInsert: rowsToInsert,
      advanceToReflection: shouldAdvance,
    });

    if (finalized.already_existed) {
      const existingEval = await repo.getActiveEvaluation(debate.id, userId);
      if (existingEval) {
        return c.json({
          report: toSafeThinkingReportDTO(existingEval.report_json),
          newly_unlocked_achievements: [],
          idempotentHit: true,
        });
      }
    }

    return c.json({
      report: toSafeThinkingReportDTO({
        ...bundle.clientReport,
        newly_unlocked_achievements: newBadges,
      }),
      newly_unlocked_achievements: newBadges,
      idempotentHit: false,
    });
  });

  // GET /api/debates/:id/report
  app.get('/:id/report', async (c) => {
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

    const activeEval = await repo.getActiveEvaluation(debate.id, userId);
    if (!activeEval) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Report not found.' } },
        404,
      );
    }

    return c.json({ report: toSafeThinkingReportDTO(activeEval.report_json) });
  });

  // POST /api/debates/:id/complete (REFLECTION -> COMPLETE)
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
