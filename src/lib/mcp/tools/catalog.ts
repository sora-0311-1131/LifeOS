import type { PlanningAction, PlanningResource } from '@/lib/api-tokens/scopes';
import type { McpTool, McpToolAnnotations } from '../protocol';

/**
 * Catalog of the 30 planning tools (6 resources x 5 operations) exposed by `POST /api/mcp`.
 * Spec: docs/mcp/spec.md §4.
 *
 * Pure data: names, JSON Schemas, annotations and the `(resource, action)` scope each tool needs.
 * The schemas guide clients; the server still validates every argument with the planning
 * service layer (unknown fields and wrong types are rejected there).
 */

export type PlanningToolOperation = 'list' | 'get' | 'create' | 'update' | 'delete';

export interface PlanningToolDefinition extends McpTool {
  resource: PlanningResource;
  operation: PlanningToolOperation;
  action: PlanningAction;
}

type JsonSchema = Record<string, unknown>;

const UUID: JsonSchema = { type: 'string', format: 'uuid' };
const NULLABLE_UUID: JsonSchema = { type: ['string', 'null'], format: 'uuid' };
const DATE: JsonSchema = { type: 'string', format: 'date', description: 'YYYY-MM-DD' };
const NULLABLE_DATE: JsonSchema = {
  type: ['string', 'null'],
  format: 'date',
  description: 'YYYY-MM-DD or null',
};
const TITLE: JsonSchema = { type: 'string', minLength: 1, maxLength: 200 };
const NOTES: JsonSchema = { type: ['string', 'null'], maxLength: 10000 };
const PRIORITY: JsonSchema = { type: ['string', 'null'], enum: ['P0', 'P1', 'P2', null] };
const ENTITY_STATUS: JsonSchema = { type: 'string', enum: ['todo', 'in-progress', 'done'] };
const EXTENDED_STATUS: JsonSchema = {
  type: 'string',
  enum: ['todo', 'in-progress', 'pending', 'done'],
};

function statusFilter(values: readonly string[]): JsonSchema {
  return {
    type: 'string',
    description: `Comma-separated statuses, e.g. "${values.slice(0, 2).join(',')}". Allowed: ${values.join(', ')}`,
  };
}

const ENTITY_STATUS_FILTER = statusFilter(['todo', 'in-progress', 'done']);
const EXTENDED_STATUS_FILTER = statusFilter(['todo', 'in-progress', 'pending', 'done']);

interface ResourceSchemaSpec {
  resource: PlanningResource;
  /** Singular noun used in tool names: `get_<singular>`. */
  singular: string;
  /** Human-readable label for descriptions. */
  label: string;
  /** Writable fields (planning-api spec §6). */
  fields: Record<string, JsonSchema>;
  /** Fields required by `create_*`. */
  createRequired: readonly string[];
  /** Filters accepted by `list_*` (all strings). */
  listFilters: Record<string, JsonSchema>;
  /** Extra notes appended to tool descriptions. */
  notes?: Partial<Record<PlanningToolOperation, string>>;
}

export const PLANNING_RESOURCE_SCHEMAS: readonly ResourceSchemaSpec[] = [
  {
    resource: 'periods',
    singular: 'period',
    label: 'Period (a planning term with start and end dates)',
    fields: { name: TITLE, start_date: DATE, end_date: DATE, notes: NOTES },
    createRequired: ['name', 'start_date', 'end_date'],
    listFilters: {},
    notes: {
      list: 'Sorted by start_date, newest first.',
      create: 'start_date must be on or before end_date.',
      update: 'start_date must stay on or before end_date.',
      delete:
        'Refused with Conflict (and child counts) while any goal, non-goal, project or task still belongs to the period.',
    },
  },
  {
    resource: 'goals',
    singular: 'goal',
    label: 'Goal',
    fields: {
      period_id: UUID,
      title: TITLE,
      deadline: NULLABLE_DATE,
      priority: PRIORITY,
      notes: NOTES,
      status: ENTITY_STATUS,
    },
    createRequired: ['period_id', 'title'],
    listFilters: { period_id: UUID, status: ENTITY_STATUS_FILTER },
    notes: {
      create: 'status defaults to "todo".',
      delete: 'Projects and tasks linked to the goal are kept and detached (goal_id becomes null).',
    },
  },
  {
    resource: 'non_goals',
    singular: 'non_goal',
    label: 'Non-goal (something deliberately not pursued in a period)',
    fields: { period_id: UUID, title: TITLE, notes: NOTES },
    createRequired: ['period_id', 'title'],
    listFilters: { period_id: UUID },
  },
  {
    resource: 'projects',
    singular: 'project',
    label: 'Project',
    fields: {
      period_id: UUID,
      goal_id: NULLABLE_UUID,
      title: TITLE,
      deadline: NULLABLE_DATE,
      priority: PRIORITY,
      notes: NOTES,
      status: EXTENDED_STATUS,
    },
    createRequired: ['period_id', 'title'],
    listFilters: { period_id: UUID, goal_id: UUID, status: EXTENDED_STATUS_FILTER },
    notes: {
      create: 'status defaults to "todo".',
      delete: 'Tasks in the project are kept and detached (project_id becomes null).',
    },
  },
  {
    resource: 'tasks',
    singular: 'task',
    label: 'Task',
    fields: {
      period_id: UUID,
      project_id: NULLABLE_UUID,
      goal_id: NULLABLE_UUID,
      title: TITLE,
      deadline: NULLABLE_DATE,
      priority: PRIORITY,
      notes: NOTES,
      status: EXTENDED_STATUS,
    },
    createRequired: ['period_id', 'title'],
    listFilters: {
      period_id: UUID,
      project_id: UUID,
      goal_id: UUID,
      status: EXTENDED_STATUS_FILTER,
    },
    notes: {
      list: 'Sorted by deadline (none last), then priority, then title.',
      create: 'status defaults to "todo".',
    },
  },
  {
    resource: 'events',
    singular: 'event',
    label: 'Event (a dated calendar entry)',
    fields: { title: TITLE, date: DATE, notes: NOTES },
    createRequired: ['title', 'date'],
    listFilters: { from: DATE, to: DATE },
    notes: { list: 'Sorted by date. from / to are inclusive; from must not be after to.' },
  },
];

