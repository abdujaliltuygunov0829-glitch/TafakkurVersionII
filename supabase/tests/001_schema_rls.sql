-- =============================================================================
-- Project TAFAKKUR — pgTAP Schema, State Machine, Constraints & RLS Test Suite
-- File: supabase/tests/001_schema_rls.sql
-- =============================================================================

begin;

select plan(54);

-- -----------------------------------------------------------------------------
-- Fixture Setup (runs as postgres / migration owner inside rolled-back tx)
-- -----------------------------------------------------------------------------

do $$
declare
  v_user_a uuid := '11111111-1111-4111-8111-111111111111';
  v_user_b uuid := '22222222-2222-4222-8222-222222222222';
  v_topic_id uuid;
  v_ach_id uuid;
  v_debate_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_debate_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_turn_b1  uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
begin
  -- Insert two auth users (triggers handle_new_user -> user_profiles + thinking_profiles)
  insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_user_a, 'authenticated', 'authenticated', 'user_a@tafakkur.test', '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_user_b, 'authenticated', 'authenticated', 'user_b@tafakkur.test', '{}'::jsonb, '{}'::jsonb, now(), now());

  select id into v_topic_id from public.topics limit 1;
  if v_topic_id is null then
    insert into public.topics (slug, title, category, difficulty, neutral_context, position_a_label, position_b_label)
    values ('test-topic', 'Test Topic', 'ethics', 'easy', 'Neutral test context.', 'For', 'Against')
    returning id into v_topic_id;
  end if;

  select id into v_ach_id from public.achievements limit 1;
  if v_ach_id is null then
    insert into public.achievements (code, name, rarity, public_description, hidden_criteria_json)
    values ('test_ach', 'Test Achievement', 'common', 'Test description.', '{}'::jsonb)
    returning id into v_ach_id;
  end if;

  insert into public.debates (id, user_id, topic_id, assigned_round1_position)
  values
    (v_debate_a, v_user_a, v_topic_id, 'POSITION_A'),
    (v_debate_b, v_user_b, v_topic_id, 'POSITION_B');

  -- Add a turn and achievement for User B to verify RLS isolation
  insert into public.turns (id, debate_id, user_id, round, turn_index, speaker, position, content, word_count)
  values (v_turn_b1, v_debate_b, v_user_b, 'ROUND_1', 1, 'user', 'POSITION_B', 'User B opening argument.', 4);

  insert into public.user_achievements (user_id, achievement_id, debate_id, evidence_debate_ids)
  values
    (v_user_a, v_ach_id, v_debate_a, array[v_debate_a]),
    (v_user_b, v_ach_id, v_debate_b, array[v_debate_b]);
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Auth Sync Trigger (2 tests)
-- -----------------------------------------------------------------------------

select is(
  (select count(*)::int from public.user_profiles where id in (
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222'
  )),
  2,
  'handle_new_user() creates user_profiles rows'
);

select is(
  (select count(*)::int from public.thinking_profiles where user_id in (
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222'
  )),
  2,
  'handle_new_user() creates thinking_profiles rows'
);

-- -----------------------------------------------------------------------------
-- 2. Debate State Machine, Round Gates & Immutability (14 tests)
-- -----------------------------------------------------------------------------

-- 2.1 Invalid skip INTRO -> ROUND_2 rejected
select throws_ok(
  $$
    update public.debates
    set status = 'ROUND_2'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  null,
  'Invalid debate state transition from INTRO to ROUND_2',
  'Rejects state skip INTRO -> ROUND_2'
);

-- 2.2 Valid transition INTRO -> ROUND_1
select lives_ok(
  $$
    update public.debates
    set status = 'ROUND_1'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  'Allows valid transition INTRO -> ROUND_1'
);

-- 2.3 Immutable assigned_round1_position blocked
select throws_ok(
  $$
    update public.debates
    set assigned_round1_position = 'POSITION_B'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  null,
  'debates.assigned_round1_position is immutable',
  'Blocks mutation of assigned_round1_position'
);

-- 2.4 Invalid skip ROUND_1 -> STEELMAN rejected
select throws_ok(
  $$
    update public.debates
    set status = 'STEELMAN'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  null,
  'Invalid debate state transition from ROUND_1 to STEELMAN',
  'Rejects state skip ROUND_1 -> STEELMAN'
);

-- 2.5 Leaving ROUND_1 with 0 user turns rejected
select throws_ok(
  $$
    update public.debates
    set status = 'SWITCH', round1_exit_reason = 'user_normal'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  null,
  'At least one user turn in ROUND_1 is required before transitioning to SWITCH',
  'Rejects leaving ROUND_1 with 0 user turns'
);

