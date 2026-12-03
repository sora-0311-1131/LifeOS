#!/usr/bin/env node
/**
 * Verifies GET /api/muse/tasks against a running LifeOS (local `next dev` or production).
 * Spec: docs/muse/tasks-api.md / procedure: docs/muse/workflow.md Step 6
 *
 * Usage:
 *   read -rs MUSE_TASKS_TOKEN && export MUSE_TASKS_TOKEN     # token with tasks:read only
 *   read -rs MUSE_STUDY_TOKEN && export MUSE_STUDY_TOKEN     # optional: token with study:write only
 *   node scripts/muse/verify-tasks-api.mjs [BASE_URL]        # default: http://localhost:3000
 *
 * Never prints token values or task titles: only status codes, headers, counts and PASS / FAIL.
 * Exits with 1 if any check fails.
 */

const baseUrl = (process.argv[2] ?? 'http://localhost:3000').replace(/\/+$/, '');
const url = `${baseUrl}/api/muse/tasks`;
const tasksToken = process.env.MUSE_TASKS_TOKEN ?? '';
const studyToken = process.env.MUSE_STUDY_TOKEN ?? '';

const TASK_KEYS = [
  'deadline',
  'estimated_minutes',
  'goal',
  'id',
  'period',
  'priority',
  'project',
  'status',
  'title',
].join(',');
const PRIORITY_RANK = new Map([
  ['P0', 0],
  ['P1', 1],
  ['P2', 2],
]);

let failures = 0;

function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
}

function skip(label, reason) {
  console.log(`SKIP  ${label}  (${reason})`);
}

async function call(method, token) {
  const headers = token === undefined ? {} : { Authorization: `Bearer ${token}` };
  const res = await fetch(url, { method, headers, redirect: 'manual' });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // keep null
  }
  return {
    status: res.status,
    cacheControl: res.headers.get('cache-control'),
    allow: res.headers.get('allow'),
    text,
    json,
  };
}

function checkError(label, res, status, error) {
  check(`${label} -> ${status}`, res.status === status, `got ${res.status}`);
  check(`${label}: body is exactly {"error":"${error}"}`, res.text === JSON.stringify({ error }));
  check(`${label}: Cache-Control: no-store`, res.cacheControl === 'no-store', `got ${res.cacheControl}`);
}

function compareTasks(a, b) {
  if (a.deadline !== b.deadline) {
    if (a.deadline === null) return 1;
    if (b.deadline === null) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }
  const pa = PRIORITY_RANK.get(a.priority) ?? Infinity;
  const pb = PRIORITY_RANK.get(b.priority) ?? Infinity;
  if (pa !== pb) return pa < pb ? -1 : 1;
  return 0; // title / id tie-breaks are covered by unit tests
}

function countBy(items, key) {
  const counts = {};
  for (const item of items) {
    const value = String(item[key]);
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return JSON.stringify(counts);
}

async function main() {
  console.log(`Target: ${url}`);
  console.log(`tasks:read token: ${tasksToken ? 'set' : 'NOT SET'} / study:write token: ${studyToken ? 'set' : 'not set'}`);
  console.log('');

  checkError('No Authorization header', await call('GET'), 401, 'Unauthorized');
  checkError('Wrong token', await call('GET', 'lifeos_this_is_not_a_valid_token'), 401, 'Unauthorized');

  if (studyToken) {
    checkError('study:write token (no tasks:read)', await call('GET', studyToken), 403, 'Forbidden');
  } else {
    skip('study:write token -> 403', 'MUSE_STUDY_TOKEN not set');
  }

  if (!tasksToken) {
    skip('tasks:read token -> 200', 'MUSE_TASKS_TOKEN not set');
    skip('POST -> 405 (with tasks:read token)', 'MUSE_TASKS_TOKEN not set');
  } else {
    const res = await call('GET', tasksToken);
    check('tasks:read token -> 200', res.status === 200, `got ${res.status}`);
    check('tasks:read token: Cache-Control: no-store', res.cacheControl === 'no-store', `got ${res.cacheControl}`);

    const tasks = res.json && Array.isArray(res.json.tasks) ? res.json.tasks : null;
    check('Body is { "tasks": [...] } and nothing else', tasks !== null && Object.keys(res.json).join() === 'tasks');

    if (tasks) {
      console.log(`      ${tasks.length} open tasks / status ${countBy(tasks, 'status')} / priority ${countBy(tasks, 'priority')}`);
      check('No task has status "done"', tasks.every((t) => t.status !== 'done'));
      check('Every task has exactly the spec keys (no notes, no user_id)', tasks.every((t) => Object.keys(t).sort().join(',') === TASK_KEYS));
      check('estimated_minutes is always null', tasks.every((t) => t.estimated_minutes === null));
      check('deadline is YYYY-MM-DD or null', tasks.every((t) => t.deadline === null || /^\d{4}-\d{2}-\d{2}$/.test(t.deadline)));
      check('project / goal are { id, title } or null', tasks.every((t) => ['project', 'goal'].every((k) => t[k] === null || Object.keys(t[k]).sort().join() === 'id,title')));
      check('period is { id, name, start_date, end_date }', tasks.every((t) => t.period !== null && Object.keys(t.period).sort().join() === 'end_date,id,name,start_date'));
      check('Sorted by deadline (null last), then priority', tasks.every((t, i) => i === 0 || compareTasks(tasks[i - 1], t) <= 0));
      check('Response text contains no "user_id" or "notes"', !/"user_id"|"notes"/.test(res.text));
    }

    const post = await call('POST', tasksToken);
    check('POST -> 405', post.status === 405, `got ${post.status}`);
    check('POST: Allow: GET', post.allow === 'GET', `got ${post.allow}`);
    check('POST: Cache-Control: no-store', post.cacheControl === 'no-store', `got ${post.cacheControl}`);
  }

  console.log('');
  console.log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main().catch((err) => {
  console.error(`Could not reach ${url}: ${err instanceof Error ? err.name : 'error'}`);
  process.exitCode = 1;
});
