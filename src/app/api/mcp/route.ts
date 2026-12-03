import type { NextResponse } from 'next/server';
import { authenticateMcpRequest } from '@/lib/mcp/auth';
import {
  logMcpError,
  mcpAccepted,
  mcpInternalError,
  mcpJson,
  mcpMethodNotAllowed,
  mcpPayloadTooLarge,
  readMcpBody,
} from '@/lib/mcp/http';
import { processMcpMessage } from '@/lib/mcp/protocol';
import { createPlanningToolsHandler } from '@/lib/mcp/tools/planning';

/**
 * Remote MCP server (Stateless Streamable HTTP, JSON-RPC 2.0).
 * Spec: docs/mcp/spec.md §2 (transport), §3 (auth / scopes), §4 (tools).
 *
 * POST: Bearer token auth -> body size check (1 MB) -> JSON-RPC dispatch -> planning tools.
 * Every other method: 405 with `Allow: POST`. All responses carry `Cache-Control: no-store`.
 */

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const auth = await authenticateMcpRequest(request);
    if (!auth.ok) {
      return auth.response;
    }

    const body = await readMcpBody(request);
    if (!body.ok) {
      return mcpPayloadTooLarge();
    }

    const outcome = await processMcpMessage(
      body.text,
      createPlanningToolsHandler(auth.auth),
      (err) => logMcpError('JSON-RPC request failed', err)
    );

    return outcome.body === null ? mcpAccepted() : mcpJson(outcome.body, outcome.status);
  } catch (err) {
    logMcpError('POST /api/mcp failed', err);
    return mcpInternalError();
  }
}

export async function GET(): Promise<NextResponse> {
  return mcpMethodNotAllowed();
}

export async function PUT(): Promise<NextResponse> {
  return mcpMethodNotAllowed();
}

export async function PATCH(): Promise<NextResponse> {
  return mcpMethodNotAllowed();
}

export async function DELETE(): Promise<NextResponse> {
  return mcpMethodNotAllowed();
}
