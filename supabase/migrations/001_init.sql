-- =============================================================================
-- Project TAFAKKUR — Initial Schema, State Machine, Triggers, RLS & Grants
-- Migration: 001_init.sql
-- Target: Supabase PostgreSQL 17 (uses core gen_random_uuid(), never uuidv7())
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Canonical Enums (13)
-- -----------------------------------------------------------------------------

create type public.debate_status as enum (
  'INTRO',
  'ROUND_1',
  'SWITCH',
  'ROUND_2',
  'STEELMAN',
  'EVALUATING',
  'REFLECTION',
  'COMPLETE',
  'ABANDONED'
);

create type public.debate_position as enum (
  'POSITION_A',
  'POSITION_B'
);

create type public.debate_round as enum (
  'ROUND_1',
  'ROUND_2',
  'STEELMAN'
);

create type public.turn_speaker as enum (
  'user',
  'ai'
);

create type public.readiness_flag as enum (
  'thin',
  'partial',
  'developed'
);

create type public.exit_reason as enum (
  'user_normal',
  'user_early_after_warning',
  'safety_ceiling'
);

create type public.argument_qualification as enum (
  'textbook',
  'good',
  'best',
  'brilliant',
  'tricky',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder'
);

create type public.confidence_level as enum (
  'high',
  'medium',
  'low'
);

create type public.topic_category as enum (
  'technology',
  'education',
  'ethics',
  'work',
  'society',
  'philosophy'
);

create type public.topic_difficulty as enum (
  'easy',
  'medium',
  'hard'
);

create type public.achievement_rarity as enum (
  'common',
  'rare',
  'very_rare',
  'exceptional',
  'legendary'
);

create type public.pipeline_stage as enum (
  'debate_turn',
  'claim_extraction',
  'eval_logic',
  'eval_evidence',
  'eval_pushback',
  'eval_perspective',
  'cross_side',
  'reflection_writer'
);

create type public.ai_call_status as enum (
  'ok',
  'retry',
  'rate_limited',
  'malformed_json',
  'error'
);

-- -----------------------------------------------------------------------------
-- 2. Tables (13)
-- -----------------------------------------------------------------------------

-- 2.1 user_profiles
create table public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  training_rhythm_target smallint not null default 3
    check (training_rhythm_target between 1 and 14),
  timezone text not null default 'UTC',
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.2 topics
create table public.topics (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  category public.topic_category not null,
  difficulty public.topic_difficulty not null,
  neutral_context text not null,
  position_a_label text not null,
  position_b_label text not null,
  key_concepts_json jsonb not null default '[]'::jsonb,
  common_args_json jsonb not null default '{}'::jsonb,
  counterargs_json jsonb not null default '{}'::jsonb,
  factual_claims_json jsonb not null default '[]'::jsonb,
  ethical_dimensions_json jsonb not null default '[]'::jsonb,
  eval_guidance_json jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.3 debates
create table public.debates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete restrict,
  assigned_round1_position public.debate_position not null,
  status public.debate_status not null default 'INTRO',
  round1_exit_reason public.exit_reason,
  round2_exit_reason public.exit_reason,
  steelman_exit_reason public.exit_reason,
  round1_readiness public.readiness_flag,
  round2_readiness public.readiness_flag,
  steelman_readiness public.readiness_flag,
  user_reflection_text text,
  completed_at timestamptz,
  abandoned_at timestamptz,
  abandoned_from_status public.debate_status,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint debates_id_user_unique unique (id, user_id),
  constraint debates_complete_timestamp_check check (
    (status = 'COMPLETE' and completed_at is not null and abandoned_at is null)
    or (status <> 'COMPLETE' and completed_at is null)
  ),
  constraint debates_abandoned_fields_check check (
    (
      status = 'ABANDONED'
      and abandoned_at is not null
      and abandoned_from_status is not null
      and abandoned_from_status not in ('COMPLETE', 'ABANDONED')
    )
    or (
      status <> 'ABANDONED'
      and abandoned_at is null
      and abandoned_from_status is null
    )
  )
);

