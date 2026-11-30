#!/usr/bin/env node
/**
 * Reconciliation verification script: YPT-for-me Supabase vs LifeOS Supabase.
 * Strictly read-only on both projects.
 *
 * Required env vars:
 *   YPT_SUPABASE_URL
 *   YPT_SUPABASE_SERVICE_ROLE_KEY
 *   LIFEOS_SUPABASE_URL
 *   LIFEOS_SUPABASE_SERVICE_ROLE_KEY
 *   LIFEOS_TARGET_USER_ID
 *
 * Optional CLI flags:
 *   --allow-superset   Pass if LifeOS has additional rows created after cutover
 */

import { createClient } from '@supabase/supabase-js';
import {
  assertDistinctSupabaseProjects,
  assertValidUuid,
  compareDatasets,
  loadLifeOsTargetDataset,
  loadYptSourceDataset,
} from './lib.mjs';

function requireEnv(name) {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

async function main() {
  const args = process.argv.slice(2);
  const allowTargetSuperset = args.includes('--allow-superset');

  const yptUrl = requireEnv('YPT_SUPABASE_URL');
  const yptKey = requireEnv('YPT_SUPABASE_SERVICE_ROLE_KEY');
  const lifeOsUrl = requireEnv('LIFEOS_SUPABASE_URL');
  const lifeOsKey = requireEnv('LIFEOS_SUPABASE_SERVICE_ROLE_KEY');
  const targetUserId = assertValidUuid(requireEnv('LIFEOS_TARGET_USER_ID'), 'LIFEOS_TARGET_USER_ID');

  assertDistinctSupabaseProjects(yptUrl, lifeOsUrl);

  const clientOpts = { auth: { autoRefreshToken: false, persistSession: false } };
  const sourceClient = createClient(yptUrl, yptKey, clientOpts);
  const targetClient = createClient(lifeOsUrl, lifeOsKey, clientOpts);

  const [source, target] = await Promise.all([
    loadYptSourceDataset(sourceClient),
    loadLifeOsTargetDataset(targetClient, targetUserId),
  ]);

  const result = compareDatasets(source, target, { allowTargetSuperset });

  console.log('[verify-ypt] Source metrics:', JSON.stringify(result.source_metrics, null, 2));
  console.log('[verify-ypt] Target metrics:', JSON.stringify(result.target_metrics, null, 2));

  if (!result.matched) {
    console.error('[verify-ypt] MISMATCH DETECTED:');
    for (const diff of result.diffs) {
      console.error(`  - ${diff}`);
    }
    process.exit(1);
  }

  console.log(
    `[verify-ypt] OK: All counts, duration_sec sums, timestamps, and UUIDs match${allowTargetSuperset ? ' (superset mode)' : ''}.`
  );
}

main().catch((err) => {
  console.error('[verify-ypt] ERROR:', err instanceof Error ? err.message : err);
  process.exit(1);
});
