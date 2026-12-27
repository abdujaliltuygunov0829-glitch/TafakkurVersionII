---
trigger: always_on
description: Enforce Project TAFAKKUR architectural, database, AI, privacy, and workflow rules.
---

# Project TAFAKKUR Persistent Rules

Always adhere to `PROJECT_RULES.md` at the repository root before proposing or making changes:
- Separate Deterministic RULES, Probabilistic AI, and Long-Term PROFILE.
- Keep domain types/schemas/configs (`shared/`) isolated from UI/visual layers (`src/visuals/`, `src/components/`).
- Backend (`worker/` + `supabase/`) owns the debate state machine, caching, rate limits, and all LLM calls behind `AIProvider`.
- Raw `turns` are immutable; all evaluations persist full version provenance and enforce the high-confidence gate.
- `ai_usage_logs` never stores raw transcript text; `thinking_profiles` tracks observed reasoning behavior only.
- Use numbered SQL migrations, minimal dependencies, tight task scope, and always report a final change summary (files, schema, dependencies, tests).
- Respect the V1 out-of-scope list in `PROJECT_RULES.md`.
