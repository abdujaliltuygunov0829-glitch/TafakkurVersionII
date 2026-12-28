# Project TAFAKKUR — Backend API Contract (Framework-Agnostic)

> **Base URL (local dev):** `http://127.0.0.1:8787`  
> **Content-Type:** `application/json` (strict bounded body size: `16 KB` for preferences/transitions, `32 KB` for turns)  
> **Architecture:** Cloudflare Workers + Hono (`worker/`) + Supabase PostgreSQL 17 (`supabase/`). Clients **never** call LLMs directly or write directly to database tables.

---

## 1. Authentication & Security Model

### Standard Mode (Production / Staging / Local with Supabase)
- Every protected route requires:
  ```http
  Authorization: Bearer <supabase_access_token_jwt>
  ```
- The Worker verifies `exp`, `iss` (`${SUPABASE_URL}/auth/v1`), and `sub` (UUID) using remote JWKS cached per isolate (with optional HS256 secret fallback).
- Cross-tenant resource requests (accessing another user's debate/report) always return **`404 NOT_FOUND`** to prevent resource enumeration.

### Local Zero-DB Dev Mode (`DEV_NO_DB=true`)
- Activates **only** when **all three** hold:
  1. `DEV_NO_DB === "true"`
  2. Request URL host is strictly loopback (`localhost`, `127.0.0.1`, or `[::1]`)
  3. `SUPABASE_URL` is absent **or** `ENVIRONMENT === "local"`
- When active, requests bypass JWT verification and execute as `00000000-0000-4000-8000-000000000001` against an in-memory store pre-seeded with the 15 starter topics and 9 rare achievements.
- **Fail-closed guarantee:** If `DEV_NO_DB === "true"` on any non-loopback host (or with non-local `SUPABASE_URL`), every `/api/*` endpoint immediately returns **`500 MISCONFIGURED_DEV_MODE`**.

### CORS
- Strict exact-origin matching against comma-separated `ALLOWED_ORIGINS` / `ALLOWED_ORIGIN` (no wildcard `*` with credentials).
- Exposes `Retry-After` (`Access-Control-Expose-Headers: Retry-After`) and permits `Authorization, Content-Type`.

---

## 2. Standard Error Envelope & Status Codes

All non-2xx responses use:
```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable safe error message."
  }
}
```

| HTTP | Code(s) | Meaning |
|---|---|---|
| `400` | `MALFORMED_JSON`, `VALIDATION_ERROR` | Invalid JSON or Zod schema failure |
| `401` | `UNAUTHORIZED` | Missing, empty, expired, or invalid Bearer JWT |
| `404` | `NOT_FOUND`, `NO_TOPICS` | Endpoint, topic, debate, or report not found (also used for cross-tenant isolation) |
| `409` | `HANDLE_TAKEN`, `INVALID_DEBATE_STATUS`, `INVALID_TRANSITION`, `REPORT_NOT_READY` | Uniqueness conflict or illegal state-machine transition |
| `413` | `PAYLOAD_TOO_LARGE` | Request body exceeds `16 KB` / `32 KB` guard |
| `429` | `RATE_LIMITED` | Per-user sliding/fixed window limit exceeded; includes `Retry-After: <seconds>` header |
| `500` | `INTERNAL_ERROR`, `MISCONFIGURED_DEV_MODE` | Safe generic error (zero stack traces, prompts, or secrets leaked) |
| `503` | `AI_UNAVAILABLE`, `AI_INVALID_RESPONSE`, `EVALUATION_UNAVAILABLE` | Upstream AI outage or persistent invalid output; on `/turns`, includes `savedUserTurn` |

---

## 3. Redaction & Privacy Guarantees

1. **Pre-`SWITCH` Blindness:** While `debate.status` is `INTRO` or `ROUND_1` (or `ABANDONED` from those states), the opposing position label (`position_a_label` or `position_b_label`) is strictly `null` in `GET /api/debates/:id` and `POST /api/debates`. Both labels are revealed at `SWITCH` and later.
2. **Server-Only Field Stripping:** Client DTOs **never** expose:
   - `hidden_criteria_json`, `eval_guidance_json`, `common_args_json`, `counterargs_json`, `factual_claims_json`, `ethical_dimensions_json`
   - `overall_confidence`, `confidence`, `checklist_flags`, `checklist_flags_json`
3. **Zero Transcript Telemetry:** `ai_usage_logs` stores metadata only (stage, provider, model, prompt version, token counts, latency, status, error code) — never raw user transcript text or API keys.
4. **No Personality Profiling:** `thinking_profiles` tracks observed reasoning behavior only (6 skill bands, qualification counts, XP/level, weekly Training Rhythm).

---

## 4. Debate State Machine & Exit Reasons

### `DebateStatus` Transitions
```text
INTRO ──(POST /start)──> ROUND_1
ROUND_1 ──(POST /finish-round)──> SWITCH
SWITCH ──(POST /finish-round)──> ROUND_2
ROUND_2 ──(POST /finish-round)──> STEELMAN
STEELMAN ──(POST /finish-round)──> EVALUATING
EVALUATING ──(POST /evaluate)──> REFLECTION
REFLECTION ──(POST /complete)──> COMPLETE

Any active state (INTRO..STEELMAN) ──(POST /abandon)──> ABANDONED
ABANDONED ──(POST /resume)──> previous `abandoned_from_status`
```

### `ExitReason` Values
- `user_normal` — User finished round after meeting depth/turn sufficiency.
- `user_early_after_warning` — User clicked `forceEarly: true` after soft sufficiency warning.
- `safety_ceiling` — Round reached max user turns (`6` user turns per round).

---

## 5. Endpoints

### System & Dev

#### `GET /api/health` *(Public)*
- **200:**
  ```json
  {
    "status": "ok",
    "versions": {
      "pipeline_version": "v1.0.0",
      "rubric_version": "v1.0.0",
      "qualification_rules_version": "v1.0.0",
      "scoring_config_version": "v1.0.0"
    }
  }
  ```

#### `GET /api/dev/status` *(Local `DEV_NO_DB` loopback only; `404` otherwise)*
- **200:** `{ "mode": "local_no_db", "providersConfigured": ["gemini", "groq"], "cachedEvaluationsCount": 0 }`

---

### User & Profile *(Authenticated)*

#### `GET /api/me`
- **200:** `{ "profile": UserProfileView, "thinking_profile": ThinkingProfileRecord | null, "achievements": UnlockedAchievementView[] }`

#### `PATCH /api/me/preferences`
- **Request (Zod):** At least one of:
  - `handle?: string` (`3..32` chars, `/^[a-zA-Z0-9_-]+$/`)
  - `timezone?: string` (`1..64` chars)
  - `weekly_goal?: integer` (`1..7`)
- **200:** `{ "profile": UserProfileView }` | **409:** `HANDLE_TAKEN`

#### `GET /api/me/export`
- **200:** Full GDPR/privacy JSON export (`exported_at`, `profile`, `thinking_profile`, `achievements`, `debates[]` with redacted `turns` and safe `thinking_report`).

#### `DELETE /api/me`
- **200:** `{ "deleted": true }` — Cascades user profile, debates, turns, evaluations, and deletes auth user.

---

### Topics *(Authenticated)*

#### `GET /api/topics/daily`
- **200:**
  ```json
  {
    "topic": {
      "id": "uuid",
      "slug": "string",
      "question": "string",
      "neutral_context": "string",
      "category": "technology | education | ethics | work | society | philosophy",
      "difficulty": "easy | medium | hard",
      "position_a_label": "string",
      "position_b_label": "string",
      "key_concepts_json": ["string"]
    }
  }
  ```

---

### Debates & Turns *(Authenticated)*

#### `POST /api/debates`
- **Request (Zod):** `{ "topic_id": "string (min 1)" }`
- **201:** `{ "debate": PublicDebateViewDTO }` (created in `INTRO`; opposing label redacted to `null`).

#### `GET /api/debates?limit=20&offset=0`
- **200:** `{ "debates": DebateSummaryItem[] }` (newest first; `limit` clamped `1..50`; includes additive `topic_title: string | null` resolved via cached active topics with zero leaked server-only topic fields).

#### `GET /api/debates/:id`
- **200:** `{ "debate": PublicDebateViewDTO }` (includes ordered `turns[]`; opposing label redacted pre-`SWITCH`).

#### `DELETE /api/debates/:id`
- **200:** `{ "deleted": true }` | **404:** `NOT_FOUND`

#### `POST /api/debates/:id/start`
- Advances `INTRO -> ROUND_1`.
- **200:** `{ "status": "ROUND_1" }` | **409:** `INVALID_TRANSITION`

#### `POST /api/debates/:id/turns` *(Rate-limited)*
- **Request (Zod):** `{ "content": "string (trimmed, 1..3000 chars)" }`
- **Behavior:** Appends immutable `user` turn atomically **before** invoking AI. If AI fails or persistently echoes the user turn, returns `503` while preserving `savedUserTurn`.
- **200:**
  ```json
  {
    "userTurn": TurnViewDTO,
    "aiTurn": TurnViewDTO,
    "reply": "string",
    "readiness_flag": "thin | partial | developed",
    "safetyCeilingReached": false,
    "softWarningPreview": { "shouldWarn": false, "message": null }
  }
  ```
- **503:** `{ "error": { "code": "AI_UNAVAILABLE | AI_INVALID_RESPONSE", "message": "..." }, "savedUserTurn": TurnViewDTO }`

#### `POST /api/debates/:id/finish-round`
- **Request (Zod):** `{ "forceEarly"?: boolean }`
- **200 (soft warning triggered):** `{ "transitioned": false, "requiresConfirmation": true, "status": "ROUND_1", "warning": { "shouldWarn": true, "message": "..." } }`
- **200 (transitioned):** `{ "transitioned": true, "requiresConfirmation": false, "status": "SWITCH | ROUND_2 | STEELMAN | EVALUATING", "exit_reason": "user_normal | user_early_after_warning | safety_ceiling | null" }`

#### `POST /api/debates/:id/abandon` / `POST /api/debates/:id/resume`
- **200:** `{ "status": "ABANDONED" | "<resumed_status>" }`

---

### Evaluation & Thinking Report *(Authenticated, Async Checkpointed v1.1)*

Evaluation runs as a durable, single-stage checkpointed job (`public.evaluation_jobs`) so every HTTP call stays strictly within Cloudflare Workers Free subrequest and wall-clock limits.

#### `POST /api/debates/:id/evaluate` *(Rate-limited once per new/resumed job, 0 AI calls)*
- Valid only when `debate.status` is `EVALUATING`, `REFLECTION`, or `COMPLETE` (`409 INVALID_DEBATE_STATUS` otherwise).
- **200 (Idempotent Replay):** Active evaluation already exists -> heals `EVALUATING -> REFLECTION` if needed, charges **0** rate-limit quota, makes **0** AI calls:
  ```json
  {
    "status": "completed",
    "idempotent_hit": true,
    "evaluation": ThinkingReportDTO,
    "report": ThinkingReportDTO,
    "newly_unlocked_achievements": [],
    "job_id": "uuid | null"
  }
  ```
- **200 (SHA-256 Cache Hit):** `evaluation_cache` matched -> atomically finalizes via `finalize_evaluation_atomic` with **0** AI calls and returns `{ "status": "completed", "cache_hit": true, "evaluation": ThinkingReportDTO, ... }`.
- **202 (Job Enqueued or Already In-Progress):** If an unfinished (`queued`/`running`) job already exists, returns its current snapshot without double-charging rate limit. Otherwise charges `debate_evaluate` rate limit **once**, creates (or resets a `failed` job preserving `completed_stages` & `stage_outputs`), and returns:
  ```json
  {
    "job_id": "uuid",
    "debate_id": "uuid",
    "status": "queued | running",
    "current_stage": "claim_extraction | eval_logic | eval_evidence | eval_pushback | eval_perspective | cross_side | reflection_writer",
    "completed_stages": ["string"],
    "total_stages": 7,
    "progress_pct": 0,
    "is_leased": false,
    "poll_after_ms": 250,
    "retry_after_ms": null,
    "next_action": "advance | poll_status",
    "error": null,
    "evaluation": null
  }
  ```

#### `GET /api/debates/:id/evaluate/status` *(Pure Read-Only, 0 AI calls)*
- Returns **404 `NOT_FOUND`** if neither an `evaluation_jobs` row nor an active `evaluations` row exists.
- **200:** Returns the same job snapshot shape (`status: queued | running | completed | failed`, `is_leased`, `poll_after_ms`, `retry_after_ms`, `next_action: advance | poll_status | retry | done`, `error`, and `evaluation: ThinkingReportDTO | null` when `status === "completed"`).

#### `POST /api/debates/:id/evaluate/advance` *(Single-Stage Execution, Atomic Lease)*
- Does **not** charge rate limit again. Acquires a 45-second atomic lease (`claim_evaluation_job_step`) so concurrent tabs/polls never double-run a stage.
- **202 (Active Lease Held):** Another request is currently running the stage -> returns `{ "status": "running", "is_leased": true, "poll_after_ms": 1500, "next_action": "poll_status", ... }` with **0 AI calls**.
- **202 (Stage Checkpointed, More Remain):** Executes **1** stage (capped at `<= 12` AI subrequests), persists output via `save_evaluation_job_stage`, flushes batched `ai_usage_logs` via `ctx.waitUntil()`, and returns updated `progress_pct`, `completed_stages`, `next_action: "advance"`, `poll_after_ms: 250`.
- **202 (Retryable Stage Error, Below Attempt Cap `3`):** Persists incremented `stage_attempts[stage]` via `fail_evaluation_job_stage(..., permanent=false)` while preserving all earlier `completed_stages` & `stage_outputs`. Sets `Retry-After` header and returns `next_action: "advance"`, `retry_after_ms`.
- **200 (Final Stage Completed or Idempotent Hit):** On `reflection_writer` completion, writes `evaluation_cache`, calls `finalize_evaluation_atomic` + `complete_evaluation_job`, and returns `{ "status": "completed", "idempotent_hit": false, "evaluation": ThinkingReportDTO, "report": ThinkingReportDTO, "newly_unlocked_achievements": [...], "job_id": "uuid" }`.
- **503 `EVALUATION_UNAVAILABLE`:** Permanent stage error or attempt cap (`3`) reached -> job marked `failed`. Client can resume from the failed stage (preserving earlier stages) by calling `POST /api/debates/:id/evaluate`.
- **409 `EVALUATION_JOB_FAILED`:** Calling `/advance` on an already `failed` job without resuming via `POST /evaluate` first.

##### Client Polling Loop Pseudocode
```ts
let res = await post(`/api/debates/${debateId}/evaluate`);
while (res.status === 202) {
  const body = await res.json();
  await sleep(body.retry_after_ms ?? body.poll_after_ms ?? 250);
  res =
    body.next_action === 'poll_status'
      ? await get(`/api/debates/${debateId}/evaluate/status`)
      : await post(`/api/debates/${debateId}/evaluate/advance`);
}
// HTTP 200 -> body.evaluation contains the final ThinkingReportDTO
```

#### `GET /api/debates/:id/report`
- Valid only when `debate.status` is `REFLECTION` or `COMPLETE` (`409 REPORT_NOT_READY` otherwise).
- **200:** `{ "report": ThinkingReportDTO }`

#### `POST /api/debates/:id/complete`
- Advances `REFLECTION -> COMPLETE` (terminal; subsequent `/turns` mutations return `409 INVALID_DEBATE_STATUS`). Strictly idempotent when called again on an already-`COMPLETE` debate.
- **200:** `{ "status": "COMPLETE", "completed_at": "ISO-8601", "idempotent_hit"?: true }`

---

## 6. Operational Notes (Latency, Calibration & Free-Tier Cloudflare Workers)

- **Typical `/evaluate` latency:** `~11–35s` depending on upstream free-tier provider load and failover:
  - Hedged `AI_ATTEMPT_TIMEOUT_MS=12000` ms when another fallback model/provider is queued; `AI_REQUEST_TIMEOUT_MS=25000` ms on the final attempt.
  - Intra-provider model fallback on `HTTP_429`, `503`, and `TIMEOUT` (e.g., `gemini-3.8-flash` → `gemini-3.5-flash-lite` → `gemini-helium`, plus optional `OPENROUTER_FALLBACK_MODELS`).
  - Immediate `0ms` failover on `HTTP_429` when another provider remains, plus 1 bounded stage-level cooldown retry (`Retry-After` capped at `10000ms`, default `6000ms`) if all providers fail purely on `HTTP_429`.
- **Cloudflare Workers Free 50-subrequest budget (v1.1 Async Checkpointed Flow):**
  - `POST /api/debates/:id/evaluate`: **0 AI subrequests** (`<= 7` Supabase REST calls on enqueue, `<= 12` on cache-hit finalization).
  - `GET /api/debates/:id/evaluate/status`: **0 AI subrequests** (`3` Supabase REST calls).
  - `POST /api/debates/:id/evaluate/advance`: `<= 12` AI subrequests per stage (`<= 18` total on intermediate stages; `<= 25` worst-case on final `reflection_writer` stage including cache write + atomic finalization + batched `ai_usage_logs` flush via `ctx.waitUntil()`), comfortably below Cloudflare's 50-subrequest ceiling.
- **Scoring & Cache Parity:**
  - `004_finalize_evaluation.sql` (`finalize_evaluation_atomic`) commits evaluation, annotations, `thinking_profiles`, `user_achievements`, and `EVALUATING -> REFLECTION` atomically under a `FOR UPDATE` debate lock.
  - `evaluation_cache` rehydrates full `EvaluationPipelineBundle` shapes and restamps per-debate IDs identically in both `SupabaseRestRepository` and `InMemoryTafakkurRepository`.
  - Thin/vacuous debates cap `consistency` (`Co4 -> 1` when `logic <= 1 && evidence <= 1` or `< 15` words/round) and scale down thin early-exit round XP (`50%` base round XP, omitting session bonus when all 3 rounds exited early with `< 20` words).
- **Daily Cleanup Cron (`scheduled()`):** Runs daily at `03:00 UTC` (`0 3 * * *`) calling `cleanup_expired_data(30)` via `service_role` RPC.
