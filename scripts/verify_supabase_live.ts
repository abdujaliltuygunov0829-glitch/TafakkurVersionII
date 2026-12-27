// =============================================================================
// Project TAFAKKUR — Live Supabase PostgreSQL 17 / PostgREST Verification Script
// Excluded from `npm test` (vitest only matches `worker/src/**/__tests__`).
// Run with:
//   npx tsx scripts/verify_supabase_live.ts
// Requires SUPABASE_URL, SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY), and
// SUPABASE_SERVICE_ROLE_KEY in `.dev.vars` or environment. NEVER prints secrets.
// =============================================================================

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ExecutionContext } from '@cloudflare/workers-types';
import { SupabaseRestRepository } from '../worker/src/db/supabaseRest.ts';
import { normalizeSupabaseUrl, type WorkerBindings } from '../worker/src/env.ts';
import { createApp } from '../worker/src/index.ts';

function loadEnvFile(filePath: string): Record<string, string> {
  const loaded: Record<string, string> = {};
  if (!existsSync(filePath)) return loaded;
  const raw = readFileSync(filePath, 'utf8');
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) {
      loaded[key] = val;
      if (process.env[key] === undefined) process.env[key] = val;
    }
  }
  return loaded;
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function createTempAuthUser(
  supabaseUrl: string,
  serviceRoleKey: string,
  email: string,
  password: string,
): Promise<string> {
  const res = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to create temp auth user: HTTP ${res.status}`);
  }
  const data = (await res.json()) as { id: string };
  return data.id;
}

async function signInForJwt(
  supabaseUrl: string,
  anonKey: string,
  email: string,
  password: string,
): Promise<string> {
  const res = await fetch(
    `${supabaseUrl}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    },
  );
  if (!res.ok) {
    throw new Error(`Failed to sign in temp user: HTTP ${res.status}`);
  }
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

