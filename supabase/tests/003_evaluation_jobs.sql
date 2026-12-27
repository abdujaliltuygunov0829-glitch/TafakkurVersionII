-- =============================================================================
-- Project TAFAKKUR — pgTAP Evaluation Jobs & Atomic Lease RPC Test Suite
-- File: supabase/tests/003_evaluation_jobs.sql
-- Covers: evaluation_jobs table/RLS, claim_evaluation_job_step lease contention,
--         save_evaluation_job_stage, fail_evaluation_job_stage + retry cap,
--         complete_evaluation_job, cleanup_expired_data job pruning, and grants.
-- =============================================================================

begin;

select plan(18);

-- -----------------------------------------------------------------------------
-- Fixture Setup (rolled back automatically at end of test)
-- -----------------------------------------------------------------------------

do $$
declare
  v_user_a uuid := '11111111-1111-4111-8111-111111111111';
  v_user_b uuid := '22222222-2222-4222-8222-222222222222';
  v_topic_id uuid;
  v_debate_1 uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-111111111111';
  v_debate_2 uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-222222222222';
  v_eval_1   uuid := 'eeeeeeee-eeee-4eee-8eee-999999999999';
begin
  insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_user_a, 'authenticated', 'authenticated', 'jobs_a@tafakkur.test', '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_user_b, 'authenticated', 'authenticated', 'jobs_b@tafakkur.test', '{}'::jsonb, '{}'::jsonb, now(), now());

  select id into v_topic_id from public.topics limit 1;
  if v_topic_id is null then
    insert into public.topics (slug, title, category, difficulty, neutral_context, position_a_label, position_b_label)
    values ('jobs-test-topic', 'Jobs Test Topic', 'ethics', 'easy', 'Neutral context.', 'For', 'Against')
    returning id into v_topic_id;
  end if;

  insert into public.debates (id, user_id, topic_id, assigned_round1_position, status)
  values
    (v_debate_1, v_user_a, v_topic_id, 'POSITION_A', 'EVALUATING'),
    (v_debate_2, v_user_a, v_topic_id, 'POSITION_B', 'EVALUATING');

  insert into public.evaluations (
    id, debate_id, user_id, is_active, provider, model, prompt_version,
    rubric_version, pipeline_version, qualification_rules_version, scoring_config_version,
    clarity_band, evidence_band, logic_band, pushback_band, steelman_band, consistency_band,
    overall_confidence, report_json
  )
  values (
    v_eval_1, v_debate_1, v_user_a, true, 'gemini', 'gemini-3.5-flash-lite', 'v1.0.0',
    'v1.0.0', 'v1.0.0', 'v1.0.0', 'v1.0.0',
    3, 2, 3, 2, 3, 3, 'high', '{}'::jsonb
  );

  insert into public.evaluation_jobs (id, debate_id, user_id, status, current_stage)
  values
    ('cccccccc-cccc-4ccc-8ccc-111111111111', v_debate_1, v_user_a, 'queued', 'claim_extraction'),
    ('cccccccc-cccc-4ccc-8ccc-222222222222', v_debate_2, v_user_a, 'failed', 'eval_logic');

  update public.evaluation_jobs
  set updated_at = now() - interval '45 days'
  where id = 'cccccccc-cccc-4ccc-8ccc-222222222222';
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Table, RLS & Worker-Only Privilege Enforcement (4 tests)
-- -----------------------------------------------------------------------------

select is(
  (select relrowsecurity from pg_class where relname = 'evaluation_jobs' and relnamespace = 'public'::regnamespace),
  true,
  'evaluation_jobs has RLS enabled'
);