-- 2.4 turns (append-only / immutable raw transcript)
create table public.turns (
  id uuid primary key default gen_random_uuid(),
  debate_id uuid not null,
  user_id uuid not null,
  round public.debate_round not null,
  turn_index integer not null check (turn_index >= 1),
  turn_code text generated always as ('T' || turn_index::text) stored,
  speaker public.turn_speaker not null,
  position public.debate_position not null,
  content text not null check (length(btrim(content)) > 0),
  word_count integer not null default 0 check (word_count >= 0),
  created_at timestamptz not null default now(),
  constraint turns_id_debate_unique unique (id, debate_id),
  constraint turns_debate_turn_index_unique unique (debate_id, turn_index),
  constraint turns_debate_user_fk foreign key (debate_id, user_id)
    references public.debates(id, user_id) on delete cascade
);

-- 2.5 evaluation_cache (SHA-256 exact-match stage caching)
create table public.evaluation_cache (
  input_hash text primary key check (input_hash ~ '^[0-9a-f]{64}$'),
  stage public.pipeline_stage not null,
  provider text not null,
  model text not null,
  prompt_version text not null,
  rubric_version text not null,
  pipeline_version text not null,
  output_json jsonb not null,
  hit_count integer not null default 0 check (hit_count >= 0),
  created_at timestamptz not null default now(),
  last_accessed_at timestamptz not null default now()
);

-- 2.6 evaluations (versioned qualitative Thinking Reports + discrete 0-4 bands)
create table public.evaluations (
  id uuid primary key default gen_random_uuid(),
  debate_id uuid not null,
  user_id uuid not null,
  is_active boolean not null default true,
  provider text not null,
  model text not null,
  prompt_version text not null,
  rubric_version text not null,
  pipeline_version text not null,
  qualification_rules_version text not null,
  scoring_config_version text not null,
  clarity_band smallint not null check (clarity_band between 0 and 4),
  evidence_band smallint not null check (evidence_band between 0 and 4),
  logic_band smallint not null check (logic_band between 0 and 4),
  pushback_band smallint not null check (pushback_band between 0 and 4),
  steelman_band smallint not null check (steelman_band between 0 and 4),
  consistency_band smallint not null check (consistency_band between 0 and 4),
  overall_confidence public.confidence_level not null,
  checklist_flags_json jsonb not null default '{}'::jsonb,
  cross_side_analysis_json jsonb not null default '{}'::jsonb,
  report_json jsonb not null default '{}'::jsonb,
  input_hash text references public.evaluation_cache(input_hash) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint evaluations_id_debate_user_unique unique (id, debate_id, user_id),
  constraint evaluations_debate_user_fk foreign key (debate_id, user_id)
    references public.debates(id, user_id) on delete cascade
);

-- 2.7 argument_annotations (chess-inspired move qualifications)
create table public.argument_annotations (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null,
  debate_id uuid not null,
  user_id uuid not null,
  turn_id uuid,
  round public.debate_round not null,
  qualification public.argument_qualification not null,
  confidence public.confidence_level not null,
  is_primary boolean not null default false,
  is_omission boolean not null default false,
  has_fallacy boolean not null default false,
  good_faith boolean not null default true,
  quote_excerpt text,
  explanation text not null,
  dimension_tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint annotations_eval_debate_user_fk foreign key (evaluation_id, debate_id, user_id)
    references public.evaluations(id, debate_id, user_id) on delete cascade,
  constraint annotations_turn_debate_fk foreign key (turn_id, debate_id)
    references public.turns(id, debate_id) on delete cascade,
  constraint annotations_high_confidence_gate check (
    qualification not in ('brilliant', 'tricky') or confidence = 'high'
  ),
  constraint annotations_tricky_integrity_gate check (
    qualification <> 'tricky' or (has_fallacy = false and good_faith = true)
  ),
  constraint annotations_miss_requires_omission check (
    qualification <> 'miss' or is_omission = true
  ),
  constraint annotations_turn_required_unless_omission check (
    is_omission = true or turn_id is not null
  )
);

