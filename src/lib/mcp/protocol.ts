/**
 * JSON-RPC 2.0 / Stateless Streamable HTTP protocol layer for `POST /api/mcp`.
 * Spec: docs/mcp/spec.md §2.
 *
 * Pure module (no Next.js / Supabase imports): it turns one request body into an HTTP status and a
 * JSON-RPC body. Authentication, the 413 body limit and building the `Response` happen in the route.
 * Tools are provided by an `McpToolsHandler` (planning tools are added in Step 2).
 */

export const MCP_SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26'] as const;
export const MCP_LATEST_PROTOCOL_VERSION = MCP_SUPPORTED_PROTOCOL_VERSIONS[0];

export const MCP_SERVER_INFO = { name: 'lifeos-mcp', version: '0.1.0' } as const;

export const JSON_RPC_ERRORS = {
  PARSE_ERROR: { code: -32700, message: 'Parse error' },
  INVALID_REQUEST: { code: -32600, message: 'Invalid Request' },
  METHOD_NOT_FOUND: { code: -32601, message: 'Method not found' },
  INVALID_PARAMS: { code: -32602, message: 'Invalid params' },
  INTERNAL_ERROR: { code: -32603, message: 'Internal error' },
} as const;

export type JsonRpcId = string | number;

export interface JsonRpcErrorObject {
  code: number;
  message: string;
}

export type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: JsonRpcId; result: unknown }
  | { jsonrpc: '2.0'; id: JsonRpcId | null; error: JsonRpcErrorObject };

export interface McpToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: McpToolAnnotations;
}

export interface McpToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

/**
 * Supplies the tools for one authenticated request.
 * `callTool` returns `null` when no tool has that name (answered with `-32602`).
 */
export interface McpToolsHandler {
  listTools(): readonly McpTool[] | Promise<readonly McpTool[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult | null>;
}

export type ParsedJsonRpcMessage =
  | { kind: 'parse_error' }
  | { kind: 'invalid'; id: JsonRpcId | null }
  | { kind: 'notification'; method: string }
  | { kind: 'request'; id: JsonRpcId; method: string; params: Record<string, unknown> | undefined };

/** Result of processing one HTTP body: `body === null` means an empty `202 Accepted`. */
export interface McpHttpOutcome {
  status: 200 | 202 | 400;
  body: JsonRpcResponse | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidId(value: unknown): value is JsonRpcId {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Parses one JSON-RPC 2.0 message.
 *
 * - Not JSON -> `parse_error`.
 * - Arrays (batches) are not supported -> `invalid`.
 * - `jsonrpc !== "2.0"`, a missing / empty `method`, an `id` that is present but not a string or a
 *   finite number (e.g. `null`), or `params` that is present but not an object -> `invalid`
 *   (keeping the `id` when it is valid).
 * - No `id` key -> `notification`.
 */
export function parseJsonRpcMessage(text: string): ParsedJsonRpcMessage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'parse_error' };
  }

  if (!isPlainObject(parsed)) {
    return { kind: 'invalid', id: null };
  }

  const hasId = hasOwn(parsed, 'id');
  const id = hasId && isValidId(parsed.id) ? parsed.id : null;

  if (parsed.jsonrpc !== '2.0' || typeof parsed.method !== 'string' || parsed.method.length === 0) {
    return { kind: 'invalid', id };
  }
  if (hasId && id === null) {
    return { kind: 'invalid', id: null };
  }
  if (hasOwn(parsed, 'params') && !isPlainObject(parsed.params)) {
    return { kind: 'invalid', id };
  }

  if (!hasId) {
    return { kind: 'notification', method: parsed.method };
  }

  return {
    kind: 'request',
    id: id as JsonRpcId,
    method: parsed.method,
    params: parsed.params as Record<string, unknown> | undefined,
  };
}

/**
 * MCP version negotiation: echo the client's `protocolVersion` when supported, otherwise answer with
 * the latest supported version (the client decides whether it can continue).
 */
export function negotiateProtocolVersion(requested: unknown): string {
  if (
    typeof requested === 'string' &&
    (MCP_SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
  ) {
    return requested;
  }
  return MCP_LATEST_PROTOCOL_VERSION;
}

function success(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

function failure(id: JsonRpcId | null, error: JsonRpcErrorObject): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code: error.code, message: error.message } };
}

/**
 * Handles one JSON-RPC request (`initialize` / `ping` / `tools/list` / `tools/call`).
 * Errors thrown by the tools handler become `-32603` with a fixed message; the caller logs them.
 */
export async function dispatchJsonRpcRequest(
  request: Extract<ParsedJsonRpcMessage, { kind: 'request' }>,
  tools: McpToolsHandler
): Promise<JsonRpcResponse> {
  const { id, method, params } = request;

  switch (method) {
    case 'initialize':
      return success(id, {
        protocolVersion: negotiateProtocolVersion(params?.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: { ...MCP_SERVER_INFO },
      });

    case 'ping':
      return success(id, {});

    case 'tools/list':
      // At most 30 tools: always returned at once, `cursor` is ignored and no `nextCursor` is sent.
      return success(id, { tools: [...(await tools.listTools())] });

    case 'tools/call': {
      const name = params?.name;
      const args = params?.arguments;
      if (typeof name !== 'string' || name.length === 0) {
        return failure(id, JSON_RPC_ERRORS.INVALID_PARAMS);
      }
      if (args !== undefined && !isPlainObject(args)) {
        return failure(id, JSON_RPC_ERRORS.INVALID_PARAMS);
      }
      const result = await tools.callTool(name, args ?? {});
      if (result === null) {
        return failure(id, JSON_RPC_ERRORS.INVALID_PARAMS);
      }
      return success(id, result);
    }

    default:
      return failure(id, JSON_RPC_ERRORS.METHOD_NOT_FOUND);
  }
}

/**
 * Processes one already-authenticated request body and returns the HTTP status and JSON-RPC body.
 *
 * | input              | status | body                     |
 * | ------------------ | ------ | ------------------------ |
 * | not JSON           | 400    | `-32700`, `id: null`     |
 * | batch / invalid    | 400    | `-32600`                 |
 * | notification       | 202    | none                     |
 * | unknown method     | 200    | `-32601`                 |
 * | handler throws     | 200    | `-32603` (fixed message) |
 */
export async function processMcpMessage(
  text: string,
  tools: McpToolsHandler,
  onInternalError?: (err: unknown) => void
): Promise<McpHttpOutcome> {
  const message = parseJsonRpcMessage(text);

  switch (message.kind) {
    case 'parse_error':
      return { status: 400, body: failure(null, JSON_RPC_ERRORS.PARSE_ERROR) };
    case 'invalid':
      return { status: 400, body: failure(message.id, JSON_RPC_ERRORS.INVALID_REQUEST) };
    case 'notification':
      return { status: 202, body: null };
    case 'request':
      try {
        return { status: 200, body: await dispatchJsonRpcRequest(message, tools) };
      } catch (err) {
        onInternalError?.(err);
        return { status: 200, body: failure(message.id, JSON_RPC_ERRORS.INTERNAL_ERROR) };
      }
  }
}
