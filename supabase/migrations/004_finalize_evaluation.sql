-- =============================================================================
-- Project TAFAKKUR — Atomic Evaluation Finalization RPC
-- Migration: 004_finalize_evaluation.sql
-- Target: Supabase PostgreSQL 17
-- Note: Additive migration only. Keeps 001_init.sql, 002_seed.sql, and
--       003_worker_rpc.sql completely untouched.
-- =============================================================================

begin;

-- Atomically persists an evaluation, its argument_annotations, thinking_profiles
-- update, newly unlocked user_achievements, and EVALUATING -> REFLECTION status
-- transition under a parent debate row lock (FOR UPDATE).
-- If an active evaluation already exists for p_debate_id, ensures status is
-- advanced to REFLECTION (if still EVALUATING) and returns already_existed=true
-- WITHOUT re-inserting annotations or double-awarding XP/profile/achievements.
create or replace function public.finalize_evaluation_atomic(
  p_debate_id uuid,
  p_user_id uuid,
  p_evaluation_json jsonb,
  p_annotations_json jsonb default '[]'::jsonb,
  p_profile_patch_json jsonb default null,
  p_achievements_json jsonb default '[]'::jsonb,
  p_advance_to_reflection boolean default true
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_debate public.debates%rowtype;
  v_existing_eval_id uuid;
  v_eval_id uuid;
  v_input_hash text;
  v_now timestamptz := now();
begin
  -- 1. Lock parent debate row to prevent concurrent duplicate finalization
  select *
  into v_debate
  from public.debates d
  where d.id = p_debate_id
    and d.user_id = p_user_id
  for update;

  if not found then
    raise exception 'Debate not found or not owned by user' using errcode = 'P0002';
  end if;

  -- 2. Idempotency check: if an active evaluation already exists, heal status only
  select e.id
  into v_existing_eval_id
  from public.evaluations e
  where e.debate_id = p_debate_id
    and e.user_id = p_user_id
    and e.is_active = true
  limit 1;

  if v_existing_eval_id is not null then
    if p_advance_to_reflection and v_debate.status = 'EVALUATING' then
      update public.debates
      set
        status = 'REFLECTION',
        last_activity_at = v_now
      where id = p_debate_id
        and user_id = p_user_id;
    end if;

    return jsonb_build_object(
      'already_existed', true,
      'evaluation_id', v_existing_eval_id
    );
  end if;

  -- 3. Insert active evaluation row (verify input_hash FK exists in evaluation_cache)
  v_eval_id := coalesce((p_evaluation_json->>'id')::uuid, pg_catalog.gen_random_uuid());
  v_input_hash := nullif(p_evaluation_json->>'input_hash', '');
  if v_input_hash is not null then
    if not exists (
      select 1 from public.evaluation_cache ec where ec.input_hash = v_input_hash
    ) then
      v_input_hash := null;
    end if;
  end if;

  insert into public.evaluations (
    id,
    debate_id,
    user_id,
    is_active,
    provider,
    model,
    prompt_version,
    rubric_version,
    pipeline_version,
    qualification_rules_version,
    scoring_config_version,
    clarity_band,
    evidence_band,
    logic_band,
    pushback_band,
    steelman_band,
    consistency_band,
    overall_confidence,
    checklist_flags_json,
    cross_side_analysis_json,
    report_json,
    input_hash
  )
  values (
    v_eval_id,
    p_debate_id,
    p_user_id,
    true,
    p_evaluation_json->>'provider',
    p_evaluation_json->>'model',
    p_evaluation_json->>'prompt_version',
    p_evaluation_json->>'rubric_version',
    p_evaluation_json->>'pipeline_version',
    p_evaluation_json->>'qualification_rules_version',
    p_evaluation_json->>'scoring_config_version',
    (p_evaluation_json->>'clarity_band')::smallint,
    (p_evaluation_json->>'evidence_band')::smallint,
    (p_evaluation_json->>'logic_band')::smallint,
    (p_evaluation_json->>'pushback_band')::smallint,
    (p_evaluation_json->>'steelman_band')::smallint,
    (p_evaluation_json->>'consistency_band')::smallint,
    (p_evaluation_json->>'overall_confidence')::public.confidence_level,
    coalesce(p_evaluation_json->'checklist_flags_json', '{}'::jsonb),
    coalesce(p_evaluation_json->'cross_side_analysis_json', '{}'::jsonb),
    coalesce(p_evaluation_json->'report_json', '{}'::jsonb),
    v_input_hash
  );

  -- 4. Insert all argument_annotations rows atomically
  if p_annotations_json is not null
     and jsonb_typeof(p_annotations_json) = 'array'
     and jsonb_array_length(p_annotations_json) > 0 then
    insert into public.argument_annotations (
      evaluation_id,
      debate_id,
      user_id,
      turn_id,
      round,
      qualification,
      confidence,
      is_primary,
      is_omission,
      has_fallacy,
      good_faith,
      quote_excerpt,
      explanation,
      dimension_tags
    )
    select
      v_eval_id,
      p_debate_id,
      p_user_id,
      nullif(item->>'turn_id', '')::uuid,
      (item->>'round')::public.debate_round,
      (item->>'qualification')::public.argument_qualification,
      (item->>'confidence')::public.confidence_level,
      coalesce((item->>'is_primary')::boolean, false),
      coalesce((item->>'is_omission')::boolean, false),
      coalesce((item->>'has_fallacy')::boolean, false),
      coalesce((item->>'good_faith')::boolean, true),
      item->>'quote_excerpt',
      item->>'explanation',
      case
        when jsonb_typeof(item->'dimension_tags') = 'array' then
          array(select jsonb_array_elements_text(item->'dimension_tags'))
        else '{}'::text[]
      end
    from jsonb_array_elements(p_annotations_json) as item;
  end if;

  -- 5. Update thinking_profiles (XP, level, rolling bands, qualification counts, rhythm)
  if p_profile_patch_json is not null
     and jsonb_typeof(p_profile_patch_json) = 'object' then
    update public.thinking_profiles
    set
      completed_debates_count = coalesce(
        (p_profile_patch_json->>'completed_debates_count')::integer,
        completed_debates_count
      ),
      clarity_avg = coalesce(
        (p_profile_patch_json->>'clarity_avg')::numeric(3,2),
        clarity_avg
      ),
      evidence_avg = coalesce(
        (p_profile_patch_json->>'evidence_avg')::numeric(3,2),
        evidence_avg
      ),
      logic_avg = coalesce(
        (p_profile_patch_json->>'logic_avg')::numeric(3,2),
        logic_avg
      ),
      pushback_avg = coalesce(
        (p_profile_patch_json->>'pushback_avg')::numeric(3,2),
        pushback_avg
      ),
      steelman_avg = coalesce(
        (p_profile_patch_json->>'steelman_avg')::numeric(3,2),
        steelman_avg
      ),
      consistency_avg = coalesce(
        (p_profile_patch_json->>'consistency_avg')::numeric(3,2),
        consistency_avg
      ),
      weekly_sessions_completed = coalesce(
        (p_profile_patch_json->>'weekly_sessions_completed')::integer,
        weekly_sessions_completed
      ),
      total_xp = coalesce(
        (p_profile_patch_json->>'total_xp')::integer,
        total_xp
      ),
      level = coalesce(
        (p_profile_patch_json->>'level')::integer,
        level
      ),
      qualification_counts_json = coalesce(
        p_profile_patch_json->'qualification_counts_json',
        qualification_counts_json
      ),
      last_evaluated_at = coalesce(
        (p_profile_patch_json->>'last_evaluated_at')::timestamptz,
        v_now
      ),
      updated_at = v_now
    where user_id = p_user_id;
  end if;

  -- 6. Insert newly unlocked user_achievements (idempotent ON CONFLICT DO NOTHING)
  if p_achievements_json is not null
     and jsonb_typeof(p_achievements_json) = 'array'
     and jsonb_array_length(p_achievements_json) > 0 then
    insert into public.user_achievements (
      user_id,
      achievement_id,
      debate_id,
      evaluation_id,
      evidence_debate_ids
    )
    select
      p_user_id,
      (item->>'achievement_id')::uuid,
      nullif(item->>'debate_id', '')::uuid,
      coalesce(nullif(item->>'evaluation_id', '')::uuid, v_eval_id),
      array(select (elem)::uuid from jsonb_array_elements_text(item->'evidence_debate_ids') as elem)
    from jsonb_array_elements(p_achievements_json) as item
    on conflict (user_id, achievement_id) do nothing;
  end if;

  -- 7. Advance debate status EVALUATING -> REFLECTION
  if p_advance_to_reflection and v_debate.status = 'EVALUATING' then
    update public.debates
    set
      status = 'REFLECTION',
      last_activity_at = v_now
    where id = p_debate_id
      and user_id = p_user_id;
  end if;

  return jsonb_build_object(
    'already_existed', false,
    'evaluation_id', v_eval_id
  );
end;
$$;

revoke all on function public.finalize_evaluation_atomic(
  uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean
) from public, anon, authenticated;

grant execute on function public.finalize_evaluation_atomic(
  uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean
) to service_role;

commit;
