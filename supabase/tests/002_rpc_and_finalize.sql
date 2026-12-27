-- =============================================================================
-- Project TAFAKKUR — pgTAP RPC & Atomic Evaluation Finalization Test Suite
-- File: supabase/tests/002_rpc_and_finalize.sql
-- Covers: check_and_increment_rate_limit, append_debate_turn,
--         finalize_evaluation_atomic, cleanup_expired_data, and role grants.
-- =============================================================================

begin;

select plan(22);

-- -----------------------------------------------------------------------------
-- Fixture Setup (rolled back automatically at end of test)
-- -----------------------------------------------------------------------------

do $$
declare
  v_user_a uuid := '11111111-1111-4111-8111-111111111111';
  v_user_b uuid := '22222222-2222-4222-8222-222222222222';
  v_topic_id uuid;
  v_ach_id uuid;
  v_debate_active uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111';
  v_debate_heal   uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-222222222222';
  v_debate_stale  uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-333333333333';
begin
  insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_user_a, 'authenticated', 'authenticated', 'rpc_a@tafakkur.test', '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_user_b, 'authenticated', 'authenticated', 'rpc_b@tafakkur.test', '{}'::jsonb, '{}'::jsonb, now(), now());

  select id into v_topic_id from public.topics limit 1;
  if v_topic_id is null then
    insert into public.topics (slug, title, category, difficulty, neutral_context, position_a_label, position_b_label)
    values ('rpc-test-topic', 'RPC Test Topic', 'ethics', 'easy', 'Neutral context.', 'For', 'Against')
    returning id into v_topic_id;
  end if;

  select id into v_ach_id from public.achievements where code = 'curious_mind' limit 1;
  if v_ach_id is null then
    insert into public.achievements (code, name, rarity, public_description, hidden_criteria_json)
    values ('curious_mind', 'Curious Mind', 'common', 'Complete first debate.', '{}'::jsonb)
    returning id into v_ach_id;
  end if;

  -- Active debate in ROUND_1 for append_debate_turn + finalize_evaluation_atomic
  insert into public.debates (id, user_id, topic_id, assigned_round1_position, status)
  values (v_debate_active, v_user_a, v_topic_id, 'POSITION_A', 'ROUND_1');

  -- Stale ABANDONED debate (45 days old) for cleanup_expired_data
  insert into public.debates (
    id, user_id, topic_id, assigned_round1_position, status,
    abandoned_at, abandoned_from_status, last_activity_at
  )
  values (
    v_debate_stale, v_user_a, v_topic_id, 'POSITION_B', 'ABANDONED',
    now() - interval '45 days', 'ROUND_1', now() - interval '45 days'
  );

  -- Crash-window debate: EVALUATING with pre-existing active evaluation
  insert into public.debates (id, user_id, topic_id, assigned_round1_position, status)
  values (v_debate_heal, v_user_a, v_topic_id, 'POSITION_A', 'EVALUATING');

  insert into public.evaluations (
    id, debate_id, user_id, is_active, provider, model, prompt_version,
    rubric_version, pipeline_version, qualification_rules_version, scoring_config_version,
    clarity_band, evidence_band, logic_band, pushback_band, steelman_band, consistency_band,
    overall_confidence, report_json
  )
  values (
    'eeeeeeee-eeee-4eee-8eee-222222222222',
    v_debate_heal, v_user_a, true, 'groq', 'openai/gpt-oss-120b', 'v1.0.0',
    'v1.0.0', 'v1.0.0', 'v1.0.0', 'v1.0.0',
    3, 2, 3, 2, 3, 3, 'high', '{}'::jsonb
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. check_and_increment_rate_limit (4 tests)
-- -----------------------------------------------------------------------------

select is(
  public.check_and_increment_rate_limit('test:bucket', '11111111-1111-4111-8111-111111111111', '/api/turns', 60, 2),
  true,
  'Rate limit permits request 1 of 2'
);

select is(
  public.check_and_increment_rate_limit('test:bucket', '11111111-1111-4111-8111-111111111111', '/api/turns', 60, 2),
  true,
  'Rate limit permits request 2 of 2'
);

select is(
  public.check_and_increment_rate_limit('test:bucket', '11111111-1111-4111-8111-111111111111', '/api/turns', 60, 2),
  false,
  'Rate limit blocks request 3 of 2'
);

update public.rate_limits
set expires_at = now() - interval '5 seconds'
where key = 'test:bucket';

select is(
  public.check_and_increment_rate_limit('test:bucket', '11111111-1111-4111-8111-111111111111', '/api/turns', 60, 2),
  true,
  'Rate limit resets and permits request after expired window'
);

-- -----------------------------------------------------------------------------
-- 2. append_debate_turn (6 tests)
-- -----------------------------------------------------------------------------

select is(
  (public.append_debate_turn(
    'aaaaaaaa-aaaa-4aaa-8aaa-111111111111',
    '11111111-1111-4111-8111-111111111111',
    'ROUND_1', 'user', 'POSITION_A',
    'Substantive opening argument for Round 1.', 6
  )).turn_index,
  1,
  'append_debate_turn assigns sequential turn_index = 1 for user turn'
);

select is(
  (select round1_user_turns from public.debates where id = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111'),
  1,
  'append_debate_turn increments round1_user_turns on user turn'
);

select is(
  (public.append_debate_turn(
    'aaaaaaaa-aaaa-4aaa-8aaa-111111111111',
    '11111111-1111-4111-8111-111111111111',
    'ROUND_1', 'ai', 'POSITION_B',
    'Socratic challenge probing your premise?', 5,
    'developed', 'premise test', null, 'groq', 'openai/gpt-oss-120b', 'prompt-debate_turn-v1.3.0'
  )).turn_index,
  2,
  'append_debate_turn assigns sequential turn_index = 2 for AI turn'
);

select is(
  (select round1_user_turns::text || ':' || coalesce(round1_readiness::text, 'null')
   from public.debates where id = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111'),
  '1:developed',
  'append_debate_turn does NOT increment user turns on AI turn and updates round1_readiness'
);

select throws_ok(
  $$
    select public.append_debate_turn(
      'aaaaaaaa-aaaa-4aaa-8aaa-111111111111',
      '22222222-2222-4222-8222-222222222222',
      'ROUND_1', 'user', 'POSITION_A', 'Wrong owner.', 2
    );
  $$,
  'P0002',
  'Debate not found or not owned by user',
  'append_debate_turn rejects wrong owner'
);

select throws_ok(
  $$
    select public.append_debate_turn(
      'aaaaaaaa-aaaa-4aaa-8aaa-111111111111',
      '11111111-1111-4111-8111-111111111111',
      'ROUND_2', 'user', 'POSITION_B', 'Wrong round.', 2
    );
  $$,
  'P0001',
  null,
  'append_debate_turn rejects mismatched round status'
);

-- -----------------------------------------------------------------------------
-- 3. finalize_evaluation_atomic (6 tests)
-- -----------------------------------------------------------------------------

-- Advance active debate cleanly through SWITCH -> ROUND_2 -> STEELMAN -> EVALUATING
do $$
declare
  v_d uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111';
  v_u uuid := '11111111-1111-4111-8111-111111111111';
begin
  update public.debates set status = 'SWITCH', round1_exit_reason = 'user_normal' where id = v_d;
  update public.debates set status = 'ROUND_2' where id = v_d;
  perform public.append_debate_turn(v_d, v_u, 'ROUND_2', 'user', 'POSITION_B', 'Round 2 argument.', 3);
  update public.debates set status = 'STEELMAN', round2_exit_reason = 'user_normal' where id = v_d;
  perform public.append_debate_turn(v_d, v_u, 'STEELMAN', 'user', 'POSITION_B', 'Steelman argument.', 2);
  update public.debates set status = 'EVALUATING', steelman_exit_reason = 'user_normal' where id = v_d;
end;
$$;

select is(
  (public.finalize_evaluation_atomic(
    'aaaaaaaa-aaaa-4aaa-8aaa-111111111111',
    '11111111-1111-4111-8111-111111111111',
    jsonb_build_object(
      'id', 'eeeeeeee-eeee-4eee-8eee-111111111111',
      'provider', 'groq',
      'model', 'openai/gpt-oss-120b',
      'prompt_version', 'prompt-bundle-v1.0.0',
      'rubric_version', 'v1.0.0',
      'pipeline_version', 'v1.0.0',
      'qualification_rules_version', 'v1.0.0',
      'scoring_config_version', 'v1.0.0',
      'clarity_band', 3,
      'evidence_band', 2,
      'logic_band', 3,
      'pushback_band', 2,
      'steelman_band', 3,
      'consistency_band', 3,
      'overall_confidence', 'high',
      'checklist_flags_json', '{}'::jsonb,
      'cross_side_analysis_json', '{}'::jsonb,
      'report_json', '{"xp_awarded": 120}'::jsonb,
      'input_hash', 'nonexistent_hash_safely_nulled'
    ),
    jsonb_build_array(
      jsonb_build_object(
        'turn_id', (select id from public.turns where debate_id = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111' and turn_index = 1),
        'round', 'ROUND_1',
        'qualification', 'good',
        'confidence', 'high',
        'is_primary', true,
        'is_omission', false,
        'has_fallacy', false,
        'good_faith', true,
        'quote_excerpt', 'Substantive opening argument',
        'explanation', 'Clear opening.',
        'dimension_tags', jsonb_build_array('clarity', 'logic')
      )
    ),
    jsonb_build_object(
      'completed_debates_count', 1,
      'clarity_avg', 3.00,
      'evidence_avg', 2.00,
      'logic_avg', 3.00,
      'pushback_avg', 2.00,
      'steelman_avg', 3.00,
      'consistency_avg', 3.00,
      'weekly_sessions_completed', 1,
      'total_xp', 120,
      'level', 2,
      'qualification_counts_json', '{"good": 1}'::jsonb
    ),
    jsonb_build_array(
      jsonb_build_object(
        'achievement_id', (select id from public.achievements where code = 'curious_mind' limit 1),
        'debate_id', 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111',
        'evaluation_id', 'eeeeeeee-eeee-4eee-8eee-111111111111',
        'evidence_debate_ids', jsonb_build_array('aaaaaaaa-aaaa-4aaa-8aaa-111111111111')
      )
    ),
    true
  )->>'already_existed')::boolean,
  false,
  'finalize_evaluation_atomic first call returns already_existed = false'
);

select is(
  (select status::text from public.debates where id = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111') || ':' ||
  (select count(*)::text from public.evaluations where debate_id = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111') || ':' ||
  (select count(*)::text from public.argument_annotations where debate_id = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111'),
  'REFLECTION:1:1',
  'finalize_evaluation_atomic inserts evaluation + annotation and advances status to REFLECTION'
);

select is(
  (select total_xp::text || ':' || completed_debates_count::text || ':' || weekly_sessions_completed::text
   from public.thinking_profiles where user_id = '11111111-1111-4111-8111-111111111111') || ':' ||
  (select count(*)::text from public.user_achievements where user_id = '11111111-1111-4111-8111-111111111111'),
  '120:1:1:1',
  'finalize_evaluation_atomic updates thinking_profiles and inserts user_achievements'
);

select is(
  (public.finalize_evaluation_atomic(
    'aaaaaaaa-aaaa-4aaa-8aaa-111111111111',
    '11111111-1111-4111-8111-111111111111',
    '{"provider":"groq"}'::jsonb,
    '[]'::jsonb,
    '{"total_xp": 999, "completed_debates_count": 9}'::jsonb,
    '[]'::jsonb,
    true
  )->>'already_existed')::boolean,
  true,
  'finalize_evaluation_atomic replay returns already_existed = true'
);

select is(
  (select count(*)::text from public.argument_annotations where debate_id = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111') || ':' ||
  (select total_xp::text || ':' || completed_debates_count::text
   from public.thinking_profiles where user_id = '11111111-1111-4111-8111-111111111111'),
  '1:120:1',
  'finalize_evaluation_atomic replay causes zero duplicate annotations and zero double XP'
);

do $$
declare
  v_res jsonb;
begin
  v_res := public.finalize_evaluation_atomic(
    'aaaaaaaa-aaaa-4aaa-8aaa-222222222222',
    '11111111-1111-4111-8111-111111111111',
    '{"provider":"groq"}'::jsonb,
    '[]'::jsonb,
    '{"total_xp": 999}'::jsonb,
    '[]'::jsonb,
    true
  );
  perform set_config('tafakkur.heal_existed', v_res->>'already_existed', true);
end;
$$;

select is(
  current_setting('tafakkur.heal_existed') || ':' ||
  (select status::text from public.debates where id = 'aaaaaaaa-aaaa-4aaa-8aaa-222222222222') || ':' ||
  (select total_xp::text from public.thinking_profiles where user_id = '11111111-1111-4111-8111-111111111111'),
  'true:REFLECTION:120',
  'finalize_evaluation_atomic heals EVALUATING -> REFLECTION when active evaluation already exists without duplicating XP'
);

-- -----------------------------------------------------------------------------
-- 4. cleanup_expired_data (1 test)
-- -----------------------------------------------------------------------------

insert into public.rate_limits (key, user_id, endpoint, window_start, window_seconds, request_count, expires_at)
values ('expired:bucket', '11111111-1111-4111-8111-111111111111', '/api/turns', now() - interval '2 hours', 60, 1, now() - interval '1 hour');

do $$
declare
  v_clean jsonb;
begin
  v_clean := public.cleanup_expired_data(30);
  perform set_config('tafakkur.del_rl', v_clean->>'deleted_rate_limits', true);
  perform set_config('tafakkur.del_ab', v_clean->>'deleted_abandoned_debates', true);
end;
$$;

select is(
  ((current_setting('tafakkur.del_rl')::int >= 1)::text) || ':' ||
  ((current_setting('tafakkur.del_ab')::int >= 1)::text) || ':' ||
  ((not exists (select 1 from public.rate_limits where key = 'expired:bucket'))::text) || ':' ||
  ((exists (select 1 from public.debates where id = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111'))::text),
  'true:true:true:true',
  'cleanup_expired_data removes expired rate_limits and stale ABANDONED debates without touching active debates'
);

-- -----------------------------------------------------------------------------
-- 5. Privilege Checks: anon & authenticated denied (catalog + live SET LOCAL ROLE),
--    service_role granted (5 tests)
-- -----------------------------------------------------------------------------

select is(
  has_function_privilege('anon', 'public.check_and_increment_rate_limit(text, uuid, text, integer, integer)', 'EXECUTE')
  or has_function_privilege('anon', 'public.append_debate_turn(uuid, uuid, public.debate_round, public.turn_speaker, public.debate_position, text, integer, public.readiness_flag, text, text, text, text, text)', 'EXECUTE')
  or has_function_privilege('anon', 'public.cleanup_expired_data(integer)', 'EXECUTE')
  or has_function_privilege('anon', 'public.finalize_evaluation_atomic(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean)', 'EXECUTE'),
  false,
  'anon role lacks EXECUTE privilege on all 4 server RPCs'
);

select is(
  has_function_privilege('authenticated', 'public.check_and_increment_rate_limit(text, uuid, text, integer, integer)', 'EXECUTE')
  or has_function_privilege('authenticated', 'public.append_debate_turn(uuid, uuid, public.debate_round, public.turn_speaker, public.debate_position, text, integer, public.readiness_flag, text, text, text, text, text)', 'EXECUTE')
  or has_function_privilege('authenticated', 'public.cleanup_expired_data(integer)', 'EXECUTE')
  or has_function_privilege('authenticated', 'public.finalize_evaluation_atomic(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean)', 'EXECUTE'),
  false,
  'authenticated role lacks EXECUTE privilege on all 4 server RPCs'
);

set local role anon;
select throws_ok(
  $$ select public.cleanup_expired_data(30); $$,
  '42501',
  null,
  'SET LOCAL ROLE anon is blocked from executing cleanup_expired_data'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select throws_ok(
  $$
    select public.finalize_evaluation_atomic(
      'aaaaaaaa-aaaa-4aaa-8aaa-111111111111',
      '11111111-1111-4111-8111-111111111111',
      '{}'::jsonb
    );
  $$,
  '42501',
  null,
  'SET LOCAL ROLE authenticated is blocked from executing finalize_evaluation_atomic'
);
reset role;

select is(
  has_function_privilege('service_role', 'public.check_and_increment_rate_limit(text, uuid, text, integer, integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.append_debate_turn(uuid, uuid, public.debate_round, public.turn_speaker, public.debate_position, text, integer, public.readiness_flag, text, text, text, text, text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.cleanup_expired_data(integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.finalize_evaluation_atomic(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean)', 'EXECUTE'),
  true,
  'service_role can execute all 4 server RPCs'
);

select * from finish();

rollback;
