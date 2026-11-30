#!/usr/bin/env node
/**
 * Idempotent migration script: YPT-for-me Supabase -> LifeOS Supabase.
 *
 * Defaults to DRY-RUN mode (zero writes to target DB).
 * Pass `--execute` to actually insert rows with `ON CONFLICT DO NOTHING` semantics.
 *
 * Run it twice over the life of the cutover:
 *   1. Initial copy of past logs (YPT keeps being used afterwards).
 *   2. Final sync right before switching the iOS Shortcut, with `--update-existing`, so rows
 *      edited or stopped in YPT since step 1 are brought up to date as well.
 * `--execute` refuses to run while a YPT session is still being timed (stop it first).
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
 *   --update-existing                  Update already-migrated rows that changed in YPT
 *                                      (goal_id / project_id / task_id set in LifeOS are kept)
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
  findActiveSessionIds,
  findChangedRowsByTable,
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
  let updateExisting = false;
  let backupOut = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--execute') {
      execute = true;
    } else if (arg === '--update-settings') {
      updateSettings = true;
    } else if (arg === '--update-existing') {
      updateExisting = true;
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

  return { execute, updateSettings, updateExisting, backupOut };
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

async function applyChangedRows(client, table, changedRows, userId) {
  let updated = 0;
  for (const row of changedRows) {
    const { error } = await client
      .from(table)
      .update(row.values)
      .eq('id', row.id)
      .eq('user_id', userId);
    if (error) {
      throw new Error(
        `Failed to update ${table} row ${row.id}: ${error.message} (code=${error.code})`
      );
    }
    updated += 1;
  }
  return updated;
}

async function main() {
  const { execute, updateSettings, updateExisting, backupOut } = parseArgs(process.argv.slice(2));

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

  // A session still being timed in YPT would land in LifeOS as "active" and never get its
  // stop (and would block starting new sessions in LifeOS). Require it to be stopped first.
  const activeSourceIds = findActiveSessionIds(source.sessions);
  if (activeSourceIds.length > 0) {
    const message = `YPT has ${activeSourceIds.length} session(s) still being timed (${activeSourceIds.join(', ')}). Stop it in YPT, then re-run.`;
    if (execute) {
      throw new Error(message);
    }
    console.error(`[migrate-ypt] WARNING: ${message}`);
  }

  // Rows migrated before but edited / stopped in YPT since then. ON CONFLICT DO NOTHING never
  // touches them, so they need --update-existing (final sync before the cutover).
  const changed = findChangedRowsByTable(source, targetBefore);
  const changedCount = changed.categories.length + changed.spots.length + changed.sessions.length;
  if (changedCount > 0) {
    console.log(
      `[migrate-ypt] Already-migrated rows that changed in YPT: categories=${changed.categories.length}, spots=${changed.spots.length}, sessions=${changed.sessions.length}`
    );
    for (const [table, rows] of Object.entries(changed)) {
      for (const row of rows) {
        console.log(`  - ${table} ${row.id}: ${row.fields.join(', ')}`);
      }
    }
    if (execute && !updateExisting) {
      throw new Error(
        'Some migrated rows changed in YPT. Re-run with --update-existing to bring them up to date.'
      );
    }
  }

  const settingsRows = source.settings.slice(0, 1).map((r) => transformSettingsRow(r, targetUserId));
  const categoryRows = source.categories.map((r) => transformCategoryRow(r, targetUserId));
  const spotRows = source.spots.map((r) => transformSpotRow(r, targetUserId));
  const sessionRows = source.sessions.map((r) => transformSessionRow(r, targetUserId));

  if (!execute) {
    console.log(
      `[migrate-ypt] DRY-RUN summary: would migrate settings=${settingsRows.length}, categories=${categoryRows.length}, spots=${spotRows.length}, sessions=${sessionRows.length} (existing IDs are skipped)`
    );
    if (changedCount > 0) {
      console.log(
        `[migrate-ypt] DRY-RUN: ${changedCount} changed row(s) would be updated with --update-existing.`
      );
    }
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

  // Categories and spots first (sessions reference them); within each table insert new rows,
  // then bring changed existing rows up to date.
  const catCount = await upsertIgnoreChunks(targetClient, 'study_categories', categoryRows, 'id');
  console.log(`[migrate-ypt] study_categories processed: ${catCount}`);
  if (updateExisting && changed.categories.length > 0) {
    const n = await applyChangedRows(targetClient, 'study_categories', changed.categories, targetUserId);
    console.log(`[migrate-ypt] study_categories updated: ${n}`);
  }

  const spotCount = await upsertIgnoreChunks(targetClient, 'study_spots', spotRows, 'id');
  console.log(`[migrate-ypt] study_spots processed: ${spotCount}`);
  if (updateExisting && changed.spots.length > 0) {
    const n = await applyChangedRows(targetClient, 'study_spots', changed.spots, targetUserId);
    console.log(`[migrate-ypt] study_spots updated: ${n}`);
  }

  const sessionCount = await upsertIgnoreChunks(targetClient, 'study_sessions', sessionRows, 'id');
  console.log(`[migrate-ypt] study_sessions processed: ${sessionCount}`);
  if (updateExisting && changed.sessions.length > 0) {
    const n = await applyChangedRows(targetClient, 'study_sessions', changed.sessions, targetUserId);
    console.log(`[migrate-ypt] study_sessions updated: ${n}`);
  }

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
