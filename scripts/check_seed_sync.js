// =============================================================================
// Project TAFAKKUR — Offline Seed Drift Guard
// Verifies that `worker/src/db/seedData.ts` matches `supabase/migrations/002_seed.sql`
// on topic count, topic slugs, category distribution, and all 9 achievement codes.
// =============================================================================

import fs from 'node:fs';

const seedSql = fs.readFileSync('supabase/migrations/002_seed.sql', 'utf8');
const seedTs = fs.readFileSync('worker/src/db/seedData.ts', 'utf8');

const sqlAchCodes = [
  ...seedSql.matchAll(
    /\(\s*'([a-z_]+)',\s*'(?:''|[^'])+',\s*'(common|rare|very_rare|exceptional|legendary)'/g,
  ),
]
  .map((m) => m[1])
  .sort();

const sqlTopics = [
  ...seedSql.matchAll(
    /\(\s*'([a-z0-9-]+)',\s*'(?:''|[^'])+',\s*'(technology|education|ethics|work|society|philosophy)'/g,
  ),
].map((m) => ({ slug: m[1], category: m[2] }));

const tsAchCodes = [...seedTs.matchAll(/code:\s*'([a-z_]+)'/g)]
  .map((m) => m[1])
  .sort();

const tsTopics = [
  ...seedTs.matchAll(
    /slug:\s*'([a-z0-9-]+)',[\s\S]*?category:\s*'(technology|education|ethics|work|society|philosophy)'/g,
  ),
].map((m) => ({ slug: m[1], category: m[2] }));

function countByCategory(items) {
  const counts = {};
  for (const item of items) {
    counts[item.category] = (counts[item.category] || 0) + 1;
  }
  return counts;
}

const sqlSlugs = sqlTopics.map((t) => t.slug).sort();
const tsSlugs = tsTopics.map((t) => t.slug).sort();
const sqlByCat = countByCategory(sqlTopics);
const tsByCat = countByCategory(tsTopics);

const errors = [];
if (sqlTopics.length !== tsTopics.length) {
  errors.push(
    `Topic count mismatch: 002_seed.sql=${sqlTopics.length}, seedData.ts=${tsTopics.length}`,
  );
}
if (JSON.stringify(sqlSlugs) !== JSON.stringify(tsSlugs)) {
  errors.push(
    `Topic slug mismatch:\n  SQL: ${JSON.stringify(sqlSlugs)}\n  TS:  ${JSON.stringify(tsSlugs)}`,
  );
}
if (JSON.stringify(sqlByCat) !== JSON.stringify(tsByCat)) {
  errors.push(
    `Category distribution mismatch:\n  SQL: ${JSON.stringify(sqlByCat)}\n  TS:  ${JSON.stringify(tsByCat)}`,
  );
}
if (JSON.stringify(sqlAchCodes) !== JSON.stringify(tsAchCodes)) {
  errors.push(
    `Achievement code mismatch:\n  SQL: ${JSON.stringify(sqlAchCodes)}\n  TS:  ${JSON.stringify(tsAchCodes)}`,
  );
}

console.log('Seed Sync Check =>', {
  topics: tsTopics.length,
  achievements: tsAchCodes.length,
  by_cat: tsByCat,
});

if (errors.length > 0) {
  console.error('SEED_SYNC_FAILED:', errors);
  process.exit(1);
}
console.log('SEED_SYNC_OK');
