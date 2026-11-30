#!/usr/bin/env node
/**
 * Idempotent migration script: YPT-for-me Supabase -> LifeOS Supabase.
 *
 * Defaults to DRY-RUN mode (zero writes to target DB).
 * Pass `--execute` to actually insert rows with `ON CONFLICT DO NOTHING` semantics.
 *
 * Required env vars:
 *   YPT_SUPABASE_URL
 *   YPT_SUPABASE_SERVICE_ROLE_KEY      (read-only usage; source DB is never modified)
 *   LIFEOS_SUPABASE_URL
 *   LIFEOS_SUPABASE_SERVICE_ROLE_KEY
 *   LIFEOS_TARGET_USER_ID              (UUID of the LifeOS auth.users row)
 *
 * Optional CLI flags:
 *   --execute                          Perform writes (otherwise dry-run)
 *   --backup-out <file.json>           Save raw exported YPT dataset to JSON file
 *   --update-settings                  Overwrite existing study_settings row if present
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  assertDistinctSupabaseProjects,
  assertValidUuid,
  chunkArray,
  compareDatasets,
  computeDatasetMetrics,
  detectMigrationConflicts,
  loadLifeOsTargetDataset,
  loadYptSourceDataset,
  transformCategoryRow,
  transformSessionRow,
  transformSettingsRow,
  transformSpotRow,
} from './lib.mjs';

function parseArgs(argv) {
  let execute = false;
  let updateSettings = false;
  let backupOut = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--execute') {
      execute = true;
    } else if (arg === '--update-settings') {
      updateSettings = true;
    } else if (arg === '--backup-out') {
      backupOut = argv[i + 1] ?? null;
      if (!backupOut) {
        throw new Error('--backup-out requires a file path argument.');
      }
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { execute, updateSettings, backupOut };
}

function requireEnv(name) {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

async function upsertIgnoreChunks(client, table, rows, onConflict = 'id') {
  let processed = 0;
  for (const chunk of chunkArray(rows)) {
    const { error } = await client
      .from(table)
      .upsert(chunk, { onConflict, ignoreDuplicates: true });
    if (error) {
      throw new Error(`Failed to upsert into ${table}: ${error.message} (code=${error.code})`);
    }
    processed += chunk.length;
  }
  return processed;
}

async function main() {
  const { execute, updateSettings, backupOut } = parseArgs(process.argv.slice(2));

  const yptUrl = requireEnv('YPT_SUPABASE_URL');
  const yptKey = requireEnv('YPT_SUPABASE_SERVICE_ROLE_KEY');
  const lifeOsUrl = requireEnv('LIFEOS_SUPABASE_URL');
  const lifeOsKey = requireEnv('LIFEOS_SUPABASE_SERVICE_ROLE_KEY');
  const targetUserId = assertValidUuid(requireEnv('LIFEOS_TARGET_USER_ID'), 'LIFEOS_TARGET_USER_ID');

  assertDistinctSupabaseProjects(yptUrl, lifeOsUrl);

  const clientOpts = { auth: { autoRefreshToken: false, persistSession: false } };
  const sourceClient = createClient(yptUrl, yptKey, clientOpts);
  const targetClient = createClient(lifeOsUrl, lifeOsKey, clientOpts);

  console.log(`[migrate-ypt] Mode: ${execute ? 'EXECUTE (writes enabled)' : 'DRY-RUN (no writes)'}`);
  console.log(`[migrate-ypt] Target user_id: ${targetUserId}`);
  console.log('[migrate-ypt] Loading source dataset from YPT-for-me (read-only)...');

  const source = await loadYptSourceDataset(sourceClient);
  const sourceMetrics = computeDatasetMetrics(source);
  console.log('[migrate-ypt] Source metrics:', JSON.stringify(sourceMetrics, null, 2));

  if (backupOut) {
    const resolvedPath = path.resolve(backupOut);
    await mkdir(path.dirname(resolvedPath), { recursive: true });
    await writeFile(
      resolvedPath,
      JSON.stringify(
        {
          exported_at: new Date().toISOString(),
          source_url: yptUrl,
          metrics: sourceMetrics,
          data: source,
        },
        null,
        2
      ),
      'utf8'
    );
    console.log(`[migrate-ypt] Saved JSON backup to ${resolvedPath}`);
  }

  console.log('[migrate-ypt] Loading current target dataset from LifeOS...');
  const targetBefore = await loadLifeOsTargetDataset(targetClient, targetUserId);
  const targetBeforeMetrics = computeDatasetMetrics(targetBefore);
  console.log('[migrate-ypt] Target metrics (before):', JSON.stringify(targetBeforeMetrics, null, 2));

  const conflicts = detectMigrationConflicts(source, targetBefore);
  if (conflicts.length > 0) {
    console.error('[migrate-ypt] Potential conflicts detected:');
    for (const c of conflicts) {
      console.error(`  - ${c}`);
    }
    if (execute) {
      throw new Error('Aborting execution due to conflicts. Resolve them before running --execute.');
    }
  }

  const settingsRows = source.settings.slice(0, 1).map((r) => transformSettingsRow(r, targetUserId));
  const categoryRows = source.categories.map((r) => transformCategoryRow(r, targetUserId));
  const spotRows = source.spots.map((r) => transformSpotRow(r, targetUserId));
  const sessionRows = source.sessions.map((r) => transformSessionRow(r, targetUserId));

  if (!execute) {
    console.log(
      `[migrate-ypt] DRY-RUN summary: would migrate settings=${settingsRows.length}, categories=${categoryRows.length}, spots=${spotRows.length}, sessions=${sessionRows.length}`
    );
    console.log('[migrate-ypt] Re-run with --execute to apply.');
    return;
  }

  // Insert in FK dependency order: study_settings -> study_categories -> study_spots -> study_sessions
  if (settingsRows.length > 0) {
    const { error } = await targetClient
      .from('study_settings')
      .upsert(settingsRows[0], {
        onConflict: 'user_id',
        ignoreDuplicates: !updateSettings,
      });
    if (error) {
      throw new Error(`Failed to upsert study_settings: ${error.message}`);
    }
    console.log(
      `[migrate-ypt] study_settings upserted (${updateSettings ? 'overwrite enabled' : 'ignoreDuplicates'}).`
    );
  }

  const catCount = await upsertIgnoreChunks(targetClient, 'study_categories', categoryRows, 'id');
  console.log(`[migrate-ypt] study_categories processed: ${catCount}`);

  const spotCount = await upsertIgnoreChunks(targetClient, 'study_spots', spotRows, 'id');
  console.log(`[migrate-ypt] study_spots processed: ${spotCount}`);

  const sessionCount = await upsertIgnoreChunks(targetClient, 'study_sessions', sessionRows, 'id');
  console.log(`[migrate-ypt] study_sessions processed: ${sessionCount}`);

  console.log('[migrate-ypt] Running post-migration verification...');
  const targetAfter = await loadLifeOsTargetDataset(targetClient, targetUserId);
  const comparison = compareDatasets(source, targetAfter);
  console.log('[migrate-ypt] Target metrics (after):', JSON.stringify(comparison.target_metrics, null, 2));

  if (!comparison.matched) {
    console.error('[migrate-ypt] Verification found differences:');
    for (const diff of comparison.diffs) {
      console.error(`  - ${diff}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log('[migrate-ypt] SUCCESS: Source and target datasets match completely.');
}

main().catch((err) => {
  console.error('[migrate-ypt] ERROR:', err instanceof Error ? err.message : err);
  process.exit(1);
});
