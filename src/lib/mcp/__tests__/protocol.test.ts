import { describe, expect, it, vi } from 'vitest';
import {
  MCP_LATEST_PROTOCOL_VERSION,
  negotiateProtocolVersion,
  parseJsonRpcMessage,
  processMcpMessage,
  type McpTool,
  type McpToolsHandler,
} from '../protocol';

const SAMPLE_TOOL: McpTool = {
  name: 'list_tasks',
  description: 'List tasks',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
};

function makeTools(overrides?: Partial<McpToolsHandler>): McpToolsHandler {
  return {
    listTools: vi.fn(() => [SAMPLE_TOOL]),
    callTool: vi.fn(async (name: string) =>
      name === 'list_tasks' ? { content: [{ type: 'text' as const, text: '{"tasks":[]}' }] } : null
    ),
    ...overrides,
  };
}

function rpc(body: Record<string, unknown>): string {
  return JSON.stringify({ jsonrpc: '2.0', ...body });
}

describe('parseJsonRpcMessage', () => {
  it('returns parse_error for invalid JSON', () => {
    expect(parseJsonRpcMessage('{not json')).toEqual({ kind: 'parse_error' });
    expect(parseJsonRpcMessage('')).toEqual({ kind: 'parse_error' });
  });

  it('rejects batches (arrays) and non-object JSON', () => {
    expect(parseJsonRpcMessage(JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }]))).toEqual({
      kind: 'invalid',
      id: null,
    });
    expect(parseJsonRpcMessage('"ping"')).toEqual({ kind: 'invalid', id: null });
    expect(parseJsonRpcMessage('null')).toEqual({ kind: 'invalid', id: null });
  });

  it('rejects a wrong jsonrpc version but keeps a valid id', () => {
    expect(parseJsonRpcMessage(JSON.stringify({ jsonrpc: '1.0', id: 7, method: 'ping' }))).toEqual({
      kind: 'invalid',
      id: 7,
    });
  });

  it.each([
    ['missing', {}],
    ['empty', { method: '' }],
    ['non-string', { method: 42 }],
  ])('rejects a %s method', (_label, extra) => {
    expect(parseJsonRpcMessage(rpc({ id: 'a', ...extra }))).toEqual({ kind: 'invalid', id: 'a' });
  });

  it.each([
    ['null', null],
    ['boolean', true],
    ['object', { x: 1 }],
    ['array', [1]],
  ])('rejects an id that is %s', (_label, value) => {
    expect(parseJsonRpcMessage(rpc({ id: value, method: 'ping' }))).toEqual({
      kind: 'invalid',
      id: null,
    });
  });

  it('rejects params that are not an object', () => {
    expect(parseJsonRpcMessage(rpc({ id: 1, method: 'tools/list', params: [1, 2] }))).toEqual({
      kind: 'invalid',
      id: 1,
    });
    expect(parseJsonRpcMessage(rpc({ id: 1, method: 'tools/list', params: null }))).toEqual({
      kind: 'invalid',
      id: 1,
    });
  });

  it('treats a message without an id key as a notification', () => {
    expect(parseJsonRpcMessage(rpc({ method: 'notifications/initialized' }))).toEqual({
      kind: 'notification',
      method: 'notifications/initialized',
    });
  });

  it('parses a request with string or number ids', () => {
    expect(parseJsonRpcMessage(rpc({ id: 0, method: 'ping' }))).toEqual({
      kind: 'request',
      id: 0,
      method: 'ping',
      params: undefined,
    });
    expect(parseJsonRpcMessage(rpc({ id: 'x', method: 'tools/list', params: { cursor: 'c' } }))).toEqual({
      kind: 'request',
      id: 'x',
      method: 'tools/list',
      params: { cursor: 'c' },
    });
  });
});

describe('negotiateProtocolVersion', () => {
  it('echoes a supported version', () => {
    expect(negotiateProtocolVersion('2025-06-18')).toBe('2025-06-18');
    expect(negotiateProtocolVersion('2025-03-26')).toBe('2025-03-26');
  });

  it.each([['2024-11-05'], ['2099-01-01'], [undefined], [null], [20250618]])(
    'answers with the latest supported version for %s',
    (requested) => {
      expect(negotiateProtocolVersion(requested)).toBe(MCP_LATEST_PROTOCOL_VERSION);
      expect(MCP_LATEST_PROTOCOL_VERSION).toBe('2025-06-18');
    }
  );
});

