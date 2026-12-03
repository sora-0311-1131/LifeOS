import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { hasPlanningScope } from '@/lib/api-tokens/scopes';
import { isValidUuid, rejectUnknownFields } from '@/lib/planning/validation';
import { createAdminClient } from '@/utils/supabase/admin';
import type { McpAuthContext } from '../auth';
import { logMcpError } from '../http';
import type { McpTool, McpToolResult, McpToolsHandler } from '../protocol';
import {
  PLANNING_TOOLS,
  PLANNING_TOOLS_BY_NAME,
  toMcpTool,
  type PlanningToolDefinition,
} from './catalog';
import {
  BAD_REQUEST,
  FORBIDDEN,
  INTERNAL_ERROR,
  NOT_FOUND,
  RESOURCE_EXECUTORS,
  type ToolContext,
  type ToolOutcome,
} from './executors';

/**
 * MCP tools handler for the planning resources.
 * Spec: docs/mcp/spec.md §3 (scope control) and §4 (tools).
 *
 * - `tools/list` returns only the tools the token's scopes allow (`hasPlanningScope`).
 * - `tools/call` re-checks the scope right before running; a known tool without the scope returns
 *   an `isError` result `{"error":"Forbidden"}` (granted / missing scopes are never listed).
 * - Unknown tool names return `null` (answered with JSON-RPC `-32602` by the protocol layer).
 * - Business errors (400 / 403 / 404 / 409 / 500) are `isError` results whose text is the same JSON
 *   body as the REST API, so AI clients can read the reason and retry.
 */

export function isToolAllowed(tool: PlanningToolDefinition, scopes: readonly string[]): boolean {
  return hasPlanningScope(scopes, tool.resource, tool.action);
}

export function toToolResult(outcome: ToolOutcome): McpToolResult {
  const result: McpToolResult = {
    content: [{ type: 'text', text: JSON.stringify(outcome.body) }],
  };
  if (outcome.status >= 400) {
    result.isError = true;
  }
  return result;
}

/** `get_*` / `update_*` / `delete_*`: a missing `id` is 400; a non-string or non-uuid `id` is 404. */
function readId(args: Record<string, unknown>): { ok: true; id: string } | { ok: false; outcome: ToolOutcome } {
  if (!Object.prototype.hasOwnProperty.call(args, 'id')) {
    return { ok: false, outcome: BAD_REQUEST([{ field: 'id', message: 'id is required' }]) };
  }
  if (!isValidUuid(args.id)) {
    return { ok: false, outcome: NOT_FOUND };
  }
  return { ok: true, id: args.id };
}

/** `list_*`: every argument must be a string (same as REST query parameters); then validated as a query. */
function toQuery(args: Record<string, unknown>): { ok: true; query: URLSearchParams } | { ok: false; outcome: ToolOutcome } {
  const details = Object.entries(args)
    .filter(([, value]) => typeof value !== 'string')
    .map(([field]) => ({ field, message: `${field} must be a string` }));
  if (details.length > 0) {
    return { ok: false, outcome: BAD_REQUEST(details) };
  }
  return { ok: true, query: new URLSearchParams(args as Record<string, string>) };
}

export async function runPlanningTool(
  tool: PlanningToolDefinition,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<ToolOutcome> {
  const executors = RESOURCE_EXECUTORS[tool.resource];

  switch (tool.operation) {
    case 'list': {
      const query = toQuery(args);
      return query.ok ? executors.list(ctx, query.query) : query.outcome;
    }
    case 'create':
      return executors.create(ctx, args);
    case 'get':
    case 'delete': {
      const unknown = rejectUnknownFields(args, ['id']);
      if (unknown.length > 0) return BAD_REQUEST(unknown);
      const id = readId(args);
      if (!id.ok) return id.outcome;
      return tool.operation === 'get' ? executors.get(ctx, id.id) : executors.delete(ctx, id.id);
    }
    case 'update': {
      const id = readId(args);
      if (!id.ok) return id.outcome;
      const patch = Object.fromEntries(Object.entries(args).filter(([key]) => key !== 'id'));
      return executors.update(ctx, id.id, patch);
    }
  }
}

export interface PlanningToolsHandlerOptions {
  /** Supplies the Service Role client; overridable in tests. Every service call filters by `userId`. */
  getSupabase?: () => SupabaseClient;
}

export function createPlanningToolsHandler(
  auth: McpAuthContext,
  options: PlanningToolsHandlerOptions = {}
): McpToolsHandler {
  const getSupabase = options.getSupabase ?? createAdminClient;

  return {
    listTools(): McpTool[] {
      return PLANNING_TOOLS.filter((tool) => isToolAllowed(tool, auth.scopes)).map(toMcpTool);
    },

    async callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult | null> {
      const tool = PLANNING_TOOLS_BY_NAME.get(name);
      if (!tool) {
        return null;
      }
      if (!isToolAllowed(tool, auth.scopes)) {
        return toToolResult(FORBIDDEN);
      }

      try {
        const ctx: ToolContext = {
          supabase: getSupabase(),
          userId: auth.userId,
          tokenId: auth.tokenId,
        };
        return toToolResult(await runPlanningTool(tool, args, ctx));
      } catch (err) {
        logMcpError(`tools/call ${tool.name} failed`, err);
        return toToolResult(INTERNAL_ERROR);
      }
    },
  };
}
