import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createAdminClient: vi.fn(),
  listPeriods: vi.fn(),
  updatePeriod: vi.fn(),
  deletePeriod: vi.fn(),
  listGoals: vi.fn(),
  getNonGoalById: vi.fn(),
  deleteProject: vi.fn(),
  listTasks: vi.fn(),
  getTaskById: vi.fn(),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  listEvents: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));

// Keep the real input validation of each service; only replace the database calls.
vi.mock('@/lib/planning/periods-service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/planning/periods-service')>()),
  listPeriods: mocks.listPeriods,
  updatePeriod: mocks.updatePeriod,
  deletePeriod: mocks.deletePeriod,
}));
vi.mock('@/lib/planning/goals-service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/planning/goals-service')>()),
  listGoals: mocks.listGoals,
}));
vi.mock('@/lib/planning/non-goals-service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/planning/non-goals-service')>()),
  getNonGoalById: mocks.getNonGoalById,
}));
vi.mock('@/lib/planning/projects-service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/planning/projects-service')>()),
  deleteProject: mocks.deleteProject,
}));
vi.mock('@/lib/planning/tasks-service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/planning/tasks-service')>()),
  listTasks: mocks.listTasks,
  getTaskById: mocks.getTaskById,
  createTask: mocks.createTask,
  updateTask: mocks.updateTask,
  deleteTask: mocks.deleteTask,
}));
vi.mock('@/lib/planning/events-service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/planning/events-service')>()),
  listEvents: mocks.listEvents,
}));

import { createPlanningToolsHandler } from '../planning';
import type { McpToolResult } from '../../protocol';

const CLIENT = { marker: 'admin-client' };
const USER = 'user-1';
const TOKEN = 'token-1';
const TASK_ID = '11111111-1111-4111-8111-111111111111';
const PERIOD_ID = '22222222-2222-4222-8222-222222222222';
const PROJECT_ID = '33333333-3333-4333-8333-333333333333';

const TASK = {
  id: TASK_ID,
  period_id: PERIOD_ID,
  project_id: null,
  goal_id: null,
  title: 'Write slides',
  deadline: null,
  priority: null,
  notes: null,
  status: 'todo',
};

function handler(scopes: string[] = ['*']) {
  return createPlanningToolsHandler({ userId: USER, tokenId: TOKEN, scopes });
}

