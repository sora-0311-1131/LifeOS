import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import {
  MUSE_TASK_SELECT,
  compareMuseTasks,
  listOpenTasks,
  toMuseTask,
  type MuseTask,
} from '../tasks-service';

const USER = 'user-1';
const OTHER = 'user-2';

interface Call {
  method: string;
  args: unknown[];
}

/** Minimal fake of the Supabase query builder that records every call. */
function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: Call[] = [];
  const builder = {
    select: (...args: unknown[]) => {
      calls.push({ method: 'select', args });
      return builder;
    },
    eq: (...args: unknown[]) => {
      calls.push({ method: 'eq', args });
      return builder;
    },
    neq: (...args: unknown[]) => {
      calls.push({ method: 'neq', args });
      return builder;
    },
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  const client = {
    from: (table: string) => {
      calls.push({ method: 'from', args: [table] });
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const period = {
  id: 'period-1',
  name: '2026 Winter',
  start_date: '2026-11-25',
  end_date: '2026-12-31',
  user_id: USER,
};

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'task-1',
    title: 'Task',
    status: 'todo',
    deadline: null,
    priority: null,
    project: null,
    goal: null,
    period,
    ...overrides,
  };
}

function task(overrides: Partial<MuseTask> = {}): MuseTask {
  return {
    id: 'task-1',
    title: 'Task',
    status: 'todo',
    deadline: null,
    priority: null,
    estimated_minutes: null,
    project: null,
    goal: null,
    period: { id: 'period-1', name: '2026 Winter', start_date: '2026-11-25', end_date: '2026-12-31' },
    ...overrides,
  };
}

describe('listOpenTasks query', () => {
  it('reads tasks, always filters by user_id and excludes done', async () => {
    const { client, calls } = fakeClient({ data: [], error: null });

    await listOpenTasks(client, USER);

    expect(calls).toContainEqual({ method: 'from', args: ['tasks'] });
    expect(calls).toContainEqual({ method: 'eq', args: ['user_id', USER] });
    expect(calls).toContainEqual({ method: 'neq', args: ['status', 'done'] });
  });

  it('selects only the spec columns (no notes) and owner columns for embeds', async () => {
    const { client, calls } = fakeClient({ data: [], error: null });

    await listOpenTasks(client, USER);

    expect(calls).toContainEqual({ method: 'select', args: [MUSE_TASK_SELECT] });
    expect(MUSE_TASK_SELECT).not.toMatch(/notes/);
    expect(MUSE_TASK_SELECT).not.toMatch(/\*/);
    expect(MUSE_TASK_SELECT).toMatch(/project:projects\(id, title, user_id\)/);
    expect(MUSE_TASK_SELECT).toMatch(/goal:goals\(id, title, user_id\)/);
    expect(MUSE_TASK_SELECT).toMatch(/period:periods\(id, name, start_date, end_date, user_id\)/);
  });

  it('does not query at all without a user id', async () => {
    const { client, calls } = fakeClient({ data: [], error: null });

    expect(await listOpenTasks(client, '')).toEqual({ ok: false });
    expect(calls).toEqual([]);
  });

  it('returns an empty list when the user has no open tasks', async () => {
    const { client } = fakeClient({ data: [], error: null });

    expect(await listOpenTasks(client, USER)).toEqual({ ok: true, tasks: [] });
  });
});

describe('listOpenTasks errors', () => {
  it('returns { ok: false } without any database detail on error', async () => {
    const { client } = fakeClient({
      data: null,
      error: { message: 'relation "tasks" does not exist', code: '42P01', details: 'select ...' },
    });

    const result = await listOpenTasks(client, USER);

    expect(result).toEqual({ ok: false });
    expect(JSON.stringify(result)).not.toMatch(/relation|42P01|select/);
  });

  it('returns { ok: false } when data is not an array', async () => {
    const { client } = fakeClient({ data: null, error: null });

    expect(await listOpenTasks(client, USER)).toEqual({ ok: false });
  });
});

describe('listOpenTasks results', () => {
  it('shapes rows into the response format with estimated_minutes = null', async () => {
    const { client } = fakeClient({
      data: [
        row({
          id: 'task-a',
          title: 'Write slides',
          status: 'in-progress',
          deadline: '2026-12-05',
          priority: 'P0',
          notes: 'secret notes',
          project: { id: 'proj-1', title: 'LT', user_id: USER },
          goal: { id: 'goal-1', title: 'Talk', user_id: USER },
        }),
      ],
      error: null,
    });

    const result = await listOpenTasks(client, USER);

    expect(result).toEqual({
      ok: true,
      tasks: [
        {
          id: 'task-a',
          title: 'Write slides',
          status: 'in-progress',
          deadline: '2026-12-05',
          priority: 'P0',
          estimated_minutes: null,
          project: { id: 'proj-1', title: 'LT' },
          goal: { id: 'goal-1', title: 'Talk' },
          period: {
            id: 'period-1',
            name: '2026 Winter',
            start_date: '2026-11-25',
            end_date: '2026-12-31',
          },
        },
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(/notes|user_id/);
  });

  it('returns null for a task without project or goal', async () => {
    const { client } = fakeClient({ data: [row()], error: null });

    const result = await listOpenTasks(client, USER);

    expect(result.ok && result.tasks[0]).toMatchObject({ project: null, goal: null });
  });

  it('keeps pending tasks (only done is excluded)', async () => {
    const { client } = fakeClient({
      data: [row({ id: 'a', status: 'pending' }), row({ id: 'b', status: 'todo' })],
      error: null,
    });

    const result = await listOpenTasks(client, USER);

    expect(result.ok && result.tasks.map((t) => t.status).sort()).toEqual(['pending', 'todo']);
  });

  it('drops a done row even if the database filter were bypassed', async () => {
    const { client } = fakeClient({
      data: [row({ id: 'a', status: 'done' }), row({ id: 'b', status: 'todo' })],
      error: null,
    });

    const result = await listOpenTasks(client, USER);

    expect(result.ok && result.tasks.map((t) => t.id)).toEqual(['b']);
  });

  it("hides embedded rows owned by another user", async () => {
    const { client } = fakeClient({
      data: [
        row({
          project: { id: 'proj-x', title: 'Other project', user_id: OTHER },
          goal: { id: 'goal-x', title: 'Other goal', user_id: OTHER },
          period: { ...period, id: 'period-x', name: 'Other period', user_id: OTHER },
        }),
      ],
      error: null,
    });

    const result = await listOpenTasks(client, USER);

    expect(result.ok && result.tasks[0]).toMatchObject({ project: null, goal: null, period: null });
    expect(JSON.stringify(result)).not.toMatch(/Other/);
  });

  it('sorts by deadline, then priority, then title', async () => {
    const { client } = fakeClient({
      data: [
        row({ id: 'no-deadline', title: 'A', deadline: null, priority: 'P0' }),
        row({ id: 'late', title: 'A', deadline: '2026-12-20', priority: 'P0' }),
        row({ id: 'soon-p2', title: 'A', deadline: '2026-12-05', priority: 'P2' }),
        row({ id: 'soon-p0-b', title: 'B', deadline: '2026-12-05', priority: 'P0' }),
        row({ id: 'soon-p0-a', title: 'A', deadline: '2026-12-05', priority: 'P0' }),
        row({ id: 'soon-null', title: 'A', deadline: '2026-12-05', priority: null }),
      ],
      error: null,
    });

    const result = await listOpenTasks(client, USER);

    expect(result.ok && result.tasks.map((t) => t.id)).toEqual([
      'soon-p0-a',
      'soon-p0-b',
      'soon-p2',
      'soon-null',
      'late',
      'no-deadline',
    ]);
  });
});

describe('toMuseTask', () => {
  it('accepts an embed returned as a one-element array', () => {
    const result = toMuseTask(
      row({ project: [{ id: 'proj-1', title: 'LT', user_id: USER }] }),
      USER
    );

    expect(result?.project).toEqual({ id: 'proj-1', title: 'LT' });
  });

  it('skips a row without an id', () => {
    expect(toMuseTask(row({ id: null }), USER)).toBeNull();
  });
});

describe('compareMuseTasks', () => {
  it('puts an unknown priority value after P2, like null', () => {
    const sorted = [
      task({ id: 'x', priority: 'urgent' }),
      task({ id: 'p2', priority: 'P2' }),
    ].sort(compareMuseTasks);

    expect(sorted.map((t) => t.id)).toEqual(['p2', 'x']);
  });

  it.each(['toString', 'constructor', '__proto__', 'hasOwnProperty'])(
    'treats an Object.prototype name (%s) as an unknown priority',
    (name) => {
      const sorted = [
        task({ id: 'x', priority: name }),
        task({ id: 'p2', priority: 'P2' }),
        task({ id: 'none', priority: null }),
      ].sort(compareMuseTasks);

      expect(sorted.map((t) => t.id)).toEqual(['p2', 'none', 'x']);
    }
  );

  it('breaks full ties by id for a deterministic order', () => {
    const sorted = [task({ id: 'b' }), task({ id: 'a' })].sort(compareMuseTasks);

    expect(sorted.map((t) => t.id)).toEqual(['a', 'b']);
  });
});
