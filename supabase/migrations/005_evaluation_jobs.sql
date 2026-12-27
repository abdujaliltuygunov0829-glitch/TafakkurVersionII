-- =============================================================================
-- Project TAFAKKUR — Checkpointed Async Evaluation Jobs & Atomic Lease RPCs
-- Migration: 005_evaluation_jobs.sql
-- Target: Supabase PostgreSQL 17
-- Note: Additive migration only. Keeps 001_init.sql through 004_finalize_evaluation.sql
--       completely untouched.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Durable Evaluation Jobs Table (1 active/completed job per debate in V1)
-- -----------------------------------------------------------------------------

create table public.evaluation_jobs (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  debate_id uuid not null unique,
  user_id uuid not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'completed', 'failed')),
  current_stage text not null default 'claim_extraction'
    check (current_stage in (
      'claim_extraction',
      'eval_logic',
      'eval_evidence',
      'eval_pushback',
      'eval_perspective',
      'cross_side',
      'reflection_writer',
      'completed'
    )),
  completed_stages jsonb not null default '[]'::jsonb
    check (jsonb_typeof(completed_stages) = 'array'),
  stage_outputs jsonb not null default '{}'::jsonb
    check (jsonb_typeof(stage_outputs) = 'object'),
  meta jsonb not null default '{}'::jsonb
    check (jsonb_typeof(meta) = 'object'),
  stage_attempts jsonb not null default '{}'::jsonb
    check (jsonb_typeof(stage_attempts) = 'object'),
  lease_token uuid,
  lease_until timestamptz,
  evaluation_id uuid references public.evaluations(id) on delete set null,
  error_code text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint evaluation_jobs_debate_user_fk foreign key (debate_id, user_id)
    references public.debates(id, user_id) on delete cascade
);

create index evaluation_jobs_user_debate_idx
  on public.evaluation_jobs (user_id, debate_id);

create index evaluation_jobs_status_updated_idx
  on public.evaluation_jobs (status, updated_at);

alter table public.evaluation_jobs enable row level security;

-- Worker-only table: RLS is intentionally deny-all for anon/authenticated.
-- Clients read job progress only through the Worker's service_role endpoints,
-- never via direct PostgREST queries (protects lease_token, stage_attempts, stage_outputs).
revoke all on table public.evaluation_jobs from public, anon, authenticated;
grant all on table public.evaluation_jobs to service_role;

-- -----------------------------------------------------------------------------
-- 2. Atomic Server-Only RPCs (SECURITY DEFINER, search_path = '', service_role)
-- -----------------------------------------------------------------------------

