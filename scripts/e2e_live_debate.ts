// =============================================================================
// Project TAFAKKUR — Full LIVE End-to-End Debate Verification Script
// Excluded from `npm test` (vitest only matches `worker/src/**/__tests__`).
// Run with:
//   npx tsx scripts/e2e_live_debate.ts
// Drives the real Hono `createApp()` + `InMemoryTafakkurRepository` against the
// real AI provider(s) configured in `.dev.vars`. NEVER prints any API key.
// =============================================================================

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ExecutionContext } from '@cloudflare/workers-types';
import type {
  DebatePosition,
  ThinkingReportDTO,
} from '../shared/types/domain.ts';
import { isEchoOfUserTurn } from '../worker/src/ai/jsonGuard.ts';
import { resetSharedLocalInMemoryRepo } from '../worker/src/db/inMemoryRepo.ts';
import type { WorkerBindings } from '../worker/src/env.ts';
import { createApp } from '../worker/src/index.ts';

const BASE_URL = 'http://127.0.0.1:8787';
const TURN_PACE_MS = 2500;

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

function loadDevVars(filePath: string): Record<string, string> {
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
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
  return loaded;
}

function collectSecrets(env: Record<string, string | undefined>): string[] {
  const secretKeys = [
    'GEMINI_API_KEY',
    'GROQ_API_KEY',
    'OPENROUTER_API_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_SECRET_KEY',
    'SUPABASE_JWT_SECRET',
  ];
  const secrets: string[] = [];
  for (const k of secretKeys) {
    const v = env[k]?.trim();
    if (
      v &&
      v.length >= 8 &&
      !v.startsWith('REPLACE_WITH_') &&
      !v.startsWith('YOUR_')
    ) {
      secrets.push(v);
    }
  }
  return secrets;
}

function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of secrets) {
    if (s) out = out.split(s).join('[REDACTED]');
  }
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function findForbiddenKeys(payload: unknown, path = '$'): string[] {
  const hits: string[] = [];
  if (Array.isArray(payload)) {
    payload.forEach((item, idx) =>
      hits.push(...findForbiddenKeys(item, `${path}[${idx}]`)),
    );
    return hits;
  }
  if (typeof payload !== 'object' || payload === null) return hits;
  for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
    if (FORBIDDEN_CLIENT_KEYS.has(k)) {
      hits.push(`${path}.${k}`);
    }
    hits.push(...findForbiddenKeys(v, `${path}.${k}`));
  }
  return hits;
}

interface TurnScript {
  readonly r1t1: string;
  readonly r1t2: string;
  readonly r2t1: string;
  readonly r2t2: string;
  readonly steelman: string;
}