set local role anon;
select throws_ok(
  $$ select count(*) from public.evaluation_jobs; $$,
  '42501',
  null,
  'anon role is denied direct SELECT on evaluation_jobs'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select throws_ok(
  $$ select count(*) from public.evaluation_jobs; $$,
  '42501',
  null,
  'authenticated role is denied direct SELECT on evaluation_jobs'
);

select throws_ok(
  $$ update public.evaluation_jobs set status = 'completed'; $$,
  '42501',
  null,
  'authenticated role is denied direct UPDATE on evaluation_jobs'
);
reset role;

-- -----------------------------------------------------------------------------
-- 2. Atomic Lease Claim & Contention (4 tests)
-- -----------------------------------------------------------------------------

select is(
  (public.claim_evaluation_job_step(
    'bbbbbbbb-bbbb-4bbb-8bbb-111111111111',
    '22222222-2222-4222-8222-222222222222',
    'dddddddd-dddd-4ddd-8ddd-000000000001',
    45
  )->>'reason'),
  'not_found',
  'claim_evaluation_job_step rejects wrong owner with not_found'
);

select is(
  (public.claim_evaluation_job_step(
    'bbbbbbbb-bbbb-4bbb-8bbb-111111111111',
    '11111111-1111-4111-8111-111111111111',
    'dddddddd-dddd-4ddd-8ddd-000000000001',
    45
  )->>'claimed')::boolean,
  true,
  'claim_evaluation_job_step acquires lease on queued job'
);

select is(
  (public.claim_evaluation_job_step(
    'bbbbbbbb-bbbb-4bbb-8bbb-111111111111',
    '11111111-1111-4111-8111-111111111111',
    'dddddddd-dddd-4ddd-8ddd-000000000002',
    45
  )->>'reason'),
  'leased',
  'Second concurrent claim_evaluation_job_step is blocked with reason=leased'
);

select throws_ok(
  $$
    select public.save_evaluation_job_stage(
      'cccccccc-cccc-4ccc-8ccc-111111111111',
      'dddddddd-dddd-4ddd-8ddd-000000000002',
      'claim_extraction',
      '{"claims":[]}'::jsonb,
      'eval_logic',
      '["claim_extraction"]'::jsonb,
      '{}'::jsonb
    );
  $$,
  'P0001',
  null,
  'save_evaluation_job_stage rejects mismatched lease_token'
);

-- -----------------------------------------------------------------------------
-- 3. Stage Save, Single-Stage Failure + Retry Cap, and Completion (6 tests)
-- -----------------------------------------------------------------------------

select is(
  (public.save_evaluation_job_stage(
    'cccccccc-cccc-4ccc-8ccc-111111111111',
    'dddddddd-dddd-4ddd-8ddd-000000000001',
    'claim_extraction',
    '{"claims":["c1"]}'::jsonb,
    'eval_logic',
    '["claim_extraction"]'::jsonb,
    '{"last_provider":"gemini"}'::jsonb
  )).current_stage,
  'eval_logic',
  'save_evaluation_job_stage persists output, clears lease, and advances current_stage'
);

-- Claim again for eval_logic and test retryable failure (attempt 1 of 2 -> stays queued, keeps claim_extraction)
select is(
  (public.claim_evaluation_job_step(
    'bbbbbbbb-bbbb-4bbb-8bbb-111111111111',
    '11111111-1111-4111-8111-111111111111',
    'dddddddd-dddd-4ddd-8ddd-000000000003',
    45
  )->>'claimed')::boolean,
  true,
  'Re-claim succeeds after previous stage save released lease'
);

select is(
  (public.fail_evaluation_job_stage(
    'cccccccc-cccc-4ccc-8ccc-111111111111',
    'dddddddd-dddd-4ddd-8ddd-000000000003',
    'eval_logic',
    'RATE_LIMITED',
    'Upstream 429',
    false,
    2
  )).status,
  'queued',
  'fail_evaluation_job_stage below cap keeps status=queued for single-stage retry'
);

select is(
  (select (stage_outputs ? 'claim_extraction')::text || ':' || (stage_attempts->>'eval_logic')
   from public.evaluation_jobs where id = 'cccccccc-cccc-4ccc-8ccc-111111111111'),
  'true:1',
  'fail_evaluation_job_stage preserves prior stage_outputs and increments stage_attempts'
);

-- Re-claim and complete job
do $$
begin
  perform public.claim_evaluation_job_step(
    'bbbbbbbb-bbbb-4bbb-8bbb-111111111111',
    '11111111-1111-4111-8111-111111111111',
    'dddddddd-dddd-4ddd-8ddd-000000000004',
    45
  );
end;
$$;

select is(
  (public.complete_evaluation_job(
    'cccccccc-cccc-4ccc-8ccc-111111111111',
    'dddddddd-dddd-4ddd-8ddd-000000000004',
    'eeeeeeee-eeee-4eee-8eee-999999999999'
  )).status,
  'completed',
  'complete_evaluation_job marks job completed and links evaluation_id'
);

select is(
  (public.claim_evaluation_job_step(
    'bbbbbbbb-bbbb-4bbb-8bbb-111111111111',
    '11111111-1111-4111-8111-111111111111',
    'dddddddd-dddd-4ddd-8ddd-000000000005',
    45
  )->>'reason'),
  'completed',
  'claim_evaluation_job_step returns reason=completed on finished job'
);

-- -----------------------------------------------------------------------------
-- 4. Cleanup & Privilege Checks (4 tests)
-- -----------------------------------------------------------------------------

do $$
declare
  v_clean jsonb;
begin
  v_clean := public.cleanup_expired_data(30);
  perform set_config('tafakkur.del_jobs', v_clean->>'deleted_evaluation_jobs', true);
end;
$$;

select is(
  ((current_setting('tafakkur.del_jobs')::int >= 1)::text) || ':' ||
  ((not exists (select 1 from public.evaluation_jobs where id = 'cccccccc-cccc-4ccc-8ccc-222222222222'))::text) || ':' ||
  ((exists (select 1 from public.evaluation_jobs where id = 'cccccccc-cccc-4ccc-8ccc-111111111111'))::text),
  'true:true:true',
  'cleanup_expired_data prunes old failed/completed evaluation_jobs while preserving recent jobs'
);

select is(
  has_function_privilege('anon', 'public.claim_evaluation_job_step(uuid, uuid, uuid, integer)', 'EXECUTE')
  or has_function_privilege('anon', 'public.save_evaluation_job_stage(uuid, uuid, text, jsonb, text, jsonb, jsonb)', 'EXECUTE')
  or has_function_privilege('anon', 'public.fail_evaluation_job_stage(uuid, uuid, text, text, text, boolean, integer)', 'EXECUTE')
  or has_function_privilege('anon', 'public.complete_evaluation_job(uuid, uuid, uuid)', 'EXECUTE'),
  false,
  'anon role lacks EXECUTE privilege on all evaluation_jobs RPCs'
);

select is(
  has_function_privilege('authenticated', 'public.claim_evaluation_job_step(uuid, uuid, uuid, integer)', 'EXECUTE')
  or has_function_privilege('authenticated', 'public.save_evaluation_job_stage(uuid, uuid, text, jsonb, text, jsonb, jsonb)', 'EXECUTE')
  or has_function_privilege('authenticated', 'public.fail_evaluation_job_stage(uuid, uuid, text, text, text, boolean, integer)', 'EXECUTE')
  or has_function_privilege('authenticated', 'public.complete_evaluation_job(uuid, uuid, uuid)', 'EXECUTE'),
  false,
  'authenticated role lacks EXECUTE privilege on all evaluation_jobs RPCs'
);

select is(
  has_function_privilege('service_role', 'public.claim_evaluation_job_step(uuid, uuid, uuid, integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.save_evaluation_job_stage(uuid, uuid, text, jsonb, text, jsonb, jsonb)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.fail_evaluation_job_stage(uuid, uuid, text, text, text, boolean, integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.complete_evaluation_job(uuid, uuid, uuid)', 'EXECUTE'),
  true,
  'service_role can execute all evaluation_jobs RPCs'
);

select * from finish();

rollback;
