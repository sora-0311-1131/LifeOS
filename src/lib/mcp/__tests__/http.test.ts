import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MCP_MAX_BODY_BYTES,
  logMcpError,
  mcpAccepted,
  mcpInternalError,
  mcpJson,
  mcpMethodNotAllowed,
  mcpPayloadTooLarge,
  mcpUnauthorized,
  readMcpBody,
} from '../http';

describe('MCP HTTP responses', () => {
  it('mcpJson sends JSON with charset and no-store', async () => {
    const res = mcpJson({ jsonrpc: '2.0', id: 1, result: {} });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
  });

  it('extra headers cannot override no-store', () => {
    const res = mcpJson({}, 200, { 'Cache-Control': 'public, max-age=600' });

    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('mcpAccepted is 202 with an empty body and no-store', async () => {
    const res = mcpAccepted();

    expect(res.status).toBe(202);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).toBe('');
  });

  it.each([
    ['401', mcpUnauthorized, 401, { error: 'Unauthorized' }],
    ['413', mcpPayloadTooLarge, 413, { error: 'Payload Too Large' }],
    ['500', mcpInternalError, 500, { error: 'Internal Server Error' }],
  ])('%s has a fixed body and no-store', async (_label, make, status, body) => {
    const res = make();

    expect(res.status).toBe(status);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).toBe(JSON.stringify(body));
  });

  it('405 carries Allow: POST and no-store', async () => {
    const res = mcpMethodNotAllowed();

    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('POST');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Method Not Allowed' });
  });
});

describe('readMcpBody', () => {
  function post(body: string, headers?: Record<string, string>): Request {
    return new Request('http://localhost/api/mcp', { method: 'POST', body, headers });
  }

  it('reads a UTF-8 body', async () => {
    expect(await readMcpBody(post('{"title":"日本語"}'))).toEqual({ ok: true, text: '{"title":"日本語"}' });
  });

  it('accepts a body exactly at the limit', async () => {
    expect(await readMcpBody(post('x'.repeat(10)), 10)).toEqual({ ok: true, text: 'x'.repeat(10) });
  });

  it('rejects a body over the limit, counting bytes (not characters)', async () => {
    // 4 characters but 12 bytes in UTF-8
    expect(await readMcpBody(post('日本語！'), 10)).toEqual({ ok: false, reason: 'too_large' });
  });

  it('rejects a declared Content-Length over the limit without reading the body', async () => {
    const req = post('{}', { 'content-length': String(MCP_MAX_BODY_BYTES + 1) });
    const spy = vi.spyOn(req, 'arrayBuffer');

    expect(await readMcpBody(req)).toEqual({ ok: false, reason: 'too_large' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('uses a 1 MB default limit', () => {
    expect(MCP_MAX_BODY_BYTES).toBe(1024 * 1024);
  });
});

describe('logMcpError', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('logs only the context and the error type name', () => {
    logMcpError('tools/call failed', new TypeError('secret token lifeos_abc in message'));

    expect(consoleError).toHaveBeenCalledWith('[mcp] tools/call failed:', 'TypeError');
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/secret|lifeos_abc/);
  });

  it('logs "unknown" for non-Error values and the context alone without an error', () => {
    logMcpError('x', { message: 'leak' });
    logMcpError('y');

    expect(consoleError).toHaveBeenNthCalledWith(1, '[mcp] x:', 'unknown');
    expect(consoleError).toHaveBeenNthCalledWith(2, '[mcp] y');
  });
});
