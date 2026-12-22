import { NextResponse, connection, type NextRequest } from "next/server";
import { authenticateAgent } from "@/lib/agents";
import { callTool, hasTool, listTools } from "@/lib/mcp";
import type { Agent } from "@/lib/supabase";

// MCP over Streamable HTTP, implemented as plain JSON-RPC 2.0 in a route handler.
// Stateless: every POST is authenticated by an agent key (Authorization: Bearer
// <key>, or the legacy x-synapse-key header) and answered with application/json.
// No SSE stream and no Mcp-Session-Id: GET and DELETE answer 405, which the
// spec allows and streamable-HTTP clients (Claude Code, Cursor, Antigravity,
// Hermes, the official SDK) handle by falling back to POST-only.

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = { name: "synapse", version: "0.1.0" };

type JsonRpcId = string | number | null;

type JsonRpcMessage = {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
  result?: unknown;
  error?: unknown;
};

type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string; data?: unknown } };

const ERR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  unauthorized: -32001,
} as const;

function rpcResult(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidId(id: unknown): id is string | number {
  return typeof id === "string" || typeof id === "number";
}

/** Handle one message. Returns null for notifications and client responses (no reply). */
async function handleMessage(agent: Agent, message: unknown): Promise<JsonRpcResponse | null> {
  if (!isRecord(message)) return rpcError(null, ERR.invalidRequest, "Invalid Request");
  const msg = message as JsonRpcMessage;
  const hasId = "id" in msg && msg.id !== undefined;

  // A response from the client to a server request: we never send any, so ignore.
  if (typeof msg.method !== "string") {
    if (hasId && ("result" in msg || "error" in msg)) return null;
    return rpcError(isValidId(msg.id) ? msg.id : null, ERR.invalidRequest, "Invalid Request");
  }
  if (msg.jsonrpc !== "2.0") {
    return hasId ? rpcError(isValidId(msg.id) ? msg.id : null, ERR.invalidRequest, "jsonrpc must be \"2.0\"") : null;
  }

  // Notifications (no id) never get a response.
  if (!hasId) return null;
  if (!isValidId(msg.id)) return rpcError(null, ERR.invalidRequest, "Invalid id");
  const id = msg.id;
  const params = isRecord(msg.params) ? msg.params : {};

  switch (msg.method) {
    case "initialize": {
      // Protocol negotiation: echo the client's version when we support it,
      // otherwise answer with our default and let the client decide.
      const requested = params.protocolVersion;
      return rpcResult(id, {
        protocolVersion:
          typeof requested === "string" && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : DEFAULT_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "Synapse is a shared brain for AI agents. Notes are Markdown linked with [[slug]] wikilinks. " +
          "Search or list before writing, read before updating, and link related notes.",
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: listTools() });
    case "tools/call": {
      const name = params.name;
      if (typeof name !== "string" || !name) return rpcError(id, ERR.invalidParams, "params.name is required");
      if (!hasTool(name)) return rpcError(id, ERR.invalidParams, `Unknown tool: ${name}`);
      const args = params.arguments === undefined ? {} : params.arguments;
      return rpcResult(id, await callTool(agent, name, args));
    }
    default:
      return rpcError(id, ERR.methodNotFound, `Method not found: ${msg.method}`);
  }
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  // Auth before anything else: no parsing, no activity for bad keys.
  let agent: Agent | null;
  try {
    agent = await authenticateAgent(req);
  } catch (err) {
    console.error("[mcp] auth failed:", err instanceof Error ? err.message : err);
    return json(rpcError(null, ERR.internal, "Authentication backend unavailable"), 500);
  }
  if (!agent) {
    return NextResponse.json(
      rpcError(
        null,
        ERR.unauthorized,
        "Unauthorized: missing, invalid or revoked agent key. Send Authorization: Bearer <key> or x-synapse-key: <key>.",
      ),
      {
        status: 401,
        headers: { "Cache-Control": "no-store", "WWW-Authenticate": 'Bearer realm="synapse"' },
      },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(rpcError(null, ERR.parse, "Parse error: body must be JSON"), 400);
  }

  try {
    if (Array.isArray(body)) {
      if (body.length === 0) return json(rpcError(null, ERR.invalidRequest, "Empty batch"), 400);
      const responses: JsonRpcResponse[] = [];
      for (const message of body) {
        const res = await handleMessage(agent, message);
        if (res) responses.push(res);
      }
      return responses.length > 0 ? json(responses) : new Response(null, { status: 202 });
    }

    const res = await handleMessage(agent, body);
    return res ? json(res) : new Response(null, { status: 202 });
  } catch (err) {
    console.error("[mcp] request failed:", err instanceof Error ? err.message : err);
    return json(rpcError(null, ERR.internal, "Internal error"), 500);
  }
}

function methodNotAllowed() {
  return NextResponse.json(
    { error: "Method not allowed. Use POST with JSON-RPC 2.0 (MCP streamable HTTP, JSON responses)." },
    { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } },
  );
}

export async function GET() {
  await connection(); // never prerender this handler
  return methodNotAllowed();
}

export async function DELETE() {
  return methodNotAllowed();
}
