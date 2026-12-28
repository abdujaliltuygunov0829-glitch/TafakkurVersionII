-- =============================================================================
-- Project TAFAKKUR — Migration 006: Additive TTL Pruning for Telemetry & Cache
-- Extends `public.cleanup_expired_data(p_abandoned_days integer default 30)`
-- while preserving its exact signature, SECURITY DEFINER, search_path = '',
-- return JSON keys, and service_role-only EXECUTE grant.
--
-- Adds:
--   1. Indexes on `evaluation_cache` timestamps for low-cost cron deletes.
--   2. Pruning of `ai_usage_logs` older than GREATEST(retention_days, 30) days.
--   3. Pruning of `evaluation_cache` older than GREATEST(retention_days * 3, 90)
--      days (evaluations.input_hash FK uses ON DELETE SET NULL safely).
-- =============================================================================

begin;

-- 1. Timestamp indexes for low-cost TTL pruning on evaluation_cache
-- (`ai_usage_logs_created_at_idx` already exists from 001_init.sql)
create index if not exists evaluation_cache_last_accessed_at_idx
  on public.evaluation_cache (last_accessed_at);

create index if not exists evaluation_cache_created_at_idx
  on public.evaluation_cache (created_at);

-- 2. Extend cleanup_expired_data (preserving exact 003/005 signature & keys)
create or replace function public.cleanup_expired_data(
  p_abandoned_days integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(coalesce(p_abandoned_days, 30), 1);
  v_cutoff timestamptz := now() - make_interval(days => v_days);
  v_usage_cutoff timestamptz := now() - make_interval(days => greatest(v_days, 30));
  v_cache_cutoff timestamptz := now() - make_interval(days => greatest(v_days * 3, 90));
  v_deleted_rate_limits integer := 0;
  v_deleted_debates integer := 0;
  v_deleted_jobs integer := 0;
  v_deleted_usage_logs integer := 0;
  v_deleted_eval_cache integer := 0;
begin
  delete from public.rate_limits
  where expires_at < now();
  get diagnostics v_deleted_rate_limits = row_count;

  delete from public.debates
  where status = 'ABANDONED'
    and last_activity_at < v_cutoff;
  get diagnostics v_deleted_debates = row_count;

  delete from public.evaluation_jobs
  where status in ('completed', 'failed')
    and updated_at < v_cutoff;
  get diagnostics v_deleted_jobs = row_count;

  delete from public.ai_usage_logs
  where created_at < v_usage_cutoff;
  get diagnostics v_deleted_usage_logs = row_count;

  delete from public.evaluation_cache
  where last_accessed_at < v_cache_cutoff
    and created_at < v_cache_cutoff;
  get diagnostics v_deleted_eval_cache = row_count;

  return jsonb_build_object(
    'deleted_rate_limits', v_deleted_rate_limits,
    'deleted_abandoned_debates', v_deleted_debates,
    'deleted_evaluation_jobs', v_deleted_jobs,
    'deleted_ai_usage_logs', v_deleted_usage_logs,
    'deleted_evaluation_cache', v_deleted_eval_cache,
    'cutoff', v_cutoff
  );
end;
$$;

revoke all on function public.cleanup_expired_data(integer)
  from public, anon, authenticated;
grant execute on function public.cleanup_expired_data(integer)
  to service_role;

commit;