describe('processMcpMessage', () => {
  it('returns 400 with -32700 and id null for a parse error', async () => {
    const outcome = await processMcpMessage('{', makeTools());

    expect(outcome).toEqual({
      status: 400,
      body: { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
    });
  });

  it('returns 400 with -32600 for a batch', async () => {
    const outcome = await processMcpMessage('[]', makeTools());

    expect(outcome.status).toBe(400);
    expect(outcome.body).toEqual({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' },
    });
  });

  it('returns 400 with -32600 for id: null', async () => {
    const outcome = await processMcpMessage(rpc({ id: null, method: 'ping' }), makeTools());

    expect(outcome.status).toBe(400);
    expect(outcome.body).toMatchObject({ id: null, error: { code: -32600 } });
  });

  it('returns 202 with no body for notifications and never touches the tools', async () => {
    const tools = makeTools();
    for (const method of ['notifications/initialized', 'notifications/cancelled', 'unknown/notification']) {
      expect(await processMcpMessage(rpc({ method }), tools)).toEqual({ status: 202, body: null });
    }
    expect(tools.listTools).not.toHaveBeenCalled();
    expect(tools.callTool).not.toHaveBeenCalled();
  });

  it('answers initialize with capabilities, server info and the negotiated version', async () => {
    const outcome = await processMcpMessage(
      rpc({
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'c', version: '1' } },
      }),
      makeTools()
    );

    expect(outcome).toEqual({
      status: 200,
      body: {
        jsonrpc: '2.0',
        id: 1,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'lifeos-mcp', version: '0.1.0' },
        },
      },
    });
  });

  it('answers initialize without params using the latest version', async () => {
    const outcome = await processMcpMessage(rpc({ id: 1, method: 'initialize' }), makeTools());

    expect(outcome.body).toMatchObject({ result: { protocolVersion: '2025-06-18' } });
  });

  it('answers ping with an empty object', async () => {
    expect(await processMcpMessage(rpc({ id: 'p', method: 'ping' }), makeTools())).toEqual({
      status: 200,
      body: { jsonrpc: '2.0', id: 'p', result: {} },
    });
  });

  it('lists tools at once and ignores a cursor', async () => {
    const outcome = await processMcpMessage(
      rpc({ id: 2, method: 'tools/list', params: { cursor: 'next' } }),
      makeTools()
    );

    expect(outcome).toEqual({
      status: 200,
      body: { jsonrpc: '2.0', id: 2, result: { tools: [SAMPLE_TOOL] } },
    });
  });

  it('returns 200 with -32601 for an unknown method', async () => {
    expect(await processMcpMessage(rpc({ id: 3, method: 'resources/list' }), makeTools())).toEqual({
      status: 200,
      body: { jsonrpc: '2.0', id: 3, error: { code: -32601, message: 'Method not found' } },
    });
  });

  it('calls a tool with its arguments and returns the tool result', async () => {
    const tools = makeTools();
    const outcome = await processMcpMessage(
      rpc({ id: 4, method: 'tools/call', params: { name: 'list_tasks', arguments: { status: 'todo' } } }),
      tools
    );

    expect(tools.callTool).toHaveBeenCalledWith('list_tasks', { status: 'todo' });
    expect(outcome).toEqual({
      status: 200,
      body: { jsonrpc: '2.0', id: 4, result: { content: [{ type: 'text', text: '{"tasks":[]}' }] } },
    });
  });

  it('passes {} when arguments are omitted', async () => {
    const tools = makeTools();
    await processMcpMessage(rpc({ id: 5, method: 'tools/call', params: { name: 'list_tasks' } }), tools);

    expect(tools.callTool).toHaveBeenCalledWith('list_tasks', {});
  });

  it('keeps isError results from tools as results (not JSON-RPC errors)', async () => {
    const tools = makeTools({
      callTool: vi.fn(async () => ({
        content: [{ type: 'text' as const, text: '{"error":"Forbidden"}' }],
        isError: true,
      })),
    });

    const outcome = await processMcpMessage(
      rpc({ id: 6, method: 'tools/call', params: { name: 'delete_task', arguments: { id: 'x' } } }),
      tools
    );

    expect(outcome.body).toEqual({
      jsonrpc: '2.0',
      id: 6,
      result: { content: [{ type: 'text', text: '{"error":"Forbidden"}' }], isError: true },
    });
  });

  it.each([
    ['no params', undefined],
    ['missing name', { arguments: {} }],
    ['empty name', { name: '' }],
    ['non-string name', { name: 1 }],
    ['array arguments', { name: 'list_tasks', arguments: [] }],
    ['null arguments', { name: 'list_tasks', arguments: null }],
    ['string arguments', { name: 'list_tasks', arguments: 'x' }],
  ])('returns -32602 for tools/call with %s', async (_label, params) => {
    const tools = makeTools();
    const body = params === undefined ? { id: 7, method: 'tools/call' } : { id: 7, method: 'tools/call', params };

    const outcome = await processMcpMessage(rpc(body), tools);

    expect(outcome).toEqual({
      status: 200,
      body: { jsonrpc: '2.0', id: 7, error: { code: -32602, message: 'Invalid params' } },
    });
    expect(tools.callTool).not.toHaveBeenCalled();
  });

  it('returns -32602 for an unknown tool name', async () => {
    const outcome = await processMcpMessage(
      rpc({ id: 8, method: 'tools/call', params: { name: 'drop_database' } }),
      makeTools()
    );

    expect(outcome.body).toEqual({
      jsonrpc: '2.0',
      id: 8,
      error: { code: -32602, message: 'Invalid params' },
    });
  });

  it('returns -32603 with a fixed message when the handler throws, without leaking details', async () => {
    const onInternalError = vi.fn();
    const tools = makeTools({
      listTools: vi.fn(() => {
        throw new Error('relation "tasks" does not exist SUPABASE_SERVICE_ROLE_KEY');
      }),
    });

    const outcome = await processMcpMessage(rpc({ id: 9, method: 'tools/list' }), tools, onInternalError);

    expect(outcome).toEqual({
      status: 200,
      body: { jsonrpc: '2.0', id: 9, error: { code: -32603, message: 'Internal error' } },
    });
    expect(JSON.stringify(outcome)).not.toMatch(/relation|SUPABASE/);
    expect(onInternalError).toHaveBeenCalledWith(expect.any(Error));
  });
});
