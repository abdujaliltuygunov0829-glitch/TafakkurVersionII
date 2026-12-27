-- =============================================================================
-- Project TAFAKKUR — Worker API Additive Columns & Atomic Server-Only RPCs
-- Migration: 003_worker_rpc.sql
-- Target: Supabase PostgreSQL 17
-- Note: Keeps 001_init.sql and 002_seed.sql untouched.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Additive Columns for Worker API Operations
-- -----------------------------------------------------------------------------

alter table public.user_profiles
  add column if not exists handle text unique;

alter table public.debates
  add column if not exists round1_user_turns integer not null default 0 check (round1_user_turns >= 0),
  add column if not exists round2_user_turns integer not null default 0 check (round2_user_turns >= 0),
  add column if not exists steelman_user_turns integer not null default 0 check (steelman_user_turns >= 0),
  add column if not exists last_activity_at timestamptz not null default now();

create index if not exists debates_abandoned_activity_idx
  on public.debates (last_activity_at)
  where status = 'ABANDONED';

alter table public.turns
  add column if not exists readiness_flag public.readiness_flag,
  add column if not exists challenge_type text,
  add column if not exists missed_point text,
  add column if not exists provider text,
  add column if not exists model_used text,
  add column if not exists prompt_version text;

alter table public.rate_limits
  add column if not exists user_id uuid,
  add column if not exists endpoint text,
  add column if not exists expires_at timestamptz not null default now();

create index if not exists rate_limits_expires_at_idx
  on public.rate_limits (expires_at);

alter table public.thinking_profiles
  add column if not exists total_xp integer not null default 0 check (total_xp >= 0),
  add column if not exists level integer not null default 1 check (level >= 1),
  add column if not exists qualification_counts_json jsonb not null default '{}'::jsonb;

-- -----------------------------------------------------------------------------
-- 2. Atomic Server-Only RPC Functions (search_path = '', service_role only)
-- -----------------------------------------------------------------------------

