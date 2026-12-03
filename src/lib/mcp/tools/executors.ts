import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlanningResource } from '@/lib/api-tokens/scopes';
import type { ValidationDetail } from '@/lib/planning/responses';
import { parseQueryParams, type ValidationResult } from '@/lib/planning/validation';
import {
  createEvent,
  deleteEvent,
  getEventById,
  listEvents,
  updateEvent,
  validateCreateEventPayload,
  validateListEventsQuery,
  validateUpdateEventPayload,
} from '@/lib/planning/events-service';
import {
  createGoal,
  deleteGoal,
  getGoalById,
  listGoals,
  updateGoal,
  validateCreateGoalBody,
  validateListGoalsQuery,
  validateUpdateGoalBody,
} from '@/lib/planning/goals-service';
import {
  createNonGoal,
  deleteNonGoal,
  getNonGoalById,
  listNonGoals,
  updateNonGoal,
  validateCreateNonGoalPayload,
  validateListNonGoalsQuery,
  validateUpdateNonGoalPayload,
} from '@/lib/planning/non-goals-service';
import {
  createPeriod,
  deletePeriod,
  getPeriodById,
  listPeriods,
  parseCreatePeriodInput,
  parseUpdatePeriodInput,
  updatePeriod,
} from '@/lib/planning/periods-service';
import {
  createProject,
  deleteProject,
  getProjectById,
  listProjects,
  updateProject,
  validateCreateProjectInput,
  validateListProjectsQuery,
  validateUpdateProjectInput,
} from '@/lib/planning/projects-service';
import {
  createTask,
  deleteTask,
  getTaskById,
  listTasks,
  updateTask,
  validateCreateTaskInput,
  validatePatchTaskInput,
  validateTaskListQuery,
} from '@/lib/planning/tasks-service';

/**
 * Per-resource executors: validate with the planning service layer, call it, and normalize the
 * service result into an HTTP-like outcome (same bodies as the REST API, docs/planning-api/spec.md §5–§8).
 */

export interface ToolContext {
  supabase: SupabaseClient;
  userId: string;
  tokenId: string | null;
}

export interface ToolOutcome {
  status: 200 | 201 | 400 | 403 | 404 | 409 | 500;
  body: Record<string, unknown>;
}

export interface ResourceExecutors {
  list(ctx: ToolContext, query: URLSearchParams): Promise<ToolOutcome>;
  get(ctx: ToolContext, id: string): Promise<ToolOutcome>;
  create(ctx: ToolContext, body: Record<string, unknown>): Promise<ToolOutcome>;
  update(ctx: ToolContext, id: string, body: Record<string, unknown>): Promise<ToolOutcome>;
  delete(ctx: ToolContext, id: string): Promise<ToolOutcome>;
}

export const BAD_REQUEST = (details: readonly ValidationDetail[]): ToolOutcome => ({
  status: 400,
  body: { error: 'Bad Request', details: [...details] },
});
export const FORBIDDEN: ToolOutcome = { status: 403, body: { error: 'Forbidden' } };
export const NOT_FOUND: ToolOutcome = { status: 404, body: { error: 'Not Found' } };
export const INTERNAL_ERROR: ToolOutcome = { status: 500, body: { error: 'Internal Server Error' } };

/**
 * Maps the (differently shaped) planning service results onto one outcome:
 * - `ok: true` with `status: 'not_found'` -> 404; with the success key -> 200 / 201 `{ [outKey]: value }`
 * - `kind: 'not_found'` / `status: 404` -> 404
 * - `kind: 'bad_request' | 'validation'` / `status: 400` with details -> 400
 * - `kind: 'conflict'` -> 409 (with `children` when present)
 * - anything else -> 500 (no detail)
 */
export function toOutcome(
  result: unknown,
  successKey: string,
  outKey: string,
  successStatus: 200 | 201 = 200
): ToolOutcome {
  if (typeof result !== 'object' || result === null) {
    return INTERNAL_ERROR;
  }
  const r = result as Record<string, unknown>;

  if (r.ok === true) {
    if (r.status === 'not_found') return NOT_FOUND;
    if (Object.prototype.hasOwnProperty.call(r, successKey)) {
      return { status: successStatus, body: { [outKey]: r[successKey] } };
    }
    return INTERNAL_ERROR;
  }

  if (r.kind === 'not_found' || r.status === 404) return NOT_FOUND;
  if ((r.kind === 'bad_request' || r.kind === 'validation' || r.status === 400) && Array.isArray(r.details)) {
    return BAD_REQUEST(r.details as ValidationDetail[]);
  }
  if (r.kind === 'conflict') {
    return {
      status: 409,
      body: r.children ? { error: 'Conflict', children: r.children } : { error: 'Conflict' },
    };
  }
  return INTERNAL_ERROR;
}

async function validated<T>(
  check: ValidationResult<T>,
  run: (value: T) => Promise<ToolOutcome>
): Promise<ToolOutcome> {
  return check.ok ? run(check.value) : BAD_REQUEST(check.details);
}

const periods: ResourceExecutors = {
  list: (ctx, query) =>
    validated(
      ((): ValidationResult<null> => {
        const parsed = parseQueryParams(query, []);
        return parsed.ok ? { ok: true, value: null } : parsed;
      })(),
      async () => toOutcome(await listPeriods(ctx.supabase, ctx.userId), 'periods', 'periods')
    ),
  get: async (ctx, id) => toOutcome(await getPeriodById(ctx.supabase, ctx.userId, id), 'period', 'period'),
  create: (ctx, body) =>
    validated(parseCreatePeriodInput(body), async (input) =>
      toOutcome(await createPeriod(ctx.supabase, ctx.userId, input), 'period', 'period', 201)
    ),
  update: (ctx, id, body) =>
    validated(parseUpdatePeriodInput(body), async (input) =>
      toOutcome(await updatePeriod(ctx.supabase, ctx.userId, id, input), 'period', 'period')
    ),
  delete: async (ctx, id) =>
    toOutcome(await deletePeriod(ctx.supabase, ctx.userId, id, ctx.tokenId), 'deleted', 'deleted'),
};

