import { NextResponse } from 'next/server';

/**
 * HTTP-level helpers for `POST /api/mcp` (Stateless Streamable HTTP).
 * Spec: docs/mcp/spec.md §2.
 *
 * - Every response carries `Cache-Control: no-store` (errors, 202 and 405 included).
 * - Error bodies are fixed strings; no token, SQL, stack trace or env var name is returned or logged.
 */

export const MCP_NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

/** Request bodies larger than this are rejected with 413 before parsing (spec §2). */
export const MCP_MAX_BODY_BYTES = 1024 * 1024;

export function mcpJson(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      ...extraHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      ...MCP_NO_STORE_HEADERS,
    },
  });
}

/** `202 Accepted` with an empty body, used for JSON-RPC notifications. */
export function mcpAccepted(): NextResponse {
  return new NextResponse(null, { status: 202, headers: MCP_NO_STORE_HEADERS });
}

export function mcpUnauthorized(): NextResponse {
  return mcpJson({ error: 'Unauthorized' }, 401);
}

export function mcpMethodNotAllowed(): NextResponse {
  return mcpJson({ error: 'Method Not Allowed' }, 405, { Allow: 'POST' });
}

export function mcpPayloadTooLarge(): NextResponse {
  return mcpJson({ error: 'Payload Too Large' }, 413);
}

export function mcpInternalError(): NextResponse {
  return mcpJson({ error: 'Internal Server Error' }, 500);
}

/**
 * Logs only a fixed context message and the error's type name.
 * Never logs `err.message`, SQL, tokens, stack traces, tool arguments or environment variable names.
 */
export function logMcpError(context: string, err?: unknown): void {
  if (err === undefined) {
    console.error(`[mcp] ${context}`);
    return;
  }
  const errorType = err instanceof Error ? err.name : 'unknown';
  console.error(`[mcp] ${context}:`, errorType);
}

export type ReadMcpBodyResult = { ok: true; text: string } | { ok: false; reason: 'too_large' };

/**
 * Reads the request body as UTF-8 text, refusing bodies over `maxBytes`.
 * A `Content-Length` over the limit is rejected without reading the body.
 */
export async function readMcpBody(
  request: Request,
  maxBytes: number = MCP_MAX_BODY_BYTES
): Promise<ReadMcpBodyResult> {
  const declared = request.headers.get('content-length');
  if (declared !== null) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > maxBytes) {
      return { ok: false, reason: 'too_large' };
    }
  }

  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    return { ok: false, reason: 'too_large' };
  }

  return { ok: true, text: new TextDecoder('utf-8').decode(buffer) };
}