-- 2.1 check_and_increment_rate_limit
-- Atomically resets expired windows or increments active window count.
-- Returns TRUE when request is permitted, FALSE when over limit.
create or replace function public.check_and_increment_rate_limit(
  p_bucket_key text,
  p_user_id uuid,
  p_endpoint text,
  p_window_seconds integer,
  p_max_requests integer
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_expires timestamptz := v_now + make_interval(secs => greatest(p_window_seconds, 1));
  v_count integer;
begin
  if p_max_requests <= 0 then
    return false;
  end if;

  insert into public.rate_limits (
    key,
    user_id,
    endpoint,
    window_start,
    window_seconds,
    request_count,
    expires_at,
    updated_at
  )
  values (
    p_bucket_key,
    p_user_id,
    p_endpoint,
    v_now,
    greatest(p_window_seconds, 1),
    1,
    v_expires,
    v_now
  )
  on conflict (key) do update
  set
    user_id = excluded.user_id,
    endpoint = excluded.endpoint,
    window_start = case
      when public.rate_limits.expires_at <= v_now then v_now
      else public.rate_limits.window_start
    end,
    window_seconds = greatest(p_window_seconds, 1),
    request_count = case
      when public.rate_limits.expires_at <= v_now then 1
      else public.rate_limits.request_count + 1
    end,
    expires_at = case
      when public.rate_limits.expires_at <= v_now then v_expires
      else public.rate_limits.expires_at
    end,
    updated_at = v_now
  returning request_count into v_count;

  return v_count <= p_max_requests;
end;
$$;

revoke all on function public.check_and_increment_rate_limit(text, uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.check_and_increment_rate_limit(text, uuid, text, integer, integer)
  to service_role;

-- 2.2 append_debate_turn
-- Locks parent debate row (FOR UPDATE), validates ownership & active round,
-- computes next turn_index atomically, inserts immutable turn, updates counters.
create or replace function public.append_debate_turn(
  p_debate_id uuid,
  p_user_id uuid,
  p_round public.debate_round,
  p_speaker public.turn_speaker,
  p_position public.debate_position,
  p_content text,
  p_word_count integer,
  p_readiness_flag public.readiness_flag default null,
  p_challenge_type text default null,
  p_missed_point text default null,
  p_provider text default null,
  p_model_used text default null,
  p_prompt_version text default null
)
returns public.turns
language plpgsql
set search_path = ''
as $$
declare
  v_debate public.debates%rowtype;
  v_next_index integer;
  v_inserted public.turns%rowtype;
begin
  select *
  into v_debate
  from public.debates d
  where d.id = p_debate_id
    and d.user_id = p_user_id
  for update;

  if not found then
    raise exception 'Debate not found or not owned by user' using errcode = 'P0002';
  end if;

  if v_debate.status::text <> p_round::text then
    raise exception 'Debate status % does not match target round %', v_debate.status, p_round
      using errcode = 'P0001';
  end if;

  select coalesce(max(t.turn_index), 0) + 1
  into v_next_index
  from public.turns t
  where t.debate_id = p_debate_id;

  insert into public.turns (
    debate_id,
    user_id,
    round,
    turn_index,
    speaker,
    position,
    content,
    word_count,
    readiness_flag,
    challenge_type,
    missed_point,
    provider,
    model_used,
    prompt_version
  )
  values (
    p_debate_id,
    p_user_id,
    p_round,
    v_next_index,
    p_speaker,
    p_position,
    p_content,
    greatest(coalesce(p_word_count, 0), 0),
    p_readiness_flag,
    p_challenge_type,
    p_missed_point,
    p_provider,
    p_model_used,
    p_prompt_version
  )
  returning * into v_inserted;

  update public.debates
  set
    round1_user_turns = round1_user_turns + case when p_speaker = 'user' and p_round = 'ROUND_1' then 1 else 0 end,
    round2_user_turns = round2_user_turns + case when p_speaker = 'user' and p_round = 'ROUND_2' then 1 else 0 end,
    steelman_user_turns = steelman_user_turns + case when p_speaker = 'user' and p_round = 'STEELMAN' then 1 else 0 end,
    round1_readiness = case when p_speaker = 'ai' and p_round = 'ROUND_1' and p_readiness_flag is not null then p_readiness_flag else round1_readiness end,
    round2_readiness = case when p_speaker = 'ai' and p_round = 'ROUND_2' and p_readiness_flag is not null then p_readiness_flag else round2_readiness end,
    steelman_readiness = case when p_speaker = 'ai' and p_round = 'STEELMAN' and p_readiness_flag is not null then p_readiness_flag else steelman_readiness end,
    last_activity_at = now()
  where id = p_debate_id;

  return v_inserted;
end;
$$;

revoke all on function public.append_debate_turn(
  uuid, uuid, public.debate_round, public.turn_speaker, public.debate_position,
  text, integer, public.readiness_flag, text, text, text, text, text
) from public, anon, authenticated;

grant execute on function public.append_debate_turn(
  uuid, uuid, public.debate_round, public.turn_speaker, public.debate_position,
  text, integer, public.readiness_flag, text, text, text, text, text
) to service_role;

-- 2.3 cleanup_expired_data
-- Deletes expired rate_limits rows and stale ABANDONED debates.
create or replace function public.cleanup_expired_data(
  p_abandoned_days integer default 30
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_deleted_rate_limits integer := 0;
  v_deleted_debates integer := 0;
  v_cutoff timestamptz := now() - make_interval(days => greatest(coalesce(p_abandoned_days, 30), 1));
begin
  delete from public.rate_limits
  where expires_at < now();
  get diagnostics v_deleted_rate_limits = row_count;

  delete from public.debates
  where status = 'ABANDONED'
    and last_activity_at < v_cutoff;
  get diagnostics v_deleted_debates = row_count;

  return jsonb_build_object(
    'deleted_rate_limits', v_deleted_rate_limits,
    'deleted_abandoned_debates', v_deleted_debates,
    'cutoff', v_cutoff
  );
end;
$$;

revoke all on function public.cleanup_expired_data(integer)
  from public, anon, authenticated;
grant execute on function public.cleanup_expired_data(integer)
  to service_role;

commit;
