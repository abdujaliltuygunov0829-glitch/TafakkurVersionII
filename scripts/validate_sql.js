import fs from 'node:fs';

const initSql = fs.readFileSync('supabase/migrations/001_init.sql', 'utf8');
const seedSql = fs.readFileSync('supabase/migrations/002_seed.sql', 'utf8');
const rpcSql = fs.readFileSync('supabase/migrations/003_worker_rpc.sql', 'utf8');
const finalizeSql = fs.readFileSync('supabase/migrations/004_finalize_evaluation.sql', 'utf8');
const jobsSql = fs.readFileSync('supabase/migrations/005_evaluation_jobs.sql', 'utf8');
const ttlSql = fs.readFileSync('supabase/migrations/006_ttl_pruning.sql', 'utf8');
const expandTopicsSql = fs.readFileSync('supabase/migrations/007_expand_topics.sql', 'utf8');
const translationsSql = fs.readFileSync('supabase/migrations/008_topic_translations.sql', 'utf8');
const testSql = fs.readFileSync('supabase/tests/001_schema_rls.sql', 'utf8');
const rpcTestSql = fs.readFileSync('supabase/tests/002_rpc_and_finalize.sql', 'utf8');
const jobsTestSql = fs.readFileSync('supabase/tests/003_evaluation_jobs.sql', 'utf8');

// 1. Check 001_init.sql counts & key invariants
const enums = [...initSql.matchAll(/create type public\.(\w+) as enum/g)].map(m => m[1]);
const tables = [...initSql.matchAll(/create table public\.(\w+)/g)].map(m => m[1]);
const rls = [...initSql.matchAll(/alter table public\.(\w+)\s+enable row level security/g)].map(m => m[1]);
const policies = [...initSql.matchAll(/create policy (\w+)/g)].map(m => m[1]);
const triggers = [...initSql.matchAll(/create trigger (\w+)/g)].map(m => m[1]);
const funcs = [...initSql.matchAll(/create or replace function public\.(\w+)\(\)/g)].map(m => m[1]);
const searchPaths = [...initSql.matchAll(/set search_path = ''/g)].length;
const hasUuidV7 = /uuidv7/i.test(initSql.replace(/--.*/g, ''));
const hasEvidenceDebateIds = /evidence_debate_ids uuid\[\] not null\s+check \(cardinality\(evidence_debate_ids\) >= 1\)/.test(initSql);

console.log('001_init.sql =>', {
  enums: enums.length,
  tables: tables.length,
  rls: rls.length,
  policies: policies.length,
  triggers: triggers.length,
  funcs: funcs.length,
  searchPaths,
  hasUuidV7,
  hasEvidenceDebateIds,
});

// 2. Validate every jsonb literal in 002_seed.sql
const jsonMatches = [...seedSql.matchAll(/'((?:''|[^'])*)'::jsonb/g)];
let badJson = 0;
for (const [idx, m] of jsonMatches.entries()) {
  const raw = m[1].replace(/''/g, "'");
  try {
    JSON.parse(raw);
  } catch (e) {
    badJson++;
    console.error('Bad JSON #' + idx, e.message);
  }
}