-- Insert User A ROUND_1 turn (and verify generated turn_code)
insert into public.turns (id, debate_id, user_id, round, turn_index, speaker, position, content, word_count)
values (
  'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  'ROUND_1',
  1,
  'user',
  'POSITION_A',
  'Opening argument for Position A.',
  5
);

select is(
  (select turn_code from public.turns where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'),
  'T1',
  'Generated turn_code equals T1 for turn_index 1'
);

-- 2.6 Turns UPDATE blocked (immutable transcript)
select throws_ok(
  $$
    update public.turns
    set content = 'Tampered transcript'
    where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
  $$,
  null,
  'public.turns is append-only; updates are forbidden',
  'Blocks UPDATE on turns (immutable transcript)'
);

-- 2.7 Leaving ROUND_1 with >= 1 user turn + exit_reason succeeds
select lives_ok(
  $$
    update public.debates
    set status = 'SWITCH', round1_exit_reason = 'user_normal'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  'Allows leaving ROUND_1 with >= 1 user turn and exit_reason'
);

-- Advance SWITCH -> ROUND_2
update public.debates
set status = 'ROUND_2'
where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

-- 2.8 Leaving ROUND_2 with 0 user turns rejected
select throws_ok(
  $$
    update public.debates
    set status = 'STEELMAN', round2_exit_reason = 'user_normal'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  null,
  'At least one user turn in ROUND_2 is required before transitioning to STEELMAN',
  'Rejects leaving ROUND_2 with 0 user turns'
);

-- Add User A ROUND_2 turn and advance ROUND_2 -> STEELMAN
insert into public.turns (id, debate_id, user_id, round, turn_index, speaker, position, content, word_count)
values (
  'dddddddd-dddd-4ddd-8ddd-ddddddddddd2',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  'ROUND_2',
  2,
  'user',
  'POSITION_B',
  'Opening argument for Position B after switch.',
  7
);

select lives_ok(
  $$
    update public.debates
    set status = 'STEELMAN', round2_exit_reason = 'user_normal'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  'Allows leaving ROUND_2 with >= 1 user turn and exit_reason'
);

-- 2.9 Leaving STEELMAN with 0 user turns rejected
select throws_ok(
  $$
    update public.debates
    set status = 'EVALUATING', steelman_exit_reason = 'user_normal'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  null,
  'At least one user turn in STEELMAN is required before transitioning to EVALUATING',
  'Rejects leaving STEELMAN with 0 user turns'
);

-- Add User A STEELMAN turn and advance STEELMAN -> EVALUATING -> REFLECTION -> COMPLETE
insert into public.turns (id, debate_id, user_id, round, turn_index, speaker, position, content, word_count)
values (
  'dddddddd-dddd-4ddd-8ddd-ddddddddddd3',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  'STEELMAN',
  3,
  'user',
  'POSITION_B',
  'Strongest charitable formulation of the opposing side.',
  7
);

select lives_ok(
  $$
    update public.debates
    set status = 'EVALUATING', steelman_exit_reason = 'user_normal'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  'Allows leaving STEELMAN with >= 1 user turn and exit_reason'
);

update public.debates
set status = 'REFLECTION'
where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

-- 2.10 COMPLETE without completed_at rejected by CHECK constraint
select throws_ok(
  $$
    update public.debates
    set status = 'COMPLETE'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  '23514',
  null,
  'Rejects COMPLETE status without completed_at'
);

-- Valid completion
update public.debates
set status = 'COMPLETE', completed_at = now()
where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

-- 2.11 Modifying frozen COMPLETE debate rejected
select throws_ok(
  $$
    update public.debates
    set user_reflection_text = 'Post-completion edit'
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  null,
  'Completed debates are frozen and cannot be modified',
  'Blocks modifications to frozen COMPLETE debate'
);

-- -----------------------------------------------------------------------------
-- 3. Composite FKs, Qualification Gates & Partial Unique Indexes (9 tests)
-- -----------------------------------------------------------------------------

-- 3.1 Cross-user FK mismatch on turns rejected (User A debate + User B user_id)
select throws_ok(
  $$
    insert into public.turns (debate_id, user_id, round, turn_index, speaker, position, content, word_count)
    values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '22222222-2222-4222-8222-222222222222',
      'ROUND_1',
      99,
      'user',
      'POSITION_A',
      'Cross-user turn attempt.',
      3
    );
  $$,
  '23503',
  null,
  'Rejects cross-user FK mismatch on turns'
);

