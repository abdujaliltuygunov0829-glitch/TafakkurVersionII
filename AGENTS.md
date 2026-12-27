# Project TAFAKKUR — Agent Instructions

All work in this repository MUST follow [PROJECT_RULES.md](./PROJECT_RULES.md).

Key invariants to enforce on every task:
1. Keep Deterministic RULES (`worker/src/engine/`, `shared/config/`, SQL constraints/triggers), Probabilistic AI (`worker/src/ai/`), and Long-Term PROFILE (`thinking_profiles`) strictly separated.
2. Keep `shared/` domain types, schemas, and configs decoupled from `src/visuals/` and `src/components/`.
3. Backend owns the debate state machine and all LLM calls; never call LLMs directly from the frontend.
4. Preserve append-only immutability on `turns`, version provenance on `evaluations`, SHA-256 caching, and the high-confidence gate (`brilliant`/`tricky` require `confidence = 'high'`).
5. Never log raw transcript text in `ai_usage_logs` and never infer or store personality types or sensitive traits in `thinking_profiles`.
6. Use sequential SQL migrations (`supabase/migrations/001_...`, `002_...`), keep tasks tightly scoped, and end every task with a change summary (files, schema, dependencies, tests).
