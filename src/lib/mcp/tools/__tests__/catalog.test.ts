import { describe, expect, it } from 'vitest';
import { EVENT_ALLOWED_FIELDS, EVENT_ALLOWED_QUERY_PARAMS } from '@/lib/planning/events-service';
import { GOAL_ALLOWED_FIELDS, GOAL_LIST_QUERY_PARAMS } from '@/lib/planning/goals-service';
import {
  NON_GOAL_ALLOWED_FIELDS,
  NON_GOAL_ALLOWED_QUERY_PARAMS,
} from '@/lib/planning/non-goals-service';
import { PERIOD_ALLOWED_FIELDS } from '@/lib/planning/periods-service';
import { PROJECT_ALLOWED_FIELDS, PROJECT_LIST_QUERY_PARAMS } from '@/lib/planning/projects-service';
import { TASK_ALLOWED_FIELDS, TASK_ALLOWED_QUERY_PARAMS } from '@/lib/planning/tasks-service';
import {
  PLANNING_TOOLS,
  PLANNING_TOOLS_BY_NAME,
  toMcpTool,
  type PlanningToolDefinition,
} from '../catalog';

const EXPECTED_NAMES = [
  ['periods', 'period'],
  ['goals', 'goal'],
  ['non_goals', 'non_goal'],
  ['projects', 'project'],
  ['tasks', 'task'],
  ['events', 'event'],
].flatMap(([plural, singular]) => [
  `list_${plural}`,
  `get_${singular}`,
  `create_${singular}`,
  `update_${singular}`,
  `delete_${singular}`,
]);

const WRITABLE_FIELDS: Record<string, readonly string[]> = {
  periods: PERIOD_ALLOWED_FIELDS,
  goals: GOAL_ALLOWED_FIELDS,
  non_goals: NON_GOAL_ALLOWED_FIELDS,
  projects: PROJECT_ALLOWED_FIELDS,
  tasks: TASK_ALLOWED_FIELDS,
  events: EVENT_ALLOWED_FIELDS,
};

const LIST_FILTERS: Record<string, readonly string[]> = {
  periods: [],
  goals: GOAL_LIST_QUERY_PARAMS,
  non_goals: NON_GOAL_ALLOWED_QUERY_PARAMS,
  projects: PROJECT_LIST_QUERY_PARAMS,
  tasks: TASK_ALLOWED_QUERY_PARAMS,
  events: EVENT_ALLOWED_QUERY_PARAMS,
};

const CREATE_REQUIRED: Record<string, readonly string[]> = {
  periods: ['name', 'start_date', 'end_date'],
  goals: ['period_id', 'title'],
  non_goals: ['period_id', 'title'],
  projects: ['period_id', 'title'],
  tasks: ['period_id', 'title'],
  events: ['title', 'date'],
};

function tool(name: string): PlanningToolDefinition {
  const found = PLANNING_TOOLS_BY_NAME.get(name);
  if (!found) throw new Error(`missing tool ${name}`);
  return found;
}

function schema(t: PlanningToolDefinition) {
  return t.inputSchema as {
    type: string;
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties: boolean;
    minProperties?: number;
  };
}

describe('planning tool catalog', () => {
  it('has exactly the 30 tools of the spec, with unique names', () => {
    expect(PLANNING_TOOLS.map((t) => t.name)).toEqual(EXPECTED_NAMES);
    expect(new Set(PLANNING_TOOLS.map((t) => t.name)).size).toBe(30);
    expect(PLANNING_TOOLS_BY_NAME.size).toBe(30);
  });

  it('maps operations to the scope action of the spec', () => {
    for (const t of PLANNING_TOOLS) {
      const expected = { list: 'read', get: 'read', create: 'write', update: 'write', delete: 'delete' }[
        t.operation
      ];
      expect(t.action, t.name).toBe(expected);
    }
  });

  it('sets the annotations of the spec table', () => {
    for (const t of PLANNING_TOOLS) {
      const expected = {
        list: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        get: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        create: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        update: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        delete: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      }[t.operation];
      expect(t.annotations, t.name).toEqual(expected);
    }
  });

  it('gives every tool an object schema with additionalProperties: false and a description', () => {
    for (const t of PLANNING_TOOLS) {
      const s = schema(t);
      expect(s.type, t.name).toBe('object');
      expect(s.additionalProperties, t.name).toBe(false);
      expect(Array.isArray(s.required), t.name).toBe(true);
      expect(t.description.length, t.name).toBeGreaterThan(10);
    }
  });

  it.each(Object.keys(WRITABLE_FIELDS))('%s: create / update schemas match the service whitelist', (resource) => {
    const create = PLANNING_TOOLS.find((t) => t.resource === resource && t.operation === 'create')!;
    const update = PLANNING_TOOLS.find((t) => t.resource === resource && t.operation === 'update')!;

    expect(Object.keys(schema(create).properties).sort()).toEqual([...WRITABLE_FIELDS[resource]].sort());
    expect(schema(create).required.sort()).toEqual([...CREATE_REQUIRED[resource]].sort());

    expect(Object.keys(schema(update).properties).sort()).toEqual(['id', ...WRITABLE_FIELDS[resource]].sort());
    expect(schema(update).required).toEqual(['id']);
    expect(schema(update).minProperties).toBe(2);
  });

  it.each(Object.keys(LIST_FILTERS))('%s: list schema matches the service query parameters', (resource) => {
    const list = PLANNING_TOOLS.find((t) => t.resource === resource && t.operation === 'list')!;

    expect(Object.keys(schema(list).properties).sort()).toEqual([...LIST_FILTERS[resource]].sort());
    expect(schema(list).required).toEqual([]);
    for (const value of Object.values(schema(list).properties)) {
      expect((value as { type: string }).type).toBe('string');
    }
  });

  it('get / delete take only a required id', () => {
    for (const t of PLANNING_TOOLS.filter((x) => x.operation === 'get' || x.operation === 'delete')) {
      expect(Object.keys(schema(t).properties), t.name).toEqual(['id']);
      expect(schema(t).required, t.name).toEqual(['id']);
    }
  });

  it('never exposes user_id, created_at or updated_at as inputs', () => {
    for (const t of PLANNING_TOOLS) {
      const keys = Object.keys(schema(t).properties);
      expect(keys, t.name).not.toContain('user_id');
      expect(keys, t.name).not.toContain('created_at');
      expect(keys, t.name).not.toContain('updated_at');
    }
  });

  it('uses enums for status and priority, with pending only for projects / tasks', () => {
    expect((schema(tool('create_goal')).properties.status as { enum: string[] }).enum).toEqual([
      'todo',
      'in-progress',
      'done',
    ]);
    for (const name of ['create_project', 'create_task']) {
      expect((schema(tool(name)).properties.status as { enum: string[] }).enum).toContain('pending');
    }
    expect((schema(tool('create_task')).properties.priority as { enum: unknown[] }).enum).toEqual([
      'P0',
      'P1',
      'P2',
      null,
    ]);
  });

  it('lookup by name never matches prototype properties', () => {
    for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(PLANNING_TOOLS_BY_NAME.get(name)).toBeUndefined();
    }
  });

  it('toMcpTool strips internal fields', () => {
    expect(Object.keys(toMcpTool(tool('list_tasks'))).sort()).toEqual([
      'annotations',
      'description',
      'inputSchema',
      'name',
    ]);
  });
});