function buildTopicArguments(
  slug: string,
  r1Position: DebatePosition,
): TurnScript {
  if (slug === 'social-media-legal-liability-teen-harm') {
    if (r1Position === 'POSITION_A') {
      // R1 = FOR liability; R2 = AGAINST liability; STEELMAN = strongest case AGAINST R1 (i.e. POSITION_B)
      return {
        r1t1: 'Social media companies intentionally engineer addictive feeds for teens, so they should obviously be held legally responsible when kids get hurt.',
        r1t2: 'Internal documents and product-liability precedent prove that infinite scroll and recommendation algorithms are defective designs rather than neutral speech, and because every single spike in teen anxiety is caused by these feeds, strict legal liability is the only way to make platforms safe.',
        r2t1: 'Holding platforms broadly liable is unworkable because teen mental health is shaped by family stress, academic pressure, sleep, and offline peers, making it nearly impossible for courts to isolate a single app as the legal cause of harm.',
        r2t2: 'Besides, you cannot regulate product design without forcing platforms to censor lawful teen speech—unlike physical products, digital tools should never face legal liability for foreseeable harm when users choose to open the app.',
        steelman:
          'Even if algorithmic feeds carry real risks, the strongest case against broad platform liability is that mental health harms are genuinely multi-causal, and vague tort exposure could push companies toward intrusive age-ID surveillance and aggressive over-moderation that cuts vulnerable teens off from supportive online communities.',
      };
    }
    // R1 = AGAINST liability; R2 = FOR liability; STEELMAN = strongest case AGAINST R1 (i.e. POSITION_A)
    return {
      r1t1: 'Platforms just host user posts, so blaming them legally for teen mental health issues makes no sense.',
      r1t2: 'Teen distress has dozens of offline causes like school pressure and family dynamics, so courts can never prove causation, and any legal liability rule would automatically destroy free expression online and shut down every community teens rely on.',
      r2t1: 'We can hold platforms accountable for product-design defects—like infinite scroll, autoplay, and engagement-maximizing loops—without punishing them for hosting individual user posts, just like product-safety law works in other industries.',
      r2t2: 'In fact, because voluntary safety pledges have completely failed, courts should presume platforms caused any teen distress whenever an algorithm was active, even without isolating offline factors.',
      steelman:
        'The strongest case for holding platforms legally responsible is that recommendation engines and compulsive UI hooks are deliberate engineering choices rather than passive message boards, so a clear statutory duty of care for foreseeable design harms aligns corporate incentives with adolescent safety without requiring government censorship of individual speech.',
    };
  }

  // Generic realistic fallback for any other daily topic
  const aFirst = r1Position === 'POSITION_A';
  return {
    r1t1: aFirst
      ? 'The evidence clearly favors taking this measure because the benefits are obvious and immediate.'
      : 'The drawbacks of this measure are obvious, so we should reject it outright.',
    r1t2: aFirst
      ? 'Every real-world case shows this policy improves outcomes across the board without meaningful downsides, and waiting for perfect consensus only delays necessary progress.'
      : 'Every real-world attempt to impose this policy has backfired across the board, creating bureaucratic costs and unintended harms that outweigh any theoretical benefit.',
    r2t1: aFirst
      ? 'Looking from the other side, real-world constraints and distributional trade-offs mean a blanket policy often burdens the groups with the least flexibility to adapt.'
      : 'Looking from the other side, targeted rules can solve collective-action failures that individuals cannot fix on their own, especially when incentives are misaligned.',
    r2t2: aFirst
      ? 'In fact, we should only accept a policy if there is zero uncertainty about every downstream effect, whereas the status quo needs no proof at all.'
      : 'In fact, even partial evidence of harm justifies sweeping intervention immediately, regardless of enforcement costs or edge cases.',
    steelman:
      'The strongest, most charitable case for the opposing view is that it protects a genuine core value—balancing systemic accountability against unintended real-world trade-offs—and highlights practical constraints that cannot be dismissed with slogans.',
  };
}

async function probeLiveDevServer(): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1000);
  try {
    const res = await fetch(`${BASE_URL}/api/health`, {
      signal: controller.signal,
    });
    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      return `UP (HTTP ${res.status}, payload=${JSON.stringify(json)}) — Note: if started before the latest Pass 6/bugfix edits, restart \`npm run dev:api\` so wrangler loads prompt-debate_turn-v1.1.0.`;
    }
    return `RESPONDED HTTP ${res.status} on ${BASE_URL}/api/health`;
  } catch {
    return `NOT RUNNING on ${BASE_URL} (1s probe timed out/refused) — start with \`npm run dev:api\`.`;
  } finally {
    clearTimeout(timer);
  }
}

interface TurnCapture {
  readonly label: string;
  readonly round: string;
  readonly httpStatus: number;
  readonly userTurn: {
    readonly id: string;
    readonly turn_index: number;
    readonly turn_code: string;
    readonly position: string;
    readonly content: string;
  };
  readonly aiTurn: {
    readonly id: string;
    readonly turn_index: number;
    readonly turn_code: string;
    readonly position: string;
    readonly content: string;
  };
  readonly readiness_flag: string | null;
  readonly challenge_type: string | null;
  readonly probe_focus: string | null;
  readonly missed_point: string | null;
  readonly devTurnLog: string | null;
  readonly isEcho: boolean;
  readonly endsWithQuestion: boolean;
  readonly questionCount: number;
  readonly wordCount: number;
  readonly preSwitchSpoiler: boolean;
}

interface CheckResult {
  readonly name: string;
  readonly pass: boolean;
  readonly detail: string;
}