-- 2.1 claim_evaluation_job_step
-- Atomically verifies ownership and acquires a short lease if the job is
-- queued/running with no active lease. Prevents double-running a stage across
-- concurrent polls or tabs.
create or replace function public.claim_evaluation_job_step(
  p_debate_id uuid,
  p_user_id uuid,
  p_lease_token uuid,
  p_lease_seconds integer default 45
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.evaluation_jobs%rowtype;
  v_now timestamptz := now();
  v_lease_until timestamptz := v_now + make_interval(secs => greatest(coalesce(p_lease_seconds, 45), 5));
begin
  select *
  into v_job
  from public.evaluation_jobs j
  where j.debate_id = p_debate_id
    and j.user_id = p_user_id
  for update;

  if not found then
    return jsonb_build_object(
      'claimed', false,
      'reason', 'not_found',
      'job', null
    );
  end if;

  if v_job.status = 'completed' then
    return jsonb_build_object(
      'claimed', false,
      'reason', 'completed',
      'job', to_jsonb(v_job)
    );
  end if;

  if v_job.status = 'failed' then
    return jsonb_build_object(
      'claimed', false,
      'reason', 'failed',
      'job', to_jsonb(v_job)
    );
  end if;

  if v_job.lease_until is not null and v_job.lease_until > v_now then
    return jsonb_build_object(
      'claimed', false,
      'reason', 'leased',
      'job', to_jsonb(v_job)
    );
  end if;

  update public.evaluation_jobs
  set
    status = 'running',
    lease_token = p_lease_token,
    lease_until = v_lease_until,
    updated_at = v_now
  where id = v_job.id
  returning * into v_job;

  return jsonb_build_object(
    'claimed', true,
    'reason', 'claimed',
    'job', to_jsonb(v_job)
  );
end;
$$;

revoke all on function public.claim_evaluation_job_step(uuid, uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.claim_evaluation_job_step(uuid, uuid, uuid, integer)
  to service_role;

-- 2.2 save_evaluation_job_stage
-- Verifies active lease_token, saves validated stage output, advances
-- current_stage, clears lease, and resets transient stage errors.
create or replace function public.save_evaluation_job_stage(
  p_job_id uuid,
  p_lease_token uuid,
  p_stage text,
  p_output jsonb,
  p_next_stage text,
  p_completed_stages jsonb,
  p_meta jsonb default '{}'::jsonb
)
returns public.evaluation_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.evaluation_jobs%rowtype;
  v_now timestamptz := now();
begin
  select *
  into v_job
  from public.evaluation_jobs j
  where j.id = p_job_id
  for update;

  if not found then
    raise exception 'Evaluation job not found' using errcode = 'P0002';
  end if;

  if v_job.lease_token is distinct from p_lease_token then
    raise exception 'Invalid or expired evaluation job lease token' using errcode = 'P0001';
  end if;

  update public.evaluation_jobs
  set
    status = 'queued',
    current_stage = p_next_stage,
    completed_stages = coalesce(p_completed_stages, v_job.completed_stages),
    stage_outputs = v_job.stage_outputs || jsonb_build_object(p_stage, p_output),
    meta = v_job.meta || coalesce(p_meta, '{}'::jsonb),
    lease_token = null,
    lease_until = null,
    error_code = null,
    error_message = null,
    updated_at = v_now
  where id = p_job_id
  returning * into v_job;

  return v_job;
end;
$$;

revoke all on function public.save_evaluation_job_stage(uuid, uuid, text, jsonb, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_evaluation_job_stage(uuid, uuid, text, jsonb, text, jsonb, jsonb)
  to service_role;

-- 2.3 fail_evaluation_job_stage
-- Verifies lease_token, increments stage_attempts[p_stage], clears lease,
-- preserves all prior completed_stages & stage_outputs, and transitions to
-- 'failed' if permanent or attempt cap (default 3) is reached; otherwise
-- returns to 'queued' for single-stage retry.
create or replace function public.fail_evaluation_job_stage(
  p_job_id uuid,
  p_lease_token uuid,
  p_stage text,
  p_error_code text,
  p_error_message text,
  p_permanent boolean default false,
  p_max_attempts integer default 3
)
returns public.evaluation_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.evaluation_jobs%rowtype;
  v_attempts integer;
  v_cap integer := greatest(coalesce(p_max_attempts, 3), 1);
  v_is_failed boolean;
  v_now timestamptz := now();
begin
  select *
  into v_job
  from public.evaluation_jobs j
  where j.id = p_job_id
  for update;

  if not found then
    raise exception 'Evaluation job not found' using errcode = 'P0002';
  end if;

  if v_job.lease_token is distinct from p_lease_token then
    raise exception 'Invalid or expired evaluation job lease token' using errcode = 'P0001';
  end if;

  v_attempts := coalesce((v_job.stage_attempts->>p_stage)::integer, 0) + 1;
  v_is_failed := coalesce(p_permanent, false) or v_attempts >= v_cap;

  update public.evaluation_jobs
  set
    status = case when v_is_failed then 'failed' else 'queued' end,
    stage_attempts = v_job.stage_attempts || jsonb_build_object(p_stage, v_attempts),
    lease_token = null,
    lease_until = null,
    error_code = p_error_code,
    error_message = left(coalesce(p_error_message, ''), 500),
    updated_at = v_now
  where id = p_job_id
  returning * into v_job;

  return v_job;
end;
$$;

revoke all on function public.fail_evaluation_job_stage(uuid, uuid, text, text, text, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.fail_evaluation_job_stage(uuid, uuid, text, text, text, boolean, integer)
  to service_role;

-- 2.4 complete_evaluation_job
-- Marks job completed, links persisted evaluation_id, trims stage_outputs,
-- and clears lease.
create or replace function public.complete_evaluation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_evaluation_id uuid
)
returns public.evaluation_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.evaluation_jobs%rowtype;
  v_now timestamptz := now();
begin
  select *
  into v_job
  from public.evaluation_jobs j
  where j.id = p_job_id
  for update;

  if not found then
    raise exception 'Evaluation job not found' using errcode = 'P0002';
  end if;

  if v_job.lease_token is distinct from p_lease_token then
    raise exception 'Invalid or expired evaluation job lease token' using errcode = 'P0001';
  end if;

  update public.evaluation_jobs
  set
    status = 'completed',
    current_stage = 'completed',
    completed_stages = '["claim_extraction","eval_logic","eval_evidence","eval_pushback","eval_perspective","cross_side","reflection_writer"]'::jsonb,
    stage_outputs = '{}'::jsonb,
    evaluation_id = p_evaluation_id,
    lease_token = null,
    lease_until = null,
    error_code = null,
    error_message = null,
    completed_at = v_now,
    updated_at = v_now
  where id = p_job_id
  returning * into v_job;

  return v_job;
end;
$$;

revoke all on function public.complete_evaluation_job(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.complete_evaluation_job(uuid, uuid, uuid)
  to service_role;

-- 2.5 Extend cleanup_expired_data (preserving exact 003 signature & keys)
create or replace function public.cleanup_expired_data(
  p_abandoned_days integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_rate_limits integer := 0;
  v_deleted_debates integer := 0;
  v_deleted_jobs integer := 0;
  v_cutoff timestamptz := now() - make_interval(days => greatest(coalesce(p_abandoned_days, 30), 1));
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

  return jsonb_build_object(
    'deleted_rate_limits', v_deleted_rate_limits,
    'deleted_abandoned_debates', v_deleted_debates,
    'deleted_evaluation_jobs', v_deleted_jobs,
    'cutoff', v_cutoff
  );
end;
$$;

revoke all on function public.cleanup_expired_data(integer)
  from public, anon, authenticated;
grant execute on function public.cleanup_expired_data(integer)
  to service_role;

commit;
