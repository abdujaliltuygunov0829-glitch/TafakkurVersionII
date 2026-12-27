# Project TAFAKKUR — Engineering & Product Rules (v2.0)

> **"Argue. Switch. Understand. Improve."**
> Intellectual integrity over engagement. No "YOU WON" framing.

---

## 1. Core Architectural Separation

Every feature and module must respect the strict three-layer boundary:

1. **Deterministic RULES (`worker/src/engine/`, `shared/config/`, Postgres constraints & triggers)**
   - Owns the debate state machine, round transitions, minimum-turn gates, exit reasons, scoring band mapping, qualification rules, confidence gates, achievement criteria, and rate limits.
   - Never delegates state transitions, scoring math, or authorization to an LLM or the frontend.
2. **Probabilistic AI (`worker/src/ai/`)**
   - Strictly isolated behind the `AIProvider` interface (Gemini API free tier primary, Groq free tier fast fallback, OpenRouter `:free` backup/cross-testing, Ollama local dev).
   - Performs narrow, single-purpose tasks via separate focused prompts per pipeline stage (`debate_turn`, `claim_extraction`, `eval_logic`, `eval_evidence`, `eval_pushback`, `eval_perspective`, `cross_side`, `reflection_writer`). **Never** use a single giant prompt for multiple stages.
   - Outputs structured JSON validated against strict schemas (`shared/schemas/`), emitting narrow checklist flags and evidence-linked observations rather than fragile 0–100 LLM vibes.
3. **Long-Term PROFILE (`thinking_profiles`, `user_achievements`)**
   - Tracks **observed reasoning behavior only** (clarity, evidence, logic, pushback, steelman, consistency, and Training Rhythm).
   - **Never** infers, stores, or profiles personality types or sensitive personal traits (ideology, political affiliation, religion, sexuality, mental health, or medical/demographic attributes).

---

## 2. Layer Isolation & Frontend/Backend Boundaries

- **Domain vs. Visual Separation:** Domain models, enums, Zod/JSON schemas, and versioned configs live in `shared/` and must never import from `src/visuals/` or `src/components/`. Visual design, shaders, animations, and component styling can be overhauled freely without touching domain contracts or backend logic.
- **Backend Owns State:** Cloudflare Workers + Hono (`worker/`) and PostgreSQL (`supabase/`) are the sole authorities for debate state transitions, caching, rate limits, evaluation persistence, and LLM credentials.
- **No Direct Frontend → LLM Calls:** The React client (`src/`) must never hold LLM API keys or call AI providers directly. All AI traffic flows through `worker/src/routes/` -> `worker/src/ai/`.
- **Least-Privilege Database Access:** Clients (`authenticated`) have read-only (`SELECT`) access only to their own rows in `user_profiles`, `debates`, `turns`, `thinking_profiles`, and `user_achievements`. All writes and all access to `topics`, `achievements`, `evaluations`, `argument_annotations`, `evaluation_cache`, `ai_usage_logs`, `rate_limits`, and `golden_benchmark_cases` go through the Worker using `service_role`.

---

## 3. Reproducibility, Versioning & Immutability

- **Immutable Transcripts:** `turns` is append-only. Raw user and AI turns must never be mutated (`UPDATE` is blocked at the database level) so historical debates can always be re-evaluated under newer rubrics or models.
- **Mandatory Evaluation Provenance:** Every stored evaluation record must persist:
  - `provider`
  - `model`
  - `prompt_version`
  - `rubric_version`
  - `pipeline_version`
  - `qualification_rules_version`
  - `scoring_config_version`
- **SHA-256 Exact-Match Input Caching:** Evaluation pipeline stages cache deterministic input hashes (`evaluation_cache`) using SHA-256 over canonicalized inputs + versions to prevent redundant LLM calls and ensure reproducible outputs.
- **Deterministic Scoring & Qualification Conversion:** LLMs emit narrow checklist flags and structured annotations; backend code deterministically maps those flags into the 6 discrete skill bands (`0–4`: Unaddressed, Emerging, Solid, Sharp, Exemplary) and the 9 chess-inspired argument qualifications (`textbook`, `good`, `best`, `brilliant`, `tricky`, `inaccuracy`, `mistake`, `miss`, `blunder`).
- **High-Confidence Gate:** `brilliant` (`!!`) and `tricky` (`!*`) are strictly forbidden unless `confidence = 'high'` (enforced in both backend logic and DB constraints). `tricky` may outrank `brilliant` only when verified with zero fallacies, high confidence, and good faith. `miss` (`MS`) applies only to omissions (`is_omission = true`).

---

## 4. Security, Privacy & Cost Guardrails

- **Untrusted User Input:** Treat all user-authored debate text as untrusted data. Never interpolate raw user text into system instructions without explicit delimiter isolation, and validate all AI JSON responses against strict schemas before persistence or display.
- **Zero Transcript Logging in Usage Telemetry:** `ai_usage_logs` must **never** store raw transcript text, prompts, or user arguments—only metadata (ids, stage, provider, model, token counts, latency, status, error code).
- **No Sensitive Profiling:** `thinking_profiles` stores only observed reasoning metrics and Training Rhythm (default 3 sessions/week).
- **PostgreSQL 17 Conventions:** Use core `gen_random_uuid()` (never `uuidv7()`). All trigger functions must set `search_path = ''` and revoke execution from `public`, `anon`, and `authenticated`. RLS policies must wrap `auth.uid()` in `(select auth.uid())`.

---

## 5. Development Workflow & Change Discipline

- **Strict Numbered SQL Migrations:** Every schema or seed change goes into a sequential migration file (`supabase/migrations/001_init.sql`, `002_seed.sql`, `003_...`). Never edit applied production migrations silently.
- **Minimal Dependencies:** Avoid adding libraries unless clearly justified. Stay within the locked $0-to-start stack (React + Vite + TypeScript + Tailwind CSS v4 + shadcn/ui, Cloudflare Workers + Hono, Supabase PostgreSQL 17 + Auth).
- **Small Task Scoping:** Keep every task tightly bounded ("Change X. Do not modify Y."). Never silently alter unrelated files.
- **Mandatory End-of-Task Change Summary:** Every completed task must conclude with a concise summary listing:
  1. Files created or modified
  2. Schema or contract changes
  3. Dependencies added or removed
  4. Verification and test results (passed, failed, or skipped + why)

---

## 6. Explicit V1 Out-of-Scope List

Do **not** design, scaffold, or build any of the following in V1:
- Social feeds, comments, or follower graphs
- Multiplayer or live user-vs-user debates
- Leaderboards, rankings, or tournaments
- User avatars or cosmetic marketplaces
- AI personas / character roleplay
- Custom LLM training or fine-tuning
- RAG pipelines or vector databases
- Autonomous multi-agent swarms