const achMatches = [...seedSql.matchAll(/\(\s*'([a-z_]+)',\s*'(?:''|[^'])+',\s*'(common|rare|very_rare|exceptional|legendary)'/g)];
const topicMatches = [...seedSql.matchAll(/\(\s*'([a-z0-9-]+)',\s*'(?:''|[^'])+',\s*'(technology|education|ethics|work|society|philosophy)'/g)];
const byCat = {};
for (const m of topicMatches) byCat[m[2]] = (byCat[m[2]] || 0) + 1;

console.log('002_seed.sql =>', {
  jsonb_blocks: jsonMatches.length,
  bad_json: badJson,
  achievements: achMatches.length,
  topics: topicMatches.length,
  by_cat: byCat,
});

// 3. Validate 003_worker_rpc.sql security invariants
const rpcFuncs = [...rpcSql.matchAll(/create or replace function public\.(\w+)\(/g)].map(m => m[1]);
const rpcSearchPaths = [...rpcSql.matchAll(/set search_path = ''/g)].length;
const rpcRevokes = [...rpcSql.matchAll(/revoke all on function public\.[\s\S]*?from public, anon, authenticated;/g)].length;
const rpcGrants = [...rpcSql.matchAll(/grant execute on function public\.[\s\S]*?to service_role;/g)].length;
const rpcHasUuidV7 = /uuidv7/i.test(rpcSql.replace(/--.*/g, ''));

console.log('003_worker_rpc.sql =>', {
  rpcFuncs,
  rpcSearchPaths,
  rpcRevokes,
  rpcGrants,
  rpcHasUuidV7,
});

// 3b. Validate 004_finalize_evaluation.sql security invariants
const finFuncs = [...finalizeSql.matchAll(/create or replace function public\.(\w+)\(/g)].map(m => m[1]);
const finSearchPaths = [...finalizeSql.matchAll(/set search_path = ''/g)].length;
const finRevokes = [...finalizeSql.matchAll(/revoke all on function public\.[\s\S]*?from public, anon, authenticated;/g)].length;
const finGrants = [...finalizeSql.matchAll(/grant execute on function public\.[\s\S]*?to service_role;/g)].length;
const finHasUuidV7 = /uuidv7/i.test(finalizeSql.replace(/--.*/g, ''));

console.log('004_finalize_evaluation.sql =>', {
  finFuncs,
  finSearchPaths,
  finRevokes,
  finGrants,
  finHasUuidV7,
});

// 3c. Validate 005_evaluation_jobs.sql security invariants
const jobsTables = [...jobsSql.matchAll(/create table public\.(\w+)/g)].map(m => m[1]);
const jobsRls = [...jobsSql.matchAll(/alter table public\.(\w+)\s+enable row level security/g)].map(m => m[1]);
const jobsFuncs = [...jobsSql.matchAll(/create or replace function public\.(\w+)\(/g)].map(m => m[1]);
const jobsSearchPaths = [...jobsSql.matchAll(/set search_path = ''/g)].length;
const jobsSecDef = [...jobsSql.replace(/--.*/g, '').matchAll(/security definer/gi)].length;
const jobsRevokes = [...jobsSql.matchAll(/revoke all on function public\.[\s\S]*?from public, anon, authenticated;/g)].length;
const jobsGrants = [...jobsSql.matchAll(/grant execute on function public\.[\s\S]*?to service_role;/g)].length;
const jobsHasUuidV7 = /uuidv7/i.test(jobsSql.replace(/--.*/g, ''));

console.log('005_evaluation_jobs.sql =>', {
  jobsTables,
  jobsRls,
  jobsFuncs,
  jobsSearchPaths,
  jobsSecDef,
  jobsRevokes,
  jobsGrants,
  jobsHasUuidV7,
});

// 3d. Validate 006_ttl_pruning.sql security invariants
const ttlFuncs = [...ttlSql.matchAll(/create or replace function public\.(\w+)\(/g)].map(m => m[1]);
const ttlSearchPaths = [...ttlSql.matchAll(/set search_path = ''/g)].length;
const ttlSecDef = [...ttlSql.replace(/--.*/g, '').matchAll(/security definer/gi)].length;
const ttlRevokes = [...ttlSql.matchAll(/revoke all on function public\.[\s\S]*?from public, anon, authenticated;/g)].length;
const ttlGrants = [...ttlSql.matchAll(/grant execute on function public\.[\s\S]*?to service_role;/g)].length;
const ttlHasUuidV7 = /uuidv7/i.test(ttlSql.replace(/--.*/g, ''));
const ttlPrunesUsage = /delete from public\.ai_usage_logs/i.test(ttlSql);
const ttlPrunesCache = /delete from public\.evaluation_cache/i.test(ttlSql);

console.log('006_ttl_pruning.sql =>', {
  ttlFuncs,
  ttlSearchPaths,
  ttlSecDef,
  ttlRevokes,
  ttlGrants,
  ttlHasUuidV7,
  ttlPrunesUsage,
  ttlPrunesCache,
});

// 3e. Validate 007_expand_topics.sql (30 new topics, zero duplicate slugs across 002+007)
const expandJsonMatches = [...expandTopicsSql.matchAll(/'((?:''|[^'])*)'::jsonb/g)];
let expandBadJson = 0;
for (const [idx, m] of expandJsonMatches.entries()) {
  const raw = m[1].replace(/''/g, "'");
  try {
    JSON.parse(raw);
  } catch (e) {
    expandBadJson++;
    console.error('Bad JSON in 007 #' + idx, e.message);
  }
}
const expandTopicMatches = [...expandTopicsSql.matchAll(/\(\s*'([a-z0-9-]+)',\s*'(?:''|[^'])+',\s*'(technology|education|ethics|work|society|philosophy)',\s*'(easy|medium|hard)'/g)];
const expandByCat = {};
const expandByDiff = {};
for (const m of expandTopicMatches) {
  expandByCat[m[2]] = (expandByCat[m[2]] || 0) + 1;
  expandByDiff[m[3]] = (expandByDiff[m[3]] || 0) + 1;
}
const allTopicSlugs = [
  ...topicMatches.map(m => m[1]),
  ...expandTopicMatches.map(m => m[1]),
];
const uniqueTopicSlugs = new Set(allTopicSlugs);
const expandHasOnConflict = /on conflict \(slug\) do nothing;/i.test(expandTopicsSql);
const expandHasUuidV7 = /uuidv7/i.test(expandTopicsSql.replace(/--.*/g, ''));

console.log('007_expand_topics.sql =>', {
  jsonb_blocks: expandJsonMatches.length,
  bad_json: expandBadJson,
  topics: expandTopicMatches.length,
  total_unique_catalog_slugs: uniqueTopicSlugs.size,
  by_cat: expandByCat,
  by_diff: expandByDiff,
  has_on_conflict: expandHasOnConflict,
  has_uuidv7: expandHasUuidV7,
});

// 3f. Validate 008_topic_translations.sql (90 rows: 45 slugs x 2 Uzbek scripts)
const trJsonMatches = [...translationsSql.matchAll(/'((?:''|[^'])*)'::jsonb/g)];
let trBadJson = 0;
for (const [idx, m] of trJsonMatches.entries()) {
  const raw = m[1].replace(/''/g, "'");
  try {
    JSON.parse(raw);
  } catch (e) {
    trBadJson++;
    console.error('Bad JSON in 008 #' + idx, e.message);
  }
}
const trRows = [...translationsSql.matchAll(/\(\s*'([a-z0-9]+-[a-z0-9-]+)',\s*'(uz-Latn|uz-Cyrl)',\s*'/g)];
const trLatnSlugs = new Set(trRows.filter(m => m[2] === 'uz-Latn').map(m => m[1]));
const trCyrlSlugs = new Set(trRows.filter(m => m[2] === 'uz-Cyrl').map(m => m[1]));
const trHasRls = /alter table public\.topic_translations enable row level security/i.test(translationsSql);
const trHasOnConflict = /on conflict \(topic_id, locale\) do nothing;/i.test(translationsSql);
const trHasUuidV7 = /uuidv7/i.test(translationsSql.replace(/--.*/g, ''));

console.log('008_topic_translations.sql =>', {
  jsonb_blocks: trJsonMatches.length,
  bad_json: trBadJson,
  rows: trRows.length,
  uz_latn_slugs: trLatnSlugs.size,
  uz_cyrl_slugs: trCyrlSlugs.size,
  has_rls: trHasRls,
  has_on_conflict: trHasOnConflict,
  has_uuidv7: trHasUuidV7,
});

// 4. Verify plan(N) in pgTAP test files
const planMatch = testSql.match(/select plan\((\d+)\);/);
const assertions = [...testSql.matchAll(/select (?:is|throws_ok|lives_ok)\(/g)].length;
console.log('001_schema_rls.sql =>', {
  plan: planMatch ? Number(planMatch[1]) : null,
  actual_assertions: assertions,
});

const rpcPlanMatch = rpcTestSql.match(/select plan\((\d+)\);/);
const rpcAssertions = [...rpcTestSql.matchAll(/select (?:is|throws_ok|lives_ok)\(/g)].length;
console.log('002_rpc_and_finalize.sql =>', {
  plan: rpcPlanMatch ? Number(rpcPlanMatch[1]) : null,
  actual_assertions: rpcAssertions,
});

const jobsPlanMatch = jobsTestSql.match(/select plan\((\d+)\);/);
const jobsAssertions = [...jobsTestSql.matchAll(/select (?:is|throws_ok|lives_ok)\(/g)].length;
console.log('003_evaluation_jobs.sql =>', {
  plan: jobsPlanMatch ? Number(jobsPlanMatch[1]) : null,
  actual_assertions: jobsAssertions,
});

const errors = [];
if (enums.length !== 13) errors.push(`Expected 13 enums, got ${enums.length}`);
if (tables.length !== 13) errors.push(`Expected 13 tables, got ${tables.length}`);
if (rls.length !== 13) errors.push(`Expected 13 RLS tables, got ${rls.length}`);
if (policies.length !== 5) errors.push(`Expected 5 RLS policies, got ${policies.length}`);
if (funcs.length !== 4 || searchPaths !== 4) errors.push(`Expected 4 functions with search_path='', got ${funcs.length}/${searchPaths}`);
if (hasUuidV7) errors.push('Found uuidv7 in 001_init.sql');
if (!hasEvidenceDebateIds) errors.push('Missing evidence_debate_ids uuid[] constraint on user_achievements');
if (badJson > 0) errors.push(`Found ${badJson} invalid JSONB blocks`);
if (achMatches.length !== 9) errors.push(`Expected 9 achievements, got ${achMatches.length}`);
if (topicMatches.length !== 15) errors.push(`Expected 15 topics, got ${topicMatches.length}`);
if (rpcFuncs.length !== 3) errors.push(`Expected 3 RPC functions in 003_worker_rpc.sql, got ${rpcFuncs.length}`);
if (rpcSearchPaths !== 3) errors.push(`Expected 3 search_path='' in 003_worker_rpc.sql, got ${rpcSearchPaths}`);
if (rpcRevokes !== 3) errors.push(`Expected 3 revokes in 003_worker_rpc.sql, got ${rpcRevokes}`);
if (rpcGrants !== 3) errors.push(`Expected 3 service_role grants in 003_worker_rpc.sql, got ${rpcGrants}`);
if (rpcHasUuidV7) errors.push('Found uuidv7 in 003_worker_rpc.sql');
if (finFuncs.length !== 1 || finFuncs[0] !== 'finalize_evaluation_atomic') errors.push(`Expected finalize_evaluation_atomic in 004_finalize_evaluation.sql, got ${finFuncs.join(',')}`);
if (finSearchPaths !== 1) errors.push(`Expected 1 search_path='' in 004_finalize_evaluation.sql, got ${finSearchPaths}`);
if (finRevokes !== 1) errors.push(`Expected 1 revoke in 004_finalize_evaluation.sql, got ${finRevokes}`);
if (finGrants !== 1) errors.push(`Expected 1 service_role grant in 004_finalize_evaluation.sql, got ${finGrants}`);
if (finHasUuidV7) errors.push('Found uuidv7 in 004_finalize_evaluation.sql');
if (jobsTables.length !== 1 || jobsTables[0] !== 'evaluation_jobs') errors.push(`Expected evaluation_jobs table in 005_evaluation_jobs.sql, got ${jobsTables.join(',')}`);
if (jobsRls.length !== 1) errors.push(`Expected RLS enabled on evaluation_jobs in 005_evaluation_jobs.sql, got ${jobsRls.length}`);
if (jobsFuncs.length !== 5) errors.push(`Expected 5 RPC functions in 005_evaluation_jobs.sql, got ${jobsFuncs.length}`);
if (jobsSearchPaths !== 5) errors.push(`Expected 5 search_path='' in 005_evaluation_jobs.sql, got ${jobsSearchPaths}`);
if (jobsSecDef !== 5) errors.push(`Expected 5 security definer in 005_evaluation_jobs.sql, got ${jobsSecDef}`);
if (jobsRevokes !== 5) errors.push(`Expected 5 revokes in 005_evaluation_jobs.sql, got ${jobsRevokes}`);
if (jobsGrants !== 5) errors.push(`Expected 5 service_role grants in 005_evaluation_jobs.sql, got ${jobsGrants}`);
if (jobsHasUuidV7) errors.push('Found uuidv7 in 005_evaluation_jobs.sql');
if (ttlFuncs.length !== 1 || ttlFuncs[0] !== 'cleanup_expired_data') errors.push(`Expected cleanup_expired_data in 006_ttl_pruning.sql, got ${ttlFuncs.join(',')}`);
if (ttlSearchPaths !== 1) errors.push(`Expected 1 search_path='' in 006_ttl_pruning.sql, got ${ttlSearchPaths}`);
if (ttlSecDef !== 1) errors.push(`Expected 1 security definer in 006_ttl_pruning.sql, got ${ttlSecDef}`);
if (ttlRevokes !== 1) errors.push(`Expected 1 revoke in 006_ttl_pruning.sql, got ${ttlRevokes}`);
if (ttlGrants !== 1) errors.push(`Expected 1 service_role grant in 006_ttl_pruning.sql, got ${ttlGrants}`);
if (ttlHasUuidV7) errors.push('Found uuidv7 in 006_ttl_pruning.sql');
if (!ttlPrunesUsage || !ttlPrunesCache) errors.push('006_ttl_pruning.sql must prune ai_usage_logs and evaluation_cache');
if (expandBadJson > 0) errors.push(`Found ${expandBadJson} invalid JSONB blocks in 007_expand_topics.sql`);
if (expandTopicMatches.length !== 30) errors.push(`Expected 30 topics in 007_expand_topics.sql, got ${expandTopicMatches.length}`);
if (uniqueTopicSlugs.size !== allTopicSlugs.length || uniqueTopicSlugs.size !== 45) errors.push(`Expected 45 unique topic slugs across 002+007, got ${uniqueTopicSlugs.size}/${allTopicSlugs.length}`);
if (!expandHasOnConflict) errors.push('007_expand_topics.sql must use ON CONFLICT (slug) DO NOTHING');
if (expandHasUuidV7) errors.push('Found uuidv7 in 007_expand_topics.sql');
if (trBadJson > 0) errors.push(`Found ${trBadJson} invalid JSONB blocks in 008_topic_translations.sql`);
if (trRows.length !== 90) errors.push(`Expected 90 translation rows in 008_topic_translations.sql, got ${trRows.length}`);
if (trLatnSlugs.size !== 45) errors.push(`Expected 45 unique uz-Latn slugs in 008, got ${trLatnSlugs.size}`);
if (trCyrlSlugs.size !== 45) errors.push(`Expected 45 unique uz-Cyrl slugs in 008, got ${trCyrlSlugs.size}`);
if (!trHasRls) errors.push('008_topic_translations.sql must enable RLS on public.topic_translations');
if (!trHasOnConflict) errors.push('008_topic_translations.sql must use ON CONFLICT (topic_id, locale) DO NOTHING');
if (trHasUuidV7) errors.push('Found uuidv7 in 008_topic_translations.sql');
if (!planMatch || Number(planMatch[1]) !== assertions) errors.push(`pgTAP 001 plan mismatch: plan(${planMatch?.[1]}) vs ${assertions} assertions`);
if (!rpcPlanMatch || Number(rpcPlanMatch[1]) !== rpcAssertions) errors.push(`pgTAP 002 plan mismatch: plan(${rpcPlanMatch?.[1]}) vs ${rpcAssertions} assertions`);
if (!jobsPlanMatch || Number(jobsPlanMatch[1]) !== jobsAssertions) errors.push(`pgTAP 003 plan mismatch: plan(${jobsPlanMatch?.[1]}) vs ${jobsAssertions} assertions`);

if (errors.length) {
  console.error('VALIDATION FAILED:', errors);
  process.exit(1);
}
console.log('STATIC_VALIDATION_OK');