async function main(): Promise<void> {
  loadEnvFile(resolve(process.cwd(), '.dev.vars'));
  loadEnvFile(resolve(process.cwd(), '.env.local'));

  const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL ?? '');
  const serviceRoleKey =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const anonKey =
    process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.VITE_SUPABASE_ANON_KEY?.trim();

  if (
    !supabaseUrl ||
    !serviceRoleKey ||
    !anonKey ||
    supabaseUrl.includes('YOUR_PROJECT_REF')
  ) {
    console.error(
      'Missing real SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or SUPABASE_ANON_KEY in .dev.vars / .env.local.',
    );
    process.exit(1);
  }

  const repo = new SupabaseRestRepository({ supabaseUrl, serviceRoleKey });
  const app = createApp();
  const execCtx = {
    waitUntil(_p: Promise<unknown>) {},
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;

  const env: WorkerBindings = {
    SUPABASE_URL: supabaseUrl,
    SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
    SUPABASE_JWT_SECRET: process.env.SUPABASE_JWT_SECRET,
    SUPABASE_JWKS_URL: process.env.SUPABASE_JWKS_URL,
    ALLOWED_ORIGIN: 'http://localhost:5173',
  };

  const createdUserIds: string[] = [];
  const runId = crypto.randomUUID().slice(0, 8);
  const password = `Tafakkur!${crypto.randomUUID().slice(0, 12)}`;

  try {
    // 1. Verify seed counts (15 topics, 9 achievements)
    const [topics, catalog] = await Promise.all([
      repo.listActiveTopics(),
      repo.listAchievementCatalog(),
    ]);
    assert(topics.length === 15, `Expected 15 active topics, got ${topics.length}`);
    assert(catalog.length === 9, `Expected 9 achievements, got ${catalog.length}`);
    console.log('[PASS] Seed counts verified: 15 topics, 9 achievements');

    // 2. Create two temp auth users & obtain real JWTs
    const emailA = `verify_a_${runId}@tafakkur.local`;
    const emailB = `verify_b_${runId}@tafakkur.local`;
    const userA = await createTempAuthUser(supabaseUrl, serviceRoleKey, emailA, password);
    createdUserIds.push(userA);
    const userB = await createTempAuthUser(supabaseUrl, serviceRoleKey, emailB, password);
    createdUserIds.push(userB);

    const jwtA = await signInForJwt(supabaseUrl, anonKey, emailA, password);
    const jwtB = await signInForJwt(supabaseUrl, anonKey, emailB, password);

    const callApi = (path: string, jwt: string, init?: RequestInit) =>
      app.fetch(
        new Request(`http://127.0.0.1:8787${path}`, {
          ...init,
          headers: {
            Authorization: `Bearer ${jwt}`,
            'Content-Type': 'application/json',
            ...(init?.headers as Record<string, string> | undefined),
          },
        }),
        env,
        execCtx,
      );

    // 3. GET /api/me & GET /api/topics/daily
    const meRes = await callApi('/api/me', jwtA);
    assert(meRes.status === 200, `GET /api/me returned ${meRes.status}`);
    const dailyRes = await callApi('/api/topics/daily', jwtA);
    assert(dailyRes.status === 200, `GET /api/topics/daily returned ${dailyRes.status}`);
    const dailyJson = (await dailyRes.json()) as { topic: { id: string } };
    console.log('[PASS] Real JWT auth verified on /api/me and /api/topics/daily');

    // 4. Create debate & test cross-tenant 404 for User B
    const createRes = await callApi('/api/debates', jwtA, {
      method: 'POST',
      body: JSON.stringify({ topic_id: dailyJson.topic.id }),
    });
    assert(createRes.status === 201, `POST /api/debates returned ${createRes.status}`);
    const { debate } = (await createRes.json()) as {
      debate: { id: string; assigned_round1_position: 'POSITION_A' | 'POSITION_B' };
    };
    const crossTenantRes = await callApi(`/api/debates/${debate.id}`, jwtB);
    assert(
      crossTenantRes.status === 404,
      `Expected cross-tenant 404, got ${crossTenantRes.status}`,
    );
    console.log('[PASS] Cross-tenant isolation verified (HTTP 404)');

    // 5. Start debate & test concurrent double-call append_debate_turn (turn_index 1 & 2, zero collision)
    const startRes = await callApi(`/api/debates/${debate.id}/start`, jwtA, {
      method: 'POST',
    });
    assert(startRes.status === 200, `POST /start returned ${startRes.status}`);

    const [t1, t2] = await Promise.all([
      repo.appendDebateTurn({
        debateId: debate.id,
        userId: userA,
        round: 'ROUND_1',
        speaker: 'user',
        position: debate.assigned_round1_position,
        content: 'Concurrent turn A.',
        wordCount: 3,
      }),
      repo.appendDebateTurn({
        debateId: debate.id,
        userId: userA,
        round: 'ROUND_1',
        speaker: 'user',
        position: debate.assigned_round1_position,
        content: 'Concurrent turn B.',
        wordCount: 3,
      }),
    ]);
    const indices = [t1.turn_index, t2.turn_index].sort((a, b) => a - b);
    assert(
      indices[0] === 1 && indices[1] === 2,
      `Expected concurrent turn indices [1, 2], got ${JSON.stringify(indices)}`,
    );
    console.log('[PASS] Concurrent append_debate_turn verified (indices 1 & 2, zero collision)');

    // 6. Rate-limit check (2 allowed, 3rd blocked)
    const bucketKey = `verify:${runId}:rate`;
    const r1 = await repo.checkAndIncrementRateLimit({
      bucketKey,
      userId: userA,
      endpoint: '/api/verify',
      windowSeconds: 60,
      maxRequests: 2,
    });
    const r2 = await repo.checkAndIncrementRateLimit({
      bucketKey,
      userId: userA,
      endpoint: '/api/verify',
      windowSeconds: 60,
      maxRequests: 2,
    });
    const r3 = await repo.checkAndIncrementRateLimit({
      bucketKey,
      userId: userA,
      endpoint: '/api/verify',
      windowSeconds: 60,
      maxRequests: 2,
    });
    assert(r1 === true && r2 === true && r3 === false, `Rate limit sequence failed: ${r1},${r2},${r3}`);
    console.log('[PASS] check_and_increment_rate_limit verified (true, true, false)');

    // 7. Advance to EVALUATING and verify finalize_evaluation_atomic replay idempotency
    const r2Pos = debate.assigned_round1_position === 'POSITION_A' ? 'POSITION_B' : 'POSITION_A';
    await repo.updateDebate(debate.id, userA, { status: 'SWITCH', round1_exit_reason: 'user_normal' });
    await repo.updateDebate(debate.id, userA, { status: 'ROUND_2' });
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: userA,
      round: 'ROUND_2',
      speaker: 'user',
      position: r2Pos,
      content: 'Round 2 verification turn.',
      wordCount: 4,
    });
    await repo.updateDebate(debate.id, userA, { status: 'STEELMAN', round2_exit_reason: 'user_normal' });
    await repo.appendDebateTurn({
      debateId: debate.id,
      userId: userA,
      round: 'STEELMAN',
      speaker: 'user',
      position: r2Pos,
      content: 'Steelman verification turn.',
      wordCount: 3,
    });
    await repo.updateDebate(debate.id, userA, { status: 'EVALUATING', steelman_exit_reason: 'user_normal' });

    const evalId = crypto.randomUUID();
    const evalRow = {
      id: evalId,
      debate_id: debate.id,
      user_id: userA,
      is_active: true as const,
      provider: 'groq' as const,
      model: 'openai/gpt-oss-120b',
      prompt_version: 'prompt-bundle-v1.0.0',
      rubric_version: 'v1.0.0',
      pipeline_version: 'v1.0.0',
      qualification_rules_version: 'v1.0.0',
      scoring_config_version: 'v1.0.0',
      clarity_band: 3 as const,
      evidence_band: 2 as const,
      logic_band: 3 as const,
      pushback_band: 2 as const,
      steelman_band: 3 as const,
      consistency_band: 3 as const,
      overall_confidence: 'high' as const,
      checklist_flags_json: {},
      cross_side_analysis_json: {},
      report_json: {
        evaluation_id: evalId,
        debate_id: debate.id,
        versions: {
          rubric_version: 'v1.0.0',
          pipeline_version: 'v1.0.0',
          qualification_rules_version: 'v1.0.0',
          scoring_config_version: 'v1.0.0',
        },
        dimensions: {
          clarity: { dimension: 'clarity' as const, band: 3 as const, label: 'Sharp' as const, summary: 'Clear.' },
          evidence: { dimension: 'evidence' as const, band: 2 as const, label: 'Solid' as const, summary: 'Solid.' },
          logic: { dimension: 'logic' as const, band: 3 as const, label: 'Sharp' as const, summary: 'Sound.' },
          pushback: { dimension: 'pushback' as const, band: 2 as const, label: 'Solid' as const, summary: 'Engaged.' },
          steelman: { dimension: 'steelman' as const, band: 3 as const, label: 'Sharp' as const, summary: 'Fair.' },
          consistency: { dimension: 'consistency' as const, band: 3 as const, label: 'Sharp' as const, summary: 'Consistent.' },
        },
        annotations: [],
        cross_side_summary: {
          headline: 'Live verification run.',
          strongest_round1_point: 'T1.',
          strongest_round2_point: 'T3.',
          steelman_takeaway: 'T4.',
          next_practice_focus: 'Evidence.',
        },
        xp_awarded: 120,
        newly_unlocked_achievements: [],
        created_at: new Date().toISOString(),
      },
      input_hash: '0'.repeat(64),
    };

    const fin1 = await repo.finalizeEvaluationAtomic({
      evaluationRow: evalRow,
      annotationRows: [],
      profilePatch: { total_xp: 120, completed_debates_count: 1, weekly_sessions_completed: 1 },
      achievementsToInsert: [],
      advanceToReflection: true,
    });
    const fin2 = await repo.finalizeEvaluationAtomic({
      evaluationRow: evalRow,
      annotationRows: [],
      profilePatch: { total_xp: 999, completed_debates_count: 9 },
      achievementsToInsert: [],
      advanceToReflection: true,
    });
    const profAfter = await repo.getThinkingProfile(userA);
    assert(fin1.already_existed === false, 'First finalize must have already_existed=false');
    assert(fin2.already_existed === true, 'Replay finalize must have already_existed=true');
    assert(profAfter?.total_xp === 120, `Expected XP=120 after replay, got ${profAfter?.total_xp}`);
    console.log('[PASS] finalize_evaluation_atomic replay idempotency verified (XP=120, zero duplication)');

    console.log('\nALL LIVE SUPABASE CHECKS PASSED');
  } finally {
    for (const uid of createdUserIds) {
      await repo.deleteAuthUser(uid).catch(() => {});
    }
    console.log(`Cleaned up ${createdUserIds.length} temporary auth user(s).`);
  }
}

main().catch((err) => {
  console.error('Live Supabase verification failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