-- Create active evaluation for User A's debate
insert into public.evaluations (
  id, debate_id, user_id, is_active,
  provider, model, prompt_version, rubric_version,
  pipeline_version, qualification_rules_version, scoring_config_version,
  clarity_band, evidence_band, logic_band, pushback_band, steelman_band, consistency_band,
  overall_confidence
)
values (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  true,
  'gemini', 'gemini-2.0-flash', 'p-1.0', 'r-1.0', 'pipe-1.0', 'q-1.0', 's-1.0',
  3, 3, 4, 3, 4, 3,
  'high'
);

-- 3.2 Duplicate active evaluation on same debate rejected
select throws_ok(
  $$
    insert into public.evaluations (
      debate_id, user_id, is_active,
      provider, model, prompt_version, rubric_version,
      pipeline_version, qualification_rules_version, scoring_config_version,
      clarity_band, evidence_band, logic_band, pushback_band, steelman_band, consistency_band,
      overall_confidence
    )
    values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111',
      true,
      'groq', 'llama-3.3-70b', 'p-1.0', 'r-1.0', 'pipe-1.0', 'q-1.0', 's-1.0',
      3, 3, 3, 3, 3, 3,
      'high'
    );
  $$,
  '23505',
  null,
  'Rejects duplicate active evaluation on the same debate'
);

-- 3.3 Cross-debate turn FK mismatch on argument_annotations rejected (User B turn on User A evaluation)
select throws_ok(
  $$
    insert into public.argument_annotations (
      evaluation_id, debate_id, user_id, turn_id,
      round, qualification, confidence, is_primary, explanation
    )
    values (
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'ROUND_1', 'good', 'high', true, 'Cross-debate turn reference.'
    );
  $$,
  '23503',
  null,
  'Rejects cross-debate turn FK mismatch on argument_annotations'
);

-- 3.4 brilliant with confidence != 'high' rejected
select throws_ok(
  $$
    insert into public.argument_annotations (
      evaluation_id, debate_id, user_id, turn_id,
      round, qualification, confidence, explanation
    )
    values (
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111',
      'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
      'ROUND_1', 'brilliant', 'medium', 'Medium confidence brilliant should fail.'
    );
  $$,
  '23514',
  null,
  'Rejects brilliant annotation when confidence != high'
);

-- 3.5 tricky with confidence != 'high' rejected
select throws_ok(
  $$
    insert into public.argument_annotations (
      evaluation_id, debate_id, user_id, turn_id,
      round, qualification, confidence, has_fallacy, good_faith, explanation
    )
    values (
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111',
      'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
      'ROUND_1', 'tricky', 'low', false, true, 'Low confidence tricky should fail.'
    );
  $$,
  '23514',
  null,
  'Rejects tricky annotation when confidence != high'
);

-- 3.6 miss with is_omission = false rejected
select throws_ok(
  $$
    insert into public.argument_annotations (
      evaluation_id, debate_id, user_id, turn_id,
      round, qualification, confidence, is_omission, explanation
    )
    values (
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111',
      'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
      'ROUND_1', 'miss', 'high', false, 'Miss without is_omission should fail.'
    );
  $$,
  '23514',
  null,
  'Rejects miss annotation when is_omission = false'
);

-- 3.7 Valid high-confidence brilliant (primary) succeeds
select lives_ok(
  $$
    insert into public.argument_annotations (
      evaluation_id, debate_id, user_id, turn_id,
      round, qualification, confidence, is_primary, explanation
    )
    values (
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111',
      'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
      'ROUND_1', 'brilliant', 'high', true, 'Verified high-confidence insight.'
    );
  $$,
  'Allows brilliant annotation with confidence = high'
);

-- 3.8 Duplicate primary annotation on same turn + evaluation rejected
select throws_ok(
  $$
    insert into public.argument_annotations (
      evaluation_id, debate_id, user_id, turn_id,
      round, qualification, confidence, is_primary, explanation
    )
    values (
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111',
      'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
      'ROUND_1', 'best', 'high', true, 'Second primary annotation on same turn.'
    );
  $$,
  '23505',
  null,
  'Rejects duplicate primary annotation per turn per evaluation'
);

-- 3.9 Valid miss with is_omission = true (and null turn_id) succeeds
select lives_ok(
  $$
    insert into public.argument_annotations (
      evaluation_id, debate_id, user_id, turn_id,
      round, qualification, confidence, is_omission, explanation
    )
    values (
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111',
      null,
      'ROUND_2', 'miss', 'medium', true, 'Omitted strongest counter-mechanism.'
    );
  $$,
  'Allows miss annotation when is_omission = true'
);