const OPERATION_ACTION: Record<PlanningToolOperation, PlanningAction> = {
  list: 'read',
  get: 'read',
  create: 'write',
  update: 'write',
  delete: 'delete',
};

const OPERATION_ANNOTATIONS: Record<PlanningToolOperation, McpToolAnnotations> = {
  list: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  get: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  create: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  update: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  delete: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
};

export const PLANNING_TOOL_OPERATIONS: readonly PlanningToolOperation[] = [
  'list',
  'get',
  'create',
  'update',
  'delete',
];

function objectSchema(properties: Record<string, JsonSchema>, required: readonly string[]): JsonSchema {
  return {
    type: 'object',
    properties,
    required: [...required],
    additionalProperties: false,
  };
}

function buildTool(spec: ResourceSchemaSpec, operation: PlanningToolOperation): PlanningToolDefinition {
  const plural = spec.resource;
  const idProperty = { id: { ...UUID, description: `${spec.singular} id` } };
  const note = spec.notes?.[operation];
  const withNote = (text: string) => (note ? `${text} ${note}` : text);

  let name: string;
  let description: string;
  let inputSchema: JsonSchema;

  switch (operation) {
    case 'list':
      name = `list_${plural}`;
      description = withNote(`List your ${spec.label} records. Returns {"${plural}": [...]}.`);
      inputSchema = objectSchema(spec.listFilters, []);
      break;
    case 'get':
      name = `get_${spec.singular}`;
      description = withNote(`Get one ${spec.label} by id. Returns {"${spec.singular}": {...}}.`);
      inputSchema = objectSchema(idProperty, ['id']);
      break;
    case 'create':
      name = `create_${spec.singular}`;
      description = withNote(`Create a ${spec.label}. Returns {"${spec.singular}": {...}}.`);
      inputSchema = objectSchema(spec.fields, spec.createRequired);
      break;
    case 'update':
      name = `update_${spec.singular}`;
      description = withNote(
        `Update a ${spec.label}: only the fields you send change (send null to clear an optional field). Returns {"${spec.singular}": {...}}.`
      );
      inputSchema = { ...objectSchema({ ...idProperty, ...spec.fields }, ['id']), minProperties: 2 };
      break;
    case 'delete':
      name = `delete_${spec.singular}`;
      description = withNote(
        `Delete a ${spec.label}. The row is archived first and can be restored manually. Returns {"deleted": {"id": ..., "archive_id": ...}}.`
      );
      inputSchema = objectSchema(idProperty, ['id']);
      break;
  }

  return {
    name,
    description,
    inputSchema,
    annotations: { ...OPERATION_ANNOTATIONS[operation] },
    resource: spec.resource,
    operation,
    action: OPERATION_ACTION[operation],
  };
}

/** All 30 planning tools, in resource order then operation order. */
export const PLANNING_TOOLS: readonly PlanningToolDefinition[] = PLANNING_RESOURCE_SCHEMAS.flatMap(
  (spec) => PLANNING_TOOL_OPERATIONS.map((operation) => buildTool(spec, operation))
);

/**
 * Tool lookup by name. A `Map` (not an object literal) so names such as `toString` or
 * `constructor` never match a prototype property.
 */
export const PLANNING_TOOLS_BY_NAME: ReadonlyMap<string, PlanningToolDefinition> = new Map(
  PLANNING_TOOLS.map((tool) => [tool.name, tool])
);

/** The MCP-facing shape of a tool (internal fields stripped). */
export function toMcpTool(tool: PlanningToolDefinition): McpTool {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: tool.annotations,
  };
}