-- 2.8 thinking_profiles (observed reasoning behavior only — never personality or sensitive traits)
create table public.thinking_profiles (
  user_id uuid primary key references public.user_profiles(id) on delete cascade,
  completed_debates_count integer not null default 0 check (completed_debates_count >= 0),
  clarity_avg numeric(3,2) check (clarity_avg is null or clarity_avg between 0 and 4),
  evidence_avg numeric(3,2) check (evidence_avg is null or evidence_avg between 0 and 4),
  logic_avg numeric(3,2) check (logic_avg is null or logic_avg between 0 and 4),
  pushback_avg numeric(3,2) check (pushback_avg is null or pushback_avg between 0 and 4),
  steelman_avg numeric(3,2) check (steelman_avg is null or steelman_avg between 0 and 4),
  consistency_avg numeric(3,2) check (consistency_avg is null or consistency_avg between 0 and 4),
  weekly_sessions_completed integer not null default 0 check (weekly_sessions_completed >= 0),
  current_rhythm_weeks integer not null default 0 check (current_rhythm_weeks >= 0),
  observed_patterns_json jsonb not null default '{}'::jsonb,
  last_evaluated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.9 achievements (server-side definitions with hidden criteria)
create table public.achievements (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  rarity public.achievement_rarity not null,
  public_description text not null,
  hidden_criteria_json jsonb not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.10 user_achievements
create table public.user_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  achievement_id uuid not null references public.achievements(id) on delete restrict,
  debate_id uuid,
  evaluation_id uuid,
  evidence_debate_ids uuid[] not null
    check (cardinality(evidence_debate_ids) >= 1),
  awarded_at timestamptz not null default now(),
  evidence_summary_json jsonb not null default '{}'::jsonb,
  constraint user_achievements_user_achievement_unique unique (user_id, achievement_id),
  constraint user_achievements_debate_user_fk foreign key (debate_id, user_id)
    references public.debates(id, user_id) on delete set null (debate_id),
  constraint user_achievements_eval_debate_user_fk foreign key (evaluation_id, debate_id, user_id)
    references public.evaluations(id, debate_id, user_id) on delete set null (evaluation_id)
);

-- 2.11 ai_usage_logs (metadata only — NEVER stores raw transcript text)
create table public.ai_usage_logs (
  id bigint generated always as identity primary key,
  user_id uuid references public.user_profiles(id) on delete set null,
  debate_id uuid references public.debates(id) on delete set null,
  stage public.pipeline_stage not null,
  provider text not null,
  model text not null,
  prompt_version text not null,
  status public.ai_call_status not null,
  cache_hit boolean not null default false,
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  error_code text,
  created_at timestamptz not null default now()
);

-- 2.12 rate_limits
create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  window_seconds integer not null check (window_seconds > 0),
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now()
);

