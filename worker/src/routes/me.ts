// =============================================================================
// Project TAFAKKUR — User Profile, Preferences, Privacy Export & Account Wipe
// Routes: GET /api/me, PATCH /api/me/preferences, GET /api/me/export, DELETE /api/me
// =============================================================================

import { Hono } from 'hono';
import { z } from 'zod';
import { SUPPORTED_LOCALES } from '../../../shared/types/domain.js';
import {
  RepositoryConflictError,
  type TafakkurRepository,
} from '../db/repository.js';
import type { WorkerBindings } from '../env.js';
import type { AuthContextVariables } from '../middleware/auth.js';
import {
  createRateLimitMiddleware,
  parseBoundedJsonBody,
} from '../middleware/rateLimit.js';
import { toSafeThinkingReportDTO, toTurnViewDTO } from './dto.js';

export const EXPORT_MAX_DEBATES = 30;

const updatePreferencesSchema = z
  .object({
    handle: z
      .string()
      .trim()
      .min(3)
      .max(32)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Handle may only contain letters, digits, _ and -')
      .optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    weekly_goal: z.number().int().min(1).max(7).optional(),
    locale: z.enum(SUPPORTED_LOCALES).optional(),
  })
  .refine(
    (v) =>
      v.handle !== undefined ||
      v.timezone !== undefined ||
      v.weekly_goal !== undefined ||
      v.locale !== undefined,
    { message: 'At least one preference field must be provided.' },
  );

export function createMeRoutes(
  getRepo: (env: WorkerBindings) => TafakkurRepository,
): Hono<{ Bindings: WorkerBindings; Variables: AuthContextVariables }> {
  const app = new Hono<{
    Bindings: WorkerBindings;
    Variables: AuthContextVariables;
  }>();

  const preferencesRateLimiter = createRateLimitMiddleware(getRepo, {
    endpoint: 'me_preferences',
    windowSeconds: 60,
    maxRequests: 15,
  });

  const exportRateLimiter = createRateLimitMiddleware(getRepo, {
    endpoint: 'me_export',
    windowSeconds: 60,
    maxRequests: 5,
  });

  app.get('/', async (c) => {
    const userId = c.get('userId');
    const repo = getRepo(c.env);

    const [profile, thinkingProfile, achievements] = await Promise.all([
      repo.getUserProfile(userId),
      repo.getThinkingProfile(userId),
      repo.listUnlockedAchievements(userId),
    ]);

    if (!profile) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'User profile not found.' } },
        404,
      );
    }

    return c.json({
      profile: {
        id: profile.id,
        display_name: profile.display_name,
        handle: profile.handle,
        weekly_goal: profile.training_rhythm_target,
        timezone: profile.timezone,
        locale: profile.locale ?? 'en',
        onboarding_completed: profile.onboarding_completed,
        created_at: profile.created_at,
      },
      thinking_profile: thinkingProfile,
      achievements,
    });
  });

  app.patch('/preferences', preferencesRateLimiter, async (c) => {
    const userId = c.get('userId');
    const parsedBody = await parseBoundedJsonBody(c, 16_384);
    if (!parsedBody.ok) {
      return c.json(
        { error: { code: parsedBody.code, message: parsedBody.message } },
        parsedBody.status,
      );
    }

    const validated = updatePreferencesSchema.safeParse(parsedBody.data);
    if (!validated.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: validated.error.issues[0]?.message ?? 'Invalid preferences.',
          },
        },
        400,
      );
    }

    const repo = getRepo(c.env);
    try {
      const updated = await repo.updateUserPreferences(userId, validated.data);
      if (!updated) {
        return c.json(
          { error: { code: 'NOT_FOUND', message: 'User profile not found.' } },
          404,
        );
      }
      return c.json({
        profile: {
          id: updated.id,
          display_name: updated.display_name,
          handle: updated.handle,
          weekly_goal: updated.training_rhythm_target,
          timezone: updated.timezone,
          locale: updated.locale ?? 'en',
          onboarding_completed: updated.onboarding_completed,
          updated_at: updated.updated_at,
        },
      });
    } catch (err) {
      if (err instanceof RepositoryConflictError) {
        return c.json(
          {
            error: {
              code: 'HANDLE_TAKEN',
              message: 'That handle is already in use.',
            },
          },
          409,
        );
      }
      throw err;
    }
  });

  app.get('/export', exportRateLimiter, async (c) => {
    const userId = c.get('userId');
    const repo = getRepo(c.env);

    const [profile, thinkingProfile, achievements, rawDebates, evaluations] =
      await Promise.all([
        repo.getUserProfile(userId),
        repo.getThinkingProfile(userId),
        repo.listUnlockedAchievements(userId),
        repo.listUserDebates(userId, EXPORT_MAX_DEBATES + 1, 0),
        repo.listActiveEvaluationsForUser(userId),
      ]);

    const truncated = rawDebates.length > EXPORT_MAX_DEBATES;
    const debates = truncated
      ? rawDebates.slice(0, EXPORT_MAX_DEBATES)
      : rawDebates;

    const evalByDebateId = new Map(
      evaluations.map((e) => [e.debate_id, toSafeThinkingReportDTO(e.report_json)]),
    );

    const exportedDebates = await Promise.all(
      debates.map(async (debate) => {
        const turns = await repo.listTurnsForDebate(debate.id, userId);
        return {
          id: debate.id,
          topic_id: debate.topic_id,
          assigned_round1_position: debate.assigned_round1_position,
          status: debate.status,
          round1_exit_reason: debate.round1_exit_reason,
          round2_exit_reason: debate.round2_exit_reason,
          steelman_exit_reason: debate.steelman_exit_reason,
          completed_at: debate.completed_at,
          created_at: debate.created_at,
          turns: turns.map(toTurnViewDTO),
          thinking_report: evalByDebateId.get(debate.id) ?? null,
        };
      }),
    );

    return c.json({
      exported_at: new Date().toISOString(),
      export_limit: EXPORT_MAX_DEBATES,
      truncated,
      profile,
      thinking_profile: thinkingProfile,
      achievements,
      debates: exportedDebates,
    });
  });

  app.delete('/', async (c) => {
    const userId = c.get('userId');
    const repo = getRepo(c.env);
    await repo.deleteAuthUser(userId);
    return c.json({ deleted: true });
  });

  return app;
}