function parse(result: McpToolResult | null) {
  expect(result).not.toBeNull();
  expect(result!.content).toHaveLength(1);
  expect(result!.content[0].type).toBe('text');
  return { isError: result!.isError === true, body: JSON.parse(result!.content[0].text) };
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.createAdminClient.mockReturnValue(CLIENT);
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('tools/list scope filtering', () => {
  async function names(scopes: string[]) {
    return (await handler(scopes).listTools()).map((t) => t.name);
  }

  it('returns all 30 tools for *', async () => {
    expect(await names(['*'])).toHaveLength(30);
  });

  it('returns only the 12 list / get tools for planning:read', async () => {
    const result = await names(['planning:read']);
    expect(result).toHaveLength(12);
    expect(result.every((n) => n.startsWith('list_') || n.startsWith('get_'))).toBe(true);
  });

  it('returns only create_task / update_task for tasks:write (write does not include read)', async () => {
    expect(await names(['tasks:write'])).toEqual(['create_task', 'update_task']);
  });

  it('combines summary and per-table scopes', async () => {
    expect(await names(['planning:delete', 'goals:read'])).toEqual([
      'delete_period',
      'list_goals',
      'get_goal',
      'delete_goal',
      'delete_non_goal',
      'delete_project',
      'delete_task',
      'delete_event',
    ]);
  });

  it('returns no tools for a token without planning scopes', async () => {
    expect(await names(['study:write', 'study:read'])).toEqual([]);
    expect(await names([])).toEqual([]);
  });

  it('exposes only MCP fields', async () => {
    const [first] = await handler().listTools();
    expect(Object.keys(first).sort()).toEqual(['annotations', 'description', 'inputSchema', 'name']);
  });
});

describe('tools/call authorization', () => {
  it('returns null for unknown tool names, including prototype keys', async () => {
    for (const name of ['drop_database', 'toString', 'constructor', '__proto__']) {
      expect(await handler().callTool(name, {})).toBeNull();
    }
  });

  it('returns a Forbidden isError result without the scope and never calls the service', async () => {
    const result = parse(await handler(['tasks:read']).callTool('delete_task', { id: TASK_ID }));

    expect(result).toEqual({ isError: true, body: { error: 'Forbidden' } });
    expect(mocks.deleteTask).not.toHaveBeenCalled();
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it('does not reveal granted or missing scopes in the Forbidden body', async () => {
    const result = await handler(['study:write']).callTool('list_tasks', {});

    expect(result!.content[0].text).toBe('{"error":"Forbidden"}');
  });
});

describe('list tools', () => {
  it('passes string filters through the service validation and returns {"tasks": [...]}', async () => {
    mocks.listTasks.mockResolvedValue({ ok: true, tasks: [TASK] });

    const result = parse(
      await handler().callTool('list_tasks', { status: 'todo,in-progress', period_id: PERIOD_ID })
    );

    expect(result).toEqual({ isError: false, body: { tasks: [TASK] } });
    expect(mocks.listTasks).toHaveBeenCalledWith(CLIENT, USER, {
      period_id: PERIOD_ID,
      statuses: ['todo', 'in-progress'],
    });
  });

  it.each([
    ['array', ['todo']],
    ['number', 1],
    ['null', null],
    ['boolean', true],
  ])('rejects a %s filter value with 400 before calling the service', async (_label, value) => {
    const result = parse(await handler().callTool('list_tasks', { status: value }));

    expect(result).toEqual({
      isError: true,
      body: { error: 'Bad Request', details: [{ field: 'status', message: 'status must be a string' }] },
    });
    expect(mocks.listTasks).not.toHaveBeenCalled();
  });

  it('rejects unknown filters (service validation)', async () => {
    const result = parse(await handler().callTool('list_tasks', { owner: 'x' }));

    expect(result.isError).toBe(true);
    expect(result.body.error).toBe('Bad Request');
    expect(result.body.details[0].field).toBe('owner');
    expect(mocks.listTasks).not.toHaveBeenCalled();
  });

  it('list_periods accepts {} and rejects any argument', async () => {
    mocks.listPeriods.mockResolvedValue({ ok: true, periods: [] });

    expect(parse(await handler().callTool('list_periods', {}))).toEqual({
      isError: false,
      body: { periods: [] },
    });
    expect(mocks.listPeriods).toHaveBeenCalledWith(CLIENT, USER);

    const bad = parse(await handler().callTool('list_periods', { period_id: PERIOD_ID }));
    expect(bad.isError).toBe(true);
    expect(bad.body.error).toBe('Bad Request');
  });

  it('list_events rejects from > to with 400', async () => {
    const result = parse(await handler().callTool('list_events', { from: '2026-12-10', to: '2026-12-01' }));

    expect(result.isError).toBe(true);
    expect(result.body.error).toBe('Bad Request');
    expect(mocks.listEvents).not.toHaveBeenCalled();
  });

  it('maps a goals-style { status: 500 } failure to a fixed 500 body', async () => {
    mocks.listGoals.mockResolvedValue({ ok: false, status: 500 });

    expect(parse(await handler().callTool('list_goals', {}))).toEqual({
      isError: true,
      body: { error: 'Internal Server Error' },
    });
  });
});

describe('get tools', () => {
  it('returns {"task": {...}}', async () => {
    mocks.getTaskById.mockResolvedValue({ ok: true, task: TASK });

    expect(parse(await handler().callTool('get_task', { id: TASK_ID }))).toEqual({
      isError: false,
      body: { task: TASK },
    });
    expect(mocks.getTaskById).toHaveBeenCalledWith(CLIENT, USER, TASK_ID);
  });

  it('requires id (400)', async () => {
    expect(parse(await handler().callTool('get_task', {}))).toEqual({
      isError: true,
      body: { error: 'Bad Request', details: [{ field: 'id', message: 'id is required' }] },
    });
  });

  it.each([['not-a-uuid'], [123], [null]])('returns 404 for id %s without querying', async (id) => {
    expect(parse(await handler().callTool('get_task', { id }))).toEqual({
      isError: true,
      body: { error: 'Not Found' },
    });
    expect(mocks.getTaskById).not.toHaveBeenCalled();
  });

  it('rejects unknown arguments (400)', async () => {
    const result = parse(await handler().callTool('get_task', { id: TASK_ID, user_id: USER }));

    expect(result).toEqual({
      isError: true,
      body: { error: 'Bad Request', details: [{ field: 'user_id', message: 'Unknown field' }] },
    });
    expect(mocks.getTaskById).not.toHaveBeenCalled();
  });

  it('maps not_found shapes to 404 (kind and non-goals ok:true status)', async () => {
    mocks.getTaskById.mockResolvedValue({ ok: false, kind: 'not_found' });
    mocks.getNonGoalById.mockResolvedValue({ ok: true, status: 'not_found' });

    expect(parse(await handler().callTool('get_task', { id: TASK_ID })).body).toEqual({ error: 'Not Found' });
    expect(parse(await handler().callTool('get_non_goal', { id: TASK_ID })).body).toEqual({
      error: 'Not Found',
    });
  });

  it('renames the non-goal success key to non_goal', async () => {
    mocks.getNonGoalById.mockResolvedValue({ ok: true, status: 'found', nonGoal: { id: TASK_ID } });

    expect(parse(await handler().callTool('get_non_goal', { id: TASK_ID })).body).toEqual({
      non_goal: { id: TASK_ID },
    });
  });
});

describe('create tools', () => {
  it('validates with the service and creates with status defaulting to todo', async () => {
    mocks.createTask.mockResolvedValue({ ok: true, task: TASK });

    const result = parse(await handler().callTool('create_task', { period_id: PERIOD_ID, title: '  Write slides ' }));

    expect(result).toEqual({ isError: false, body: { task: TASK } });
    expect(mocks.createTask).toHaveBeenCalledWith(
      CLIENT,
      USER,
      expect.objectContaining({ period_id: PERIOD_ID, title: 'Write slides', status: 'todo' })
    );
  });

  it('rejects unknown fields and id / user_id (400)', async () => {
    const result = parse(
      await handler().callTool('create_task', { period_id: PERIOD_ID, title: 'x', user_id: 'someone' })
    );

    expect(result.isError).toBe(true);
    expect(result.body.details).toContainEqual({ field: 'user_id', message: 'Unknown field' });
    expect(mocks.createTask).not.toHaveBeenCalled();
  });

  it('passes through a 400 from the reference ownership check', async () => {
    mocks.createTask.mockResolvedValue({
      ok: false,
      kind: 'bad_request',
      details: [{ field: 'period_id', message: 'Referenced period_id does not exist' }],
    });

    expect(parse(await handler().callTool('create_task', { period_id: PERIOD_ID, title: 'x' }))).toEqual({
      isError: true,
      body: {
        error: 'Bad Request',
        details: [{ field: 'period_id', message: 'Referenced period_id does not exist' }],
      },
    });
  });
});

describe('update tools', () => {
  it('sends only the fields other than id', async () => {
    mocks.updateTask.mockResolvedValue({ ok: true, task: { ...TASK, title: 'New' } });

    const result = parse(await handler().callTool('update_task', { id: TASK_ID, title: 'New' }));

    expect(result.isError).toBe(false);
    expect(mocks.updateTask).toHaveBeenCalledWith(CLIENT, USER, TASK_ID, { title: 'New' });
  });

  it('rejects an update with no fields (empty PATCH) with 400', async () => {
    const result = parse(await handler().callTool('update_task', { id: TASK_ID }));

    expect(result.isError).toBe(true);
    expect(result.body.error).toBe('Bad Request');
    expect(mocks.updateTask).not.toHaveBeenCalled();
  });

  it('returns 404 for a non-uuid id', async () => {
    expect(parse(await handler().callTool('update_task', { id: 'x', title: 'New' })).body).toEqual({
      error: 'Not Found',
    });
  });

  it('maps a period validation failure (start after end) to 400', async () => {
    mocks.updatePeriod.mockResolvedValue({
      ok: false,
      kind: 'validation',
      details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
    });

    const result = parse(await handler().callTool('update_period', { id: PERIOD_ID, end_date: '2020-01-01' }));

    expect(result).toEqual({
      isError: true,
      body: {
        error: 'Bad Request',
        details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
      },
    });
  });
});

describe('delete tools', () => {
  it('passes the token id to the archive-then-delete service', async () => {
    mocks.deleteTask.mockResolvedValue({ ok: true, deleted: { id: TASK_ID, archive_id: 'arc-1' } });

    expect(parse(await handler().callTool('delete_task', { id: TASK_ID }))).toEqual({
      isError: false,
      body: { deleted: { id: TASK_ID, archive_id: 'arc-1' } },
    });
    expect(mocks.deleteTask).toHaveBeenCalledWith(CLIENT, USER, TASK_ID, TOKEN);
  });

  it('calls deleteProject with its (supabase, userId, tokenId, id) argument order', async () => {
    mocks.deleteProject.mockResolvedValue({ ok: true, deleted: { id: PROJECT_ID, archive_id: 'arc-2' } });

    await handler().callTool('delete_project', { id: PROJECT_ID });

    expect(mocks.deleteProject).toHaveBeenCalledWith(CLIENT, USER, TOKEN, PROJECT_ID);
  });

  it('returns 409 with child counts when a period still has children', async () => {
    const children = { goals: 1, non_goals: 0, projects: 3, tasks: 5 };
    mocks.deletePeriod.mockResolvedValue({ ok: false, kind: 'conflict', children });

    expect(parse(await handler().callTool('delete_period', { id: PERIOD_ID }))).toEqual({
      isError: true,
      body: { error: 'Conflict', children },
    });
  });

  it('returns 409 without children when the service gives none', async () => {
    mocks.deletePeriod.mockResolvedValue({ ok: false, kind: 'conflict' });

    expect(parse(await handler().callTool('delete_period', { id: PERIOD_ID })).body).toEqual({
      error: 'Conflict',
    });
  });

  it('rejects extra arguments on delete (400)', async () => {
    const result = parse(await handler().callTool('delete_task', { id: TASK_ID, force: true }));

    expect(result.isError).toBe(true);
    expect(result.body.details).toEqual([{ field: 'force', message: 'Unknown field' }]);
    expect(mocks.deleteTask).not.toHaveBeenCalled();
  });
});

describe('internal errors', () => {
  it('returns a fixed 500 and logs only the error type when the service throws', async () => {
    mocks.listTasks.mockRejectedValue(new Error('relation "tasks" permission denied lifeos_secret'));

    const result = parse(await handler().callTool('list_tasks', {}));

    expect(result).toEqual({ isError: true, body: { error: 'Internal Server Error' } });
    const logged = JSON.stringify(consoleError.mock.calls);
    expect(logged).not.toMatch(/relation|permission|lifeos_secret/);
    expect(logged).toContain('Error');
  });

  it('returns a fixed 500 when the admin client cannot be created', async () => {
    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY');
    });

    const result = await handler().callTool('list_tasks', {});

    expect(result!.content[0].text).toBe('{"error":"Internal Server Error"}');
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/SUPABASE/);
  });

  it('uses the injected client provider when given', async () => {
    const custom = { marker: 'custom' };
    mocks.listTasks.mockResolvedValue({ ok: true, tasks: [] });

    await createPlanningToolsHandler(
      { userId: USER, tokenId: null, scopes: ['*'] },
      { getSupabase: () => custom as never }
    ).callTool('list_tasks', {});

    expect(mocks.listTasks).toHaveBeenCalledWith(custom, USER, {});
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });
});