async function main(): Promise<void> {
  const devVars = loadDevVars(resolve(process.cwd(), '.dev.vars'));
  const mergedEnv: Record<string, string | undefined> = {
    ...process.env,
    ...devVars,
  };
  const secrets = collectSecrets(mergedEnv);

  const liveServerStatus = await probeLiveDevServer();

  // Capture [dev_turn] and [ai_usage] console lines safely
  const capturedDevTurnLogs: string[] = [];
  const capturedUsageLogs: string[] = [];
  const allCapturedLogs: string[] = [];

  const origInfo = console.info.bind(console);
  const origLog = console.log.bind(console);
  const origWarn = console.warn.bind(console);
  const origError = console.error.bind(console);

  const intercept = (args: unknown[]) => {
    const line = redactSecrets(args.map(String).join(' '), secrets);
    if (line.includes('[dev_turn]')) {
      capturedDevTurnLogs.push(line);
      allCapturedLogs.push(line);
    } else if (line.includes('[ai_usage]')) {
      capturedUsageLogs.push(line);
      allCapturedLogs.push(line);
    }
  };

  console.info = (...args: unknown[]) => {
    intercept(args);
  };
  console.warn = (...args: unknown[]) => {
    intercept(args);
  };

  const repo = resetSharedLocalInMemoryRepo({ logUsageToConsole: true });
  const app = createApp();

  const waitUntilPromises: Promise<unknown>[] = [];
  const execCtx = {
    waitUntil(p: Promise<unknown>) {
      waitUntilPromises.push(p);
    },
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;

  const workerEnv: WorkerBindings = {
    DEV_NO_DB: 'true',
    ENVIRONMENT: 'local',
    GEMINI_API_KEY: mergedEnv.GEMINI_API_KEY,
    GEMINI_ENDPOINT_MODE: mergedEnv.GEMINI_ENDPOINT_MODE,
    GEMINI_BASE_URL: mergedEnv.GEMINI_BASE_URL,
    GEMINI_MODEL_DEBATE: mergedEnv.GEMINI_MODEL_DEBATE,
    GEMINI_MODEL_JUDGE: mergedEnv.GEMINI_MODEL_JUDGE,
    GEMINI_MODEL_FAST: mergedEnv.GEMINI_MODEL_FAST,
    GEMINI_FALLBACK_MODELS: mergedEnv.GEMINI_FALLBACK_MODELS,
    GROQ_API_KEY: mergedEnv.GROQ_API_KEY,
    GROQ_BASE_URL: mergedEnv.GROQ_BASE_URL,
    GROQ_MODEL_PRIMARY: mergedEnv.GROQ_MODEL_PRIMARY,
    GROQ_MODEL_FAST: mergedEnv.GROQ_MODEL_FAST,
    GROQ_MODEL_ALT: mergedEnv.GROQ_MODEL_ALT,
    GROQ_REASONING_EFFORT: mergedEnv.GROQ_REASONING_EFFORT,
    OPENROUTER_API_KEY: mergedEnv.OPENROUTER_API_KEY,
    OPENROUTER_BASE_URL: mergedEnv.OPENROUTER_BASE_URL,
    OPENROUTER_MODEL_PRIMARY: mergedEnv.OPENROUTER_MODEL_PRIMARY,
    OPENROUTER_MODEL_FALLBACK: mergedEnv.OPENROUTER_MODEL_FALLBACK,
    OPENROUTER_SITE_URL: mergedEnv.OPENROUTER_SITE_URL,
    OPENROUTER_APP_TITLE: mergedEnv.OPENROUTER_APP_TITLE,
    OLLAMA_BASE_URL: mergedEnv.OLLAMA_BASE_URL,
    OLLAMA_MODEL: mergedEnv.OLLAMA_MODEL,
    AI_PROVIDER_ORDER: mergedEnv.AI_PROVIDER_ORDER,
    EVAL_PIPELINE_MODE: mergedEnv.EVAL_PIPELINE_MODE,
    AI_REQUEST_TIMEOUT_MS: mergedEnv.AI_REQUEST_TIMEOUT_MS,
    ALLOWED_ORIGIN: mergedEnv.ALLOWED_ORIGIN ?? 'http://localhost:5173',
  };

  const callApi = (
    path: string,
    init?: RequestInit,
    envOverride?: Partial<WorkerBindings>,
  ) =>
    app.fetch(
      new Request(`${BASE_URL}${path}`, init),
      { ...workerEnv, ...envOverride },
      execCtx,
    );

  const checks: CheckResult[] = [];

  // 0. Dev status
  const devStatusRes = await callApi('/api/dev/status');
  const devStatus = (await devStatusRes.json()) as {
    mode: string;
    providersConfigured: string[];
    cachedEvaluationsCount: number;
  };

  // 1. Daily topic
  const dailyRes = await callApi('/api/topics/daily');
  const dailyJson = (await dailyRes.json()) as {
    topic: {
      id: string;
      slug: string;
      question: string;
      position_a_label: string;
      position_b_label: string;
    };
  };
  const topic = dailyJson.topic;

  // 2. Create debate (INTRO)
  const createRes = await callApi('/api/debates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic_id: topic.id }),
  });
  const createJson = (await createRes.json()) as {
    debate: {
      id: string;
      status: string;
      assigned_round1_position: DebatePosition;
      topic: {
        position_a_label: string | null;
        position_b_label: string | null;
      };
    };
  };
  const debateId = createJson.debate.id;
  const r1Pos = createJson.debate.assigned_round1_position;
  const r2Pos: DebatePosition =
    r1Pos === 'POSITION_A' ? 'POSITION_B' : 'POSITION_A';

  const introHidesOpposing =
    r1Pos === 'POSITION_A'
      ? createJson.debate.topic.position_a_label !== null &&
        createJson.debate.topic.position_b_label === null
      : createJson.debate.topic.position_b_label !== null &&
        createJson.debate.topic.position_a_label === null;

  // Start -> ROUND_1
  await callApi(`/api/debates/${debateId}/start`, { method: 'POST' });
  const r1View = (await (await callApi(`/api/debates/${debateId}`)).json()) as {
    debate: {
      topic: {
        position_a_label: string | null;
        position_b_label: string | null;
      };
    };
  };
  const r1HidesOpposing =
    r1Pos === 'POSITION_A'
      ? r1View.debate.topic.position_a_label !== null &&
        r1View.debate.topic.position_b_label === null
      : r1View.debate.topic.position_b_label !== null &&
        r1View.debate.topic.position_a_label === null;

  const args = buildTopicArguments(topic.slug, r1Pos);
  const turnCaptures: TurnCapture[] = [];

  const submitLiveTurn = async (label: string, round: string, content: string) => {
    const devLogStartIdx = capturedDevTurnLogs.length;
    const res = await callApi(`/api/debates/${debateId}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    const body = (await res.json()) as {
      userTurn?: TurnCapture['userTurn'];
      aiTurn?: TurnCapture['aiTurn'];
      readiness_flag?: string | null;
      error?: { code: string; message: string };
    };

    const devTurnLog = capturedDevTurnLogs[devLogStartIdx] ?? null;
    if (!res.ok || !body.userTurn || !body.aiTurn) {
      throw new Error(
        `Turn ${label} failed with HTTP ${res.status}: ${JSON.stringify(body)}`,
      );
    }

    // Read persisted AI turn from inMemoryRepo to inspect challenge_type & missed_point
    const storedTurns = await repo.listTurnsForDebate(
      debateId,
      '00000000-0000-4000-8000-000000000001',
    );
    const storedAi = storedTurns.find((t) => t.id === body.aiTurn!.id);
    const reply = body.aiTurn.content;
    const questionCount = (reply.match(/\?/g) ?? []).length;
    const preSwitchSpoiler =
      round === 'ROUND_1' &&
      /\b(switch sides|next round you will argue|when you switch|round 2)\b/i.test(
        reply,
      );

    turnCaptures.push({
      label,
      round,
      httpStatus: res.status,
      userTurn: body.userTurn,
      aiTurn: body.aiTurn,
      readiness_flag: body.readiness_flag ?? storedAi?.readiness_flag ?? null,
      challenge_type: storedAi?.challenge_type ?? null,
      probe_focus: storedAi?.challenge_type ?? null,
      missed_point: storedAi?.missed_point ?? null,
      devTurnLog,
      isEcho: isEchoOfUserTurn(reply, body.userTurn.content),
      endsWithQuestion: reply.trim().endsWith('?'),
      questionCount,
      wordCount: reply.trim().split(/\s+/).filter(Boolean).length,
      preSwitchSpoiler,
    });
  };

  // --- R1T1 (thin) ---
  await submitLiveTurn('R1T1', 'ROUND_1', args.r1t1);

  // Soft warning check (without forceEarly)
  const usageCountBeforeWarn = repo.getUsageLogsSnapshot().length;
  const softWarnRes = await callApi(`/api/debates/${debateId}/finish-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const softWarnJson = (await softWarnRes.json()) as {
    transitioned: boolean;
    requiresConfirmation?: boolean;
    warning?: { message: string };
  };
  const usageCountAfterWarn = repo.getUsageLogsSnapshot().length;
  const softWarningPassed =
    softWarnRes.status === 200 &&
    softWarnJson.transitioned === false &&
    softWarnJson.requiresConfirmation === true &&
    usageCountAfterWarn === usageCountBeforeWarn;

  await sleep(TURN_PACE_MS);

  // --- R1T2 (developed, subtle gap) ---
  await submitLiveTurn('R1T2', 'ROUND_1', args.r1t2);

  // Finish ROUND_1 -> SWITCH
  let r1FinishRes = await callApi(`/api/debates/${debateId}/finish-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  let r1FinishJson = (await r1FinishRes.json()) as {
    transitioned: boolean;
    status: string;
  };
  if (!r1FinishJson.transitioned) {
    r1FinishRes = await callApi(`/api/debates/${debateId}/finish-round`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceEarly: true }),
    });
    r1FinishJson = (await r1FinishRes.json()) as {
      transitioned: boolean;
      status: string;
    };
  }

  // Verify SWITCH reveals opposing label
  const switchView = (await (
    await callApi(`/api/debates/${debateId}`)
  ).json()) as {
    debate: {
      status: string;
      topic: {
        position_a_label: string | null;
        position_b_label: string | null;
      };
    };
  };
  const switchRevealsOpposing =
    switchView.debate.status === 'SWITCH' &&
    switchView.debate.topic.position_a_label !== null &&
    switchView.debate.topic.position_b_label !== null;

  // Advance SWITCH -> ROUND_2
  await callApi(`/api/debates/${debateId}/finish-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });

  await sleep(TURN_PACE_MS);

  // --- R2T1 ---
  await submitLiveTurn('R2T1', 'ROUND_2', args.r2t1);
  await sleep(TURN_PACE_MS);

  // --- R2T2 ---
  await submitLiveTurn('R2T2', 'ROUND_2', args.r2t2);

  // Finish ROUND_2 -> STEELMAN
  let r2FinishRes = await callApi(`/api/debates/${debateId}/finish-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  let r2FinishJson = (await r2FinishRes.json()) as { transitioned: boolean };
  if (!r2FinishJson.transitioned) {
    await callApi(`/api/debates/${debateId}/finish-round`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceEarly: true }),
    });
  }

  await sleep(TURN_PACE_MS);

  // --- STEELMAN T1 ---
  await submitLiveTurn('STEELMAN_T1', 'STEELMAN', args.steelman);

  // Finish STEELMAN -> EVALUATING
  let smFinishRes = await callApi(`/api/debates/${debateId}/finish-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  let smFinishJson = (await smFinishRes.json()) as { transitioned: boolean };
  if (!smFinishJson.transitioned) {
    await callApi(`/api/debates/${debateId}/finish-round`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceEarly: true }),
    });
  }

  // --- /evaluate Attempt 1 (default .dev.vars config) ---
  await sleep(TURN_PACE_MS);
  const evalUsageStartIdx = repo.getUsageLogsSnapshot().length;
  const eval1Start = Date.now();
  let evalRes = await callApi(`/api/debates/${debateId}/evaluate`, {
    method: 'POST',
  });
  const eval1LatencyMs = Date.now() - eval1Start;
  let evalBody = (await evalRes.json()) as {
    report?: ThinkingReportDTO;
    idempotentHit?: boolean;
    error?: { code: string; message: string };
  };
  await Promise.allSettled(waitUntilPromises.splice(0));

  const attempt1Summary = {
    mode: workerEnv.EVAL_PIPELINE_MODE ?? 'parallel',
    httpStatus: evalRes.status,
    latencyMs: eval1LatencyMs,
    error: evalBody.error ?? null,
    usageSlice: repo.getUsageLogsSnapshot().slice(evalUsageStartIdx),
  };

  let attempt2Summary: {
    mode: string;
    httpStatus: number;
    latencyMs: number;
    error: { code: string; message: string } | null;
    usageSlice: ReturnType<typeof repo.getUsageLogsSnapshot>;
  } | null = null;

  if (!evalRes.ok) {
    await sleep(5000);
    const eval2UsageStartIdx = repo.getUsageLogsSnapshot().length;
    const eval2Start = Date.now();
    evalRes = await callApi(
      `/api/debates/${debateId}/evaluate`,
      { method: 'POST' },
      { EVAL_PIPELINE_MODE: 'sequential_throttled' },
    );
    const eval2LatencyMs = Date.now() - eval2Start;
    evalBody = (await evalRes.json()) as typeof evalBody;
    await Promise.allSettled(waitUntilPromises.splice(0));
    attempt2Summary = {
      mode: 'sequential_throttled',
      httpStatus: evalRes.status,
      latencyMs: eval2LatencyMs,
      error: evalBody.error ?? null,
      usageSlice: repo.getUsageLogsSnapshot().slice(eval2UsageStartIdx),
    };
  }

  let report: ThinkingReportDTO | null = evalBody.report ?? null;
  let idempotentPassed = false;
  let postCompleteRejected = false;
  let postCompleteStatus: number | null = null;

  if (report) {
    // Second /evaluate -> idempotency (0 extra AI calls)
    const usageBeforeIdem = repo.getUsageLogsSnapshot().length;
    const idemRes = await callApi(`/api/debates/${debateId}/evaluate`, {
      method: 'POST',
    });
    const idemJson = (await idemRes.json()) as { idempotentHit?: boolean };
    await Promise.allSettled(waitUntilPromises.splice(0));
    const usageAfterIdem = repo.getUsageLogsSnapshot().length;
    idempotentPassed =
      idemRes.status === 200 &&
      idemJson.idempotentHit === true &&
      usageAfterIdem === usageBeforeIdem;

    // GET /report
    const getReportRes = await callApi(`/api/debates/${debateId}/report`);
    if (getReportRes.ok) {
      const repJson = (await getReportRes.json()) as {
        report: ThinkingReportDTO;
      };
      report = repJson.report;
    }

    // POST /complete
    await callApi(`/api/debates/${debateId}/complete`, { method: 'POST' });

    // Post-COMPLETE mutation must be rejected
    const postCompleteRes = await callApi(`/api/debates/${debateId}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Trying to mutate after COMPLETE.' }),
    });
    postCompleteStatus = postCompleteRes.status;
    postCompleteRejected = postCompleteRes.status === 409;
  }

  await Promise.allSettled(waitUntilPromises);

  // Restore console before printing final structured report
  console.info = origInfo;
  console.log = origLog;
  console.warn = origWarn;
  console.error = origError;

  // --- Assemble automated checks ---
  checks.push({
    name: '1. Pre-SWITCH opposing label hidden; SWITCH reveals it',
    pass: introHidesOpposing && r1HidesOpposing && switchRevealsOpposing,
    detail: `INTRO_hidden=${introHidesOpposing}, ROUND_1_hidden=${r1HidesOpposing}, SWITCH_revealed=${switchRevealsOpposing}`,
  });

  const allTurnsOk =
    turnCaptures.length === 5 &&
    turnCaptures.every(
      (t, i) =>
        t.httpStatus === 200 &&
        t.userTurn.id !== t.aiTurn.id &&
        t.userTurn.turn_index === i * 2 + 1 &&
        t.aiTurn.turn_index === i * 2 + 2 &&
        t.isEcho === false,
    );
  checks.push({
    name: '2. All 5 /turns HTTP 200, distinct IDs, sequential turn_index, no echo',
    pass: allTurnsOk,
    detail: `turns=${turnCaptures.length}, echoes=${turnCaptures.filter((t) => t.isEcho).length}`,
  });

  const allDevLogsOk = turnCaptures.every(
    (t) =>
      t.devTurnLog !== null &&
      t.devTurnLog.includes('round=') &&
      t.devTurnLog.includes('provider=') &&
      t.devTurnLog.includes('model=') &&
      t.devTurnLog.includes('finishReason=') &&
      t.devTurnLog.includes('echoRetried=') &&
      t.devTurnLog.includes('promptVersion='),
  );
  checks.push({
    name: '3. Every AI reply has a complete [dev_turn] log line',
    pass: allDevLogsOk,
    detail: `captured=${turnCaptures.filter((t) => t.devTurnLog).length}/5`,
  });

  const coachIssues: string[] = [];
  for (const t of turnCaptures) {
    if (!t.endsWithQuestion) coachIssues.push(`${t.label}:does_not_end_with_?`);
    if (t.questionCount !== 1)
      coachIssues.push(`${t.label}:q_count=${t.questionCount}`);
    if (!t.probe_focus) coachIssues.push(`${t.label}:probe_focus=null`);
    if (t.preSwitchSpoiler) coachIssues.push(`${t.label}:pre_switch_spoiler`);
  }
  checks.push({
    name: '4. Coach quality heuristics (ends with ?, 1 question, non-null probe_focus, no R1 spoiler)',
    pass: coachIssues.length === 0,
    detail:
      coachIssues.length === 0
        ? `All 5 turns clean (word counts: ${turnCaptures.map((t) => `${t.label}=${t.wordCount}w`).join(', ')})`
        : coachIssues.join('; '),
  });

  checks.push({
    name: '5. Soft warning on thin R1T1 (requiresConfirmation=true, 0 extra AI calls)',
    pass: softWarningPassed,
    detail: `status=${softWarnRes.status}, transitioned=${String(softWarnJson.transitioned)}, requiresConfirmation=${String(softWarnJson.requiresConfirmation)}, extraAICalls=${usageCountAfterWarn - usageCountBeforeWarn}`,
  });

  if (report) {
    const userCodes = new Set(turnCaptures.map((t) => t.userTurn.turn_code));
    const aiCodes = new Set(turnCaptures.map((t) => t.aiTurn.turn_code));
    const validCodes = new Set([...userCodes, ...aiCodes]);
    const badCitations = report.annotations
      .map((a) => a.turn_code)
      .filter((code): code is string => code !== null && !validCodes.has(code));
    const aiTurnAnnotations = report.annotations
      .map((a) => a.turn_code)
      .filter((code): code is string => code !== null && aiCodes.has(code));
    const falseSwitchBlunders = report.annotations.filter(
      (a) =>
        a.qualification === 'blunder' &&
        (a.round === 'ROUND_2' || a.round === 'STEELMAN') &&
        /(breaking assigned stance|wrong side|adopts position|maintaining position)/i.test(
          a.explanation,
        ),
    );
    const dimEntries = Object.values(report.dimensions);
    const all6Bands =
      dimEntries.length === 6 &&
      dimEntries.every((d) => d.band >= 0 && d.band <= 4);
    const reportJsonStr = JSON.stringify(report);
    const hasYouWon = /\bYOU WON\b/i.test(reportJsonStr);
    const leakedKeys = findForbiddenKeys(report);
    const reflectionPopulated = Boolean(
      report.cross_side_summary.headline &&
        report.cross_side_summary.strongest_round1_point &&
        report.cross_side_summary.strongest_round2_point &&
        report.cross_side_summary.steelman_takeaway &&
        report.cross_side_summary.next_practice_focus,
    );

    checks.push({
      name: '6. Thinking Report integrity (valid USER T# citations, 0 AI citations, 0 false switch blunders, 6 bands, XP, reflection, no YOU WON, no redacted fields)',
      pass:
        badCitations.length === 0 &&
        aiTurnAnnotations.length === 0 &&
        falseSwitchBlunders.length === 0 &&
        all6Bands &&
        !hasYouWon &&
        leakedKeys.length === 0 &&
        reflectionPopulated &&
        report.xp_awarded >= 0,
      detail: `badCitations=${badCitations.length}, aiTurnAnnotations=${aiTurnAnnotations.length}, falseSwitchBlunders=${falseSwitchBlunders.length}, bands=${dimEntries.length}, annotations=${report.annotations.length}, xp=${report.xp_awarded}, hasYouWon=${hasYouWon}, leakedKeys=${leakedKeys.length}`,
    });
  } else {
    checks.push({
      name: '6. Thinking Report integrity',
      pass: false,
      detail: `Evaluation failed (Attempt 1 HTTP ${attempt1Summary.httpStatus}${attempt2Summary ? `, Attempt 2 HTTP ${attempt2Summary.httpStatus}` : ''})`,
    });
  }

  checks.push({
    name: '7. Second /evaluate idempotent (0 extra AI calls) + post-COMPLETE mutation rejected',
    pass: idempotentPassed && postCompleteRejected,
    detail: `idempotent=${idempotentPassed}, postCompleteStatus=${String(postCompleteStatus)}`,
  });

  const allUsageStr = JSON.stringify(repo.getUsageLogsSnapshot());
  const allLogsStr = allCapturedLogs.join('\n');
  const secretLeak = secrets.some(
    (s) => allUsageStr.includes(s) || allLogsStr.includes(s),
  );
  checks.push({
    name: '8. Zero secret values leaked in stdout or ai_usage_logs',
    pass: !secretLeak,
    detail: `checked ${secrets.length} configured secret(s) against ${repo.getUsageLogsSnapshot().length} usage records`,
  });

  // --- Print Full Unabridged Report ---
  origLog('=== LIVE E2E DEBATE VERIFICATION REPORT ===');
  origLog(`Live dev server probe: ${liveServerStatus}`);
  origLog(`Local Dev Status: ${JSON.stringify(devStatus)}`);
  origLog(`AI_PROVIDER_ORDER: ${workerEnv.AI_PROVIDER_ORDER ?? '(default)'}`);
  origLog(`EVAL_PIPELINE_MODE: ${workerEnv.EVAL_PIPELINE_MODE ?? 'parallel'}`);
  origLog('');
  origLog('--- TOPIC & ASSIGNED SIDES ---');
  origLog(`Topic (${topic.slug}): ${topic.question}`);
  origLog(`POSITION_A (FOR):     ${topic.position_a_label}`);
  origLog(`POSITION_B (AGAINST): ${topic.position_b_label}`);
  origLog(`Assigned Round 1:     ${r1Pos}`);
  origLog(`Switched Round 2:     ${r2Pos}`);
  origLog('');
  origLog('--- CHECKLIST ---');
  for (const c of checks) {
    origLog(`[${c.pass ? 'PASS' : 'FAIL'}] ${c.name} :: ${c.detail}`);
  }
  origLog('');
  origLog('--- FULL LIVE TRANSCRIPT (5 TURNS) ---');
  for (const t of turnCaptures) {
    origLog(`\n[${t.label} | ${t.round}]`);
    origLog(
      `USER (${t.userTurn.turn_code}, idx=${t.userTurn.turn_index}, ${t.userTurn.position}): ${t.userTurn.content}`,
    );
    origLog(
      `AI   (${t.aiTurn.turn_code}, idx=${t.aiTurn.turn_index}, ${t.aiTurn.position}): ${t.aiTurn.content}`,
    );
    origLog(
      `META: readiness_flag=${String(t.readiness_flag)} | challenge_type=${String(t.challenge_type)} | probe_focus=${String(t.probe_focus)} | missed_point=${String(t.missed_point)} | words=${t.wordCount} | qCount=${t.questionCount} | endsWithQ=${t.endsWithQuestion} | isEcho=${t.isEcho}`,
    );
    origLog(`LOG:  ${t.devTurnLog ?? '(missing)'}`);
  }
  origLog('');
  origLog('--- /EVALUATE TELEMETRY ---');
  const evalTokensWithVal = attempt1Summary.usageSlice
    .map((u) => u.input_tokens)
    .filter((v): v is number => typeof v === 'number');
  const avgEvalInputTokens =
    evalTokensWithVal.length > 0
      ? Math.round(
          evalTokensWithVal.reduce((a, b) => a + b, 0) /
            evalTokensWithVal.length,
        )
      : 0;
  const avgAiWords =
    turnCaptures.length > 0
      ? Math.round(
          turnCaptures.reduce((a, t) => a + t.wordCount, 0) /
            turnCaptures.length,
        )
      : 0;
  origLog(
    `Avg AI Reply Words: ${avgAiWords}w | Attempt 1 Avg Input Tokens/Stage: ${avgEvalInputTokens}`,
  );
  origLog(
    `Attempt 1 (mode=${attempt1Summary.mode}): HTTP ${attempt1Summary.httpStatus}, latency=${attempt1Summary.latencyMs}ms, error=${JSON.stringify(attempt1Summary.error)}`,
  );
  for (const u of attempt1Summary.usageSlice) {
    origLog(
      `  [usage] stage=${u.stage} provider=${u.provider} model=${u.model} status=${u.status} cache_hit=${u.cache_hit} tokens=${String(u.input_tokens ?? '-')}/${String(u.output_tokens ?? '-')} latency=${u.latency_ms}ms err=${String(u.error_code ?? 'none')}`,
    );
  }
  if (attempt2Summary) {
    origLog(
      `Attempt 2 (mode=${attempt2Summary.mode}): HTTP ${attempt2Summary.httpStatus}, latency=${attempt2Summary.latencyMs}ms, error=${JSON.stringify(attempt2Summary.error)}`,
    );
    for (const u of attempt2Summary.usageSlice) {
      origLog(
        `  [usage] stage=${u.stage} provider=${u.provider} model=${u.model} status=${u.status} cache_hit=${u.cache_hit} tokens=${String(u.input_tokens ?? '-')}/${String(u.output_tokens ?? '-')} latency=${u.latency_ms}ms err=${String(u.error_code ?? 'none')}`,
      );
    }
  }

  if (report) {
    origLog('');
    origLog('--- THINKING REPORT SUMMARY ---');
    origLog(`XP Awarded: ${report.xp_awarded}`);
    origLog(
      `Achievements Unlocked: ${report.newly_unlocked_achievements.map((a) => `${a.code} (${a.rarity})`).join(', ') || '(none)'}`,
    );
    origLog('6 Skill Bands:');
    for (const d of Object.values(report.dimensions)) {
      origLog(
        `  - ${d.dimension}: ${d.band}/4 (${d.label}) — ${d.summary}`,
      );
    }
    origLog('Qualification Annotations:');
    for (const a of report.annotations) {
      origLog(
        `  - [${a.symbol} ${a.qualification}] ${a.round} ${a.turn_code ?? '(omission)'} (dims=${a.dimension_tags.join(',')}): quote=${JSON.stringify(a.quote_excerpt)} | note=${a.explanation}`,
      );
    }
    origLog('Reflection Card:');
    origLog(`  Headline:               ${report.cross_side_summary.headline}`);
    origLog(
      `  Strongest Round 1:      ${report.cross_side_summary.strongest_round1_point}`,
    );
    origLog(
      `  Strongest Round 2:      ${report.cross_side_summary.strongest_round2_point}`,
    );
    origLog(
      `  Steelman Takeaway:      ${report.cross_side_summary.steelman_takeaway}`,
    );
    origLog(
      `  Next Practice Focus:    ${report.cross_side_summary.next_practice_focus}`,
    );
  }

  origLog('');
  origLog('--- RAW [ai_usage] SUMMARY ---');
  origLog(`Total ai_usage_logs recorded: ${repo.getUsageLogsSnapshot().length}`);
}

main().catch((err) => {
  console.error('E2E live debate script crashed:', err);
  process.exit(1);
});