const goals: ResourceExecutors = {
  list: (ctx, query) =>
    validated(validateListGoalsQuery(query), async (filters) =>
      toOutcome(await listGoals(ctx.supabase, ctx.userId, filters), 'goals', 'goals')
    ),
  get: async (ctx, id) => toOutcome(await getGoalById(ctx.supabase, ctx.userId, id), 'goal', 'goal'),
  create: (ctx, body) =>
    validated(validateCreateGoalBody(body), async (input) =>
      toOutcome(await createGoal(ctx.supabase, ctx.userId, input), 'goal', 'goal', 201)
    ),
  update: (ctx, id, body) =>
    validated(validateUpdateGoalBody(body), async (input) =>
      toOutcome(await updateGoal(ctx.supabase, ctx.userId, id, input), 'goal', 'goal')
    ),
  delete: async (ctx, id) =>
    toOutcome(await deleteGoal(ctx.supabase, ctx.userId, id, ctx.tokenId), 'deleted', 'deleted'),
};

const nonGoals: ResourceExecutors = {
  list: (ctx, query) =>
    validated(validateListNonGoalsQuery(query), async (filters) =>
      toOutcome(await listNonGoals(ctx.supabase, ctx.userId, filters), 'nonGoals', 'non_goals')
    ),
  get: async (ctx, id) =>
    toOutcome(await getNonGoalById(ctx.supabase, ctx.userId, id), 'nonGoal', 'non_goal'),
  create: (ctx, body) =>
    validated(validateCreateNonGoalPayload(body), async (input) =>
      toOutcome(await createNonGoal(ctx.supabase, ctx.userId, input), 'nonGoal', 'non_goal', 201)
    ),
  update: (ctx, id, body) =>
    validated(validateUpdateNonGoalPayload(body), async (input) =>
      toOutcome(await updateNonGoal(ctx.supabase, ctx.userId, id, input), 'nonGoal', 'non_goal')
    ),
  delete: async (ctx, id) =>
    toOutcome(await deleteNonGoal(ctx.supabase, ctx.userId, id, ctx.tokenId), 'deleted', 'deleted'),
};

const projects: ResourceExecutors = {
  list: (ctx, query) =>
    validated(validateListProjectsQuery(query), async (filter) =>
      toOutcome(await listProjects(ctx.supabase, ctx.userId, filter), 'projects', 'projects')
    ),
  get: async (ctx, id) =>
    toOutcome(await getProjectById(ctx.supabase, ctx.userId, id), 'project', 'project'),
  create: (ctx, body) =>
    validated(validateCreateProjectInput(body), async (input) =>
      toOutcome(await createProject(ctx.supabase, ctx.userId, input), 'project', 'project', 201)
    ),
  update: (ctx, id, body) =>
    validated(validateUpdateProjectInput(body), async (input) =>
      toOutcome(await updateProject(ctx.supabase, ctx.userId, id, input), 'project', 'project')
    ),
  // Note: deleteProject takes (supabase, userId, tokenId, id).
  delete: async (ctx, id) =>
    toOutcome(await deleteProject(ctx.supabase, ctx.userId, ctx.tokenId, id), 'deleted', 'deleted'),
};

const tasks: ResourceExecutors = {
  list: (ctx, query) =>
    validated(validateTaskListQuery(query), async (filters) =>
      toOutcome(await listTasks(ctx.supabase, ctx.userId, filters), 'tasks', 'tasks')
    ),
  get: async (ctx, id) => toOutcome(await getTaskById(ctx.supabase, ctx.userId, id), 'task', 'task'),
  create: (ctx, body) =>
    validated(validateCreateTaskInput(body), async (input) =>
      toOutcome(await createTask(ctx.supabase, ctx.userId, input), 'task', 'task', 201)
    ),
  update: (ctx, id, body) =>
    validated(validatePatchTaskInput(body), async (input) =>
      toOutcome(await updateTask(ctx.supabase, ctx.userId, id, input), 'task', 'task')
    ),
  delete: async (ctx, id) =>
    toOutcome(await deleteTask(ctx.supabase, ctx.userId, id, ctx.tokenId), 'deleted', 'deleted'),
};

const events: ResourceExecutors = {
  list: (ctx, query) =>
    validated(validateListEventsQuery(query), async (filters) =>
      toOutcome(await listEvents(ctx.supabase, ctx.userId, filters), 'events', 'events')
    ),
  get: async (ctx, id) => toOutcome(await getEventById(ctx.supabase, ctx.userId, id), 'event', 'event'),
  create: (ctx, body) =>
    validated(validateCreateEventPayload(body), async (input) =>
      toOutcome(await createEvent(ctx.supabase, ctx.userId, input), 'event', 'event', 201)
    ),
  update: (ctx, id, body) =>
    validated(validateUpdateEventPayload(body), async (input) =>
      toOutcome(await updateEvent(ctx.supabase, ctx.userId, id, input), 'event', 'event')
    ),
  delete: async (ctx, id) =>
    toOutcome(await deleteEvent(ctx.supabase, ctx.userId, id, ctx.tokenId), 'deleted', 'deleted'),
};

export const RESOURCE_EXECUTORS: Readonly<Record<PlanningResource, ResourceExecutors>> = {
  periods,
  goals,
  non_goals: nonGoals,
  projects,
  tasks,
  events,
};