-- 2.13 golden_benchmark_cases (reproducibility regression fixtures)
create table public.golden_benchmark_cases (
  id uuid primary key default gen_random_uuid(),
  case_code text not null unique,
  topic_id uuid references public.topics(id) on delete restrict,
  description text not null,
  transcript_json jsonb not null,
  expected_bands_json jsonb not null,
  expected_qualifications_json jsonb not null default '[]'::jsonb,
  rubric_version text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3. Indexes (Partial Unique Constraints, RLS Filter Columns & Hot Queries)
-- -----------------------------------------------------------------------------

-- Max 1 active evaluation per debate
create unique index evaluations_one_active_per_debate_idx
  on public.evaluations (debate_id)
  where is_active = true;

-- Max 1 primary annotation per turn per evaluation
create unique index argument_annotations_one_primary_per_turn_eval_idx
  on public.argument_annotations (evaluation_id, turn_id)
  where is_primary = true and turn_id is not null;

-- Topics browsing
create index topics_category_difficulty_active_idx
  on public.topics (category, difficulty)
  where is_active = true;

-- Debates (RLS filter + user history + active debate lookups)
create index debates_user_id_created_at_idx
  on public.debates (user_id, created_at desc);

create index debates_user_id_status_idx
  on public.debates (user_id, status);

create index debates_topic_id_idx
  on public.debates (topic_id);

-- Turns (RLS filter + round gate queries + ordered transcript fetch)
create index turns_user_id_idx
  on public.turns (user_id);

create index turns_debate_round_speaker_idx
  on public.turns (debate_id, round, speaker);

-- Evaluations (RLS / user history / debate lookup)
create index evaluations_user_id_created_at_idx
  on public.evaluations (user_id, created_at desc);

create index evaluations_debate_id_idx
  on public.evaluations (debate_id);

-- Argument annotations
create index argument_annotations_eval_id_idx
  on public.argument_annotations (evaluation_id);

create index argument_annotations_debate_id_idx
  on public.argument_annotations (debate_id);

create index argument_annotations_user_id_idx
  on public.argument_annotations (user_id);

create index argument_annotations_turn_id_idx
  on public.argument_annotations (turn_id)
  where turn_id is not null;

-- Evaluation cache
create index evaluation_cache_stage_created_at_idx
  on public.evaluation_cache (stage, created_at desc);

-- User achievements (RLS filter + timeline)
create index user_achievements_user_id_awarded_at_idx
  on public.user_achievements (user_id, awarded_at desc);

-- AI usage logs (telemetry & cost analysis)
create index ai_usage_logs_created_at_idx
  on public.ai_usage_logs (created_at desc);

create index ai_usage_logs_user_id_created_at_idx
  on public.ai_usage_logs (user_id, created_at desc)
  where user_id is not null;

create index ai_usage_logs_debate_id_idx
  on public.ai_usage_logs (debate_id)
  where debate_id is not null;

-- Golden benchmark cases
create index golden_benchmark_cases_topic_id_idx
  on public.golden_benchmark_cases (topic_id)
  where topic_id is not null;

-- -----------------------------------------------------------------------------
-- 4. Trigger Functions (search_path = '', revoked from public/anon/authenticated)
-- -----------------------------------------------------------------------------

-- 4.1 set_updated_at()
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;
grant execute on function public.set_updated_at() to service_role;

-- 4.2 enforce_debate_rules()
create or replace function public.enforce_debate_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_has_user_turn boolean;
begin
  -- Immutable identity & assignment columns
  if new.user_id is distinct from old.user_id then
    raise exception 'debates.user_id is immutable';
  end if;

  if new.topic_id is distinct from old.topic_id then
    raise exception 'debates.topic_id is immutable';
  end if;

  if new.assigned_round1_position is distinct from old.assigned_round1_position then
    raise exception 'debates.assigned_round1_position is immutable';
  end if;

  -- Completed debates are permanently frozen
  if old.status = 'COMPLETE' then
    raise exception 'Completed debates are frozen and cannot be modified';
  end if;

  -- Validate status transitions when status changes
  if new.status is distinct from old.status then
    if old.status = 'ABANDONED' then
      -- Resume must return to the exact status from which it was abandoned
      if new.status is distinct from old.abandoned_from_status then
        raise exception 'Abandoned debate may only resume to %, got %',
          old.abandoned_from_status, new.status;
      end if;

    elsif new.status = 'ABANDONED' then
      -- Abandonment must record the exact prior status
      if new.abandoned_from_status is distinct from old.status then
        raise exception 'abandoned_from_status must equal prior status %', old.status;
      end if;

    else
      -- Strict forward linear state machine
      if not (
        (old.status = 'INTRO'      and new.status = 'ROUND_1')
        or (old.status = 'ROUND_1'    and new.status = 'SWITCH')
        or (old.status = 'SWITCH'     and new.status = 'ROUND_2')
        or (old.status = 'ROUND_2'    and new.status = 'STEELMAN')
        or (old.status = 'STEELMAN'   and new.status = 'EVALUATING')
        or (old.status = 'EVALUATING' and new.status = 'REFLECTION')
        or (old.status = 'REFLECTION' and new.status = 'COMPLETE')
      ) then
        raise exception 'Invalid debate state transition from % to %',
          old.status, new.status;
      end if;

      -- Require >= 1 user turn and exit_reason before leaving ROUND_1, ROUND_2, or STEELMAN
      if old.status = 'ROUND_1' then
        if new.round1_exit_reason is null then
          raise exception 'round1_exit_reason is required to leave ROUND_1';
        end if;
        select exists (
          select 1
          from public.turns t
          where t.debate_id = new.id
            and t.round = 'ROUND_1'
            and t.speaker = 'user'
        ) into v_has_user_turn;
        if not v_has_user_turn then
          raise exception 'At least one user turn in ROUND_1 is required before transitioning to SWITCH';
        end if;

      elsif old.status = 'ROUND_2' then
        if new.round2_exit_reason is null then
          raise exception 'round2_exit_reason is required to leave ROUND_2';
        end if;
        select exists (
          select 1
          from public.turns t
          where t.debate_id = new.id
            and t.round = 'ROUND_2'
            and t.speaker = 'user'
        ) into v_has_user_turn;
        if not v_has_user_turn then
          raise exception 'At least one user turn in ROUND_2 is required before transitioning to STEELMAN';
        end if;

      elsif old.status = 'STEELMAN' then
        if new.steelman_exit_reason is null then
          raise exception 'steelman_exit_reason is required to leave STEELMAN';
        end if;
        select exists (
          select 1
          from public.turns t
          where t.debate_id = new.id
            and t.round = 'STEELMAN'
            and t.speaker = 'user'
        ) into v_has_user_turn;
        if not v_has_user_turn then
          raise exception 'At least one user turn in STEELMAN is required before transitioning to EVALUATING';
        end if;
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_debate_rules() from public, anon, authenticated;
grant execute on function public.enforce_debate_rules() to service_role;

-- 4.3 prevent_turn_mutation()
create or replace function public.prevent_turn_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'public.turns is append-only; updates are forbidden';
end;
$$;

revoke all on function public.prevent_turn_mutation() from public, anon, authenticated;
grant execute on function public.prevent_turn_mutation() to service_role;

-- 4.4 handle_new_user() (SECURITY DEFINER; never reads user_metadata for auth/roles)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id)
  values (new.id)
  on conflict (id) do nothing;

  insert into public.thinking_profiles (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Attach Triggers
-- -----------------------------------------------------------------------------

create trigger user_profiles_set_updated_at
  before update on public.user_profiles
  for each row execute function public.set_updated_at();

create trigger topics_set_updated_at
  before update on public.topics
  for each row execute function public.set_updated_at();

create trigger debates_enforce_rules
  before update on public.debates
  for each row execute function public.enforce_debate_rules();

create trigger debates_set_updated_at
  before update on public.debates
  for each row execute function public.set_updated_at();

create trigger turns_prevent_mutation
  before update on public.turns
  for each row execute function public.prevent_turn_mutation();

create trigger evaluations_set_updated_at
  before update on public.evaluations
  for each row execute function public.set_updated_at();

create trigger thinking_profiles_set_updated_at
  before update on public.thinking_profiles
  for each row execute function public.set_updated_at();

create trigger achievements_set_updated_at
  before update on public.achievements
  for each row execute function public.set_updated_at();

create trigger rate_limits_set_updated_at
  before update on public.rate_limits
  for each row execute function public.set_updated_at();

create trigger golden_benchmark_cases_set_updated_at
  before update on public.golden_benchmark_cases
  for each row execute function public.set_updated_at();

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 6. Row-Level Security (Enabled on All 13 Tables) & Least-Privilege Grants
-- -----------------------------------------------------------------------------

alter table public.user_profiles          enable row level security;
alter table public.topics                 enable row level security;
alter table public.debates                enable row level security;
alter table public.turns                  enable row level security;
alter table public.evaluation_cache       enable row level security;
alter table public.evaluations            enable row level security;
alter table public.argument_annotations   enable row level security;
alter table public.thinking_profiles      enable row level security;
alter table public.achievements           enable row level security;
alter table public.user_achievements      enable row level security;
alter table public.ai_usage_logs          enable row level security;
alter table public.rate_limits            enable row level security;
alter table public.golden_benchmark_cases enable row level security;

-- Revoke all default privileges from public, anon, and authenticated on all 13 tables
revoke all on table
  public.user_profiles,
  public.topics,
  public.debates,
  public.turns,
  public.evaluation_cache,
  public.evaluations,
  public.argument_annotations,
  public.thinking_profiles,
  public.achievements,
  public.user_achievements,
  public.ai_usage_logs,
  public.rate_limits,
  public.golden_benchmark_cases
from public, anon, authenticated;

-- Grant full access to service_role (+ identity sequence on ai_usage_logs)
grant all on table
  public.user_profiles,
  public.topics,
  public.debates,
  public.turns,
  public.evaluation_cache,
  public.evaluations,
  public.argument_annotations,
  public.thinking_profiles,
  public.achievements,
  public.user_achievements,
  public.ai_usage_logs,
  public.rate_limits,
  public.golden_benchmark_cases
to service_role;

grant usage, select on sequence public.ai_usage_logs_id_seq to service_role;

-- Grant SELECT ONLY to authenticated on the 5 client-readable tables
grant select on table
  public.user_profiles,
  public.debates,
  public.turns,
  public.thinking_profiles,
  public.user_achievements
to authenticated;

-- Explicit zero client grants on:
-- topics, achievements, evaluations, argument_annotations,
-- evaluation_cache, ai_usage_logs, rate_limits, golden_benchmark_cases

-- RLS Policies (all auth.uid() calls wrapped in (select auth.uid()))
create policy user_profiles_select_own
  on public.user_profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

create policy debates_select_own
  on public.debates
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy turns_select_own
  on public.turns
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy thinking_profiles_select_own
  on public.thinking_profiles
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy user_achievements_select_own
  on public.user_achievements
  for select
  to authenticated
  using (user_id = (select auth.uid()));

commit;