-- 3.10 Empty evidence_debate_ids on user_achievements rejected
select throws_ok(
  $$
    insert into public.user_achievements (user_id, achievement_id, debate_id, evidence_debate_ids)
    values (
      '11111111-1111-4111-8111-111111111111',
      (select id from public.achievements offset 1 limit 1),
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '{}'::uuid[]
    );
  $$,
  '23514',
  null,
  'Rejects user_achievements row with empty evidence_debate_ids'
);

-- -----------------------------------------------------------------------------
-- 4. RLS & Least-Privilege Grants: anon blocked from all 13 tables (13 tests)
-- -----------------------------------------------------------------------------

set local role anon;

select throws_ok('select * from public.user_profiles;',          '42501', null, 'anon blocked from user_profiles');
select throws_ok('select * from public.topics;',                 '42501', null, 'anon blocked from topics');
select throws_ok('select * from public.debates;',                '42501', null, 'anon blocked from debates');
select throws_ok('select * from public.turns;',                  '42501', null, 'anon blocked from turns');
select throws_ok('select * from public.evaluation_cache;',       '42501', null, 'anon blocked from evaluation_cache');
select throws_ok('select * from public.evaluations;',            '42501', null, 'anon blocked from evaluations');
select throws_ok('select * from public.argument_annotations;',   '42501', null, 'anon blocked from argument_annotations');
select throws_ok('select * from public.thinking_profiles;',      '42501', null, 'anon blocked from thinking_profiles');
select throws_ok('select * from public.achievements;',           '42501', null, 'anon blocked from achievements');
select throws_ok('select * from public.user_achievements;',      '42501', null, 'anon blocked from user_achievements');
select throws_ok('select * from public.ai_usage_logs;',          '42501', null, 'anon blocked from ai_usage_logs');
select throws_ok('select * from public.rate_limits;',            '42501', null, 'anon blocked from rate_limits');
select throws_ok('select * from public.golden_benchmark_cases;', '42501', null, 'anon blocked from golden_benchmark_cases');

reset role;

-- -----------------------------------------------------------------------------
-- 5. RLS & Least-Privilege Grants: authenticated as User A (15 tests)
-- -----------------------------------------------------------------------------

select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',
  true
);

set local role authenticated;

-- 5.1 Can SELECT ONLY own rows on the 5 permitted tables
select is(
  (select count(*)::int from public.user_profiles),
  1,
  'authenticated sees only own user_profiles row'
);

select is(
  (select count(*)::int from public.debates),
  1,
  'authenticated sees only own debates row'
);

select is(
  (select count(*)::int from public.turns),
  3,
  'authenticated sees only own turns rows'
);

select is(
  (select count(*)::int from public.thinking_profiles),
  1,
  'authenticated sees only own thinking_profiles row'
);

select is(
  (select count(*)::int from public.user_achievements),
  1,
  'authenticated sees only own user_achievements row'
);

-- 5.2 Cannot INSERT/UPDATE/DELETE on permitted tables
select throws_ok(
  $$
    update public.user_profiles
    set display_name = 'Hacked'
    where id = '11111111-1111-4111-8111-111111111111';
  $$,
  '42501',
  null,
  'authenticated cannot UPDATE user_profiles'
);

select throws_ok(
  $$
    delete from public.debates
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  $$,
  '42501',
  null,
  'authenticated cannot DELETE debates'
);

-- 5.3 Cannot SELECT any of the 8 server-only tables
select throws_ok('select * from public.topics;',                 '42501', null, 'authenticated blocked from topics');
select throws_ok('select * from public.achievements;',           '42501', null, 'authenticated blocked from achievements');
select throws_ok('select * from public.evaluations;',            '42501', null, 'authenticated blocked from evaluations');
select throws_ok('select * from public.argument_annotations;',   '42501', null, 'authenticated blocked from argument_annotations');
select throws_ok('select * from public.evaluation_cache;',       '42501', null, 'authenticated blocked from evaluation_cache');
select throws_ok('select * from public.ai_usage_logs;',          '42501', null, 'authenticated blocked from ai_usage_logs');
select throws_ok('select * from public.rate_limits;',            '42501', null, 'authenticated blocked from rate_limits');
select throws_ok('select * from public.golden_benchmark_cases;', '42501', null, 'authenticated blocked from golden_benchmark_cases');

reset role;

select * from finish();

rollback;
