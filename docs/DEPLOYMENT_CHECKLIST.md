# Tafakkur Backend Go-Live Checklist (`backend-v1.4`)

1. **Apply pending SQL migrations in Supabase SQL Editor:** Verify `001`–`006` are active and run `supabase/migrations/007_expand_topics.sql` (idempotent; expands catalog from 15 to 45 active topics).
2. **Configure production CORS origin:** Update `ALLOWED_ORIGINS` (comma-separated, no `*`, e.g., `https://tafakkur.pages.dev,https://tafakkur.app`) in `wrangler.toml` / Worker vars and redeploy (`npx wrangler deploy`).
3. **Verify Worker secrets & non-dev bindings:** Confirm `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` are set as Wrangler secrets, `ENVIRONMENT = "production"`, and zero `DEV_NO_DB` binding exists.
4. **Update Supabase Auth redirect URLs:** Add your production frontend origin (`https://<your-pages-domain>`) to Supabase Auth **Site URL** and **Additional Redirect URLs**.
5. **Confirm daily cron & observability:** Verify the `0 3 * * *` Cloudflare Cron Trigger is attached and check `X-Request-Id` correlation headers on `/api/health` and Worker logs.
6. **Configure Cloudflare Pages build & env:** Set Build command `npm run build`, Build output directory `dist` (includes `public/_redirects` for SPA deep-link fallback on `/journal`, `/profile`, `/settings`, `/debates/*`), and set environment variables `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` (or `VITE_SUPABASE_PUBLISHABLE_KEY`), with `VITE_USE_MOCK_API=false` and `VITE_DEV_NO_DB=false`.
