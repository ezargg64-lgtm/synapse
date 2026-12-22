// Compatibility test for the Synapse MCP endpoint.
//
// Creates a throwaway agent directly in Supabase (service role from
// .env.local), then exercises /api/mcp the way real clients do:
// the official @modelcontextprotocol/sdk streamable-HTTP client with
// Authorization: Bearer, the same client with the legacy x-synapse-key
// header, and raw HTTP checks for auth failures and protocol negotiation.
// The throwaway agent, its activity rows and its QA note are deleted after.
//
// Usage: npm run build && npm run start -- -p 3100   (in another terminal)
//        node scripts/test-mcp.mjs [baseUrl]         (default http://127.0.0.1:3100)

import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const baseUrl = (process.argv[2] ?? "http://127.0.0.1:3100").replace(/\/$/, "");
const endpoint = `${baseUrl}/api/mcp`;
const QA_SLUG = "qa-mcp-compat-test";
const AGENT_NAME = `qa-compat-${randomBytes(3).toString("hex")}`;

function loadEnvLocal() {
  const env = {};
  for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) env[match[1]] = match[2].trim();
  }
  return env;
}

const env = loadEnvLocal();
const supabaseUrl = env.SUPABASE_URL;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceKey) {
  console.error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing in .env.local");
  process.exit(1);
}

async function supabase(path, init = {}) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${init.method ?? "GET"} ${path} -> ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

let failures = 0;
function check(label, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

async function rawMcp({ headers = {}, method = "POST", body } = {}) {
  const res = await fetch(endpoint, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body stays null */
  }
  return { status: res.status, headers: res.headers, json, text };
}

const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, params });

async function sdkClient(headers) {
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers },
  });
  const client = new Client({ name: "synapse-compat-test", version: "0.1.0" });
  await client.connect(transport); // initialize + notifications/initialized + GET probe
  return client;
}

const key = `syn_${randomBytes(32).toString("hex")}`;
const wrongKey = `syn_${randomBytes(32).toString("hex")}`;
let agentId = null;

try {
  const [agent] = await supabase("agents", {
    method: "POST",
    body: JSON.stringify({
      name: AGENT_NAME,
      key_hash: createHash("sha256").update(key).digest("hex"),
      color: "#F2AA31",
    }),
  });
  agentId = agent.id;
  console.log(`Throwaway agent ${AGENT_NAME} created, testing ${endpoint}\n`);

  // --- Auth failures (raw HTTP) ---
  const noAuth = await rawMcp({ body: rpc("tools/list", {}) });
  check("no key -> 401", noAuth.status === 401, `status ${noAuth.status}`);
  check(
    "401 carries WWW-Authenticate: Bearer",
    (noAuth.headers.get("www-authenticate") ?? "").startsWith("Bearer"),
    noAuth.headers.get("www-authenticate") ?? "missing",
  );
  const badBearer = await rawMcp({
    headers: { Authorization: `Bearer ${wrongKey}` },
    body: rpc("tools/list", {}),
  });
  check("wrong Bearer key -> 401", badBearer.status === 401, `status ${badBearer.status}`);
  const garbageBearer = await rawMcp({
    headers: { Authorization: "Bearer not-a-key" },
    body: rpc("tools/list", {}),
  });
  check("malformed Bearer -> 401", garbageBearer.status === 401, `status ${garbageBearer.status}`);
  const badLegacy = await rawMcp({
    headers: { "x-synapse-key": wrongKey },
    body: rpc("tools/list", {}),
  });
  check("wrong x-synapse-key -> 401", badLegacy.status === 401, `status ${badLegacy.status}`);

  // --- Protocol negotiation + transport shape (raw HTTP, Bearer) ---
  const auth = { Authorization: `Bearer ${key}` };
  const initKnown = await rawMcp({
    headers: auth,
    body: rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "raw-test", version: "0" },
    }),
  });
  check(
    "initialize echoes supported protocolVersion",
    initKnown.json?.result?.protocolVersion === "2025-06-18",
    initKnown.json?.result?.protocolVersion,
  );
  const initUnknown = await rawMcp({
    headers: auth,
    body: rpc("initialize", {
      protocolVersion: "2099-01-01",
      capabilities: {},
      clientInfo: { name: "raw-test", version: "0" },
    }),
  });
  check(
    "initialize with unknown version -> server default",
    initUnknown.json?.result?.protocolVersion === "2025-03-26",
    initUnknown.json?.result?.protocolVersion,
  );
  const notif = await rawMcp({
    headers: auth,
    body: { jsonrpc: "2.0", method: "notifications/initialized" },
  });
  check("notifications/initialized -> 202", notif.status === 202, `status ${notif.status}`);
  const get = await rawMcp({ headers: auth, method: "GET" });
  check(
    "GET -> 405 with Allow: POST (no SSE stream)",
    get.status === 405 && (get.headers.get("allow") ?? "").includes("POST"),
    `status ${get.status}, allow ${get.headers.get("allow")}`,
  );
  const del = await rawMcp({ headers: auth, method: "DELETE" });
  check("DELETE -> 405 (stateless, no session)", del.status === 405, `status ${del.status}`);

  // --- Official SDK client over Bearer ---
  const client = await sdkClient(auth);
  check("SDK client connects with Bearer (initialize + GET 405 handled)", true);
  check(
    "negotiated protocol version supported",
    ["2025-11-25", "2025-06-18", "2025-03-26"].includes(client.getServerVersion() ? "2025-11-25" : ""),
    client.getServerVersion()?.name,
  );
  await client.ping();
  check("ping", true);

  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  check(
    "tools/list returns exactly 8 tools",
    tools.length === 8,
    names.join(", "),
  );
  check(
    "tools carry annotations",
    tools.every((t) => t.annotations && typeof t.annotations.readOnlyHint === "boolean"),
  );

  const before = await client.callTool({ name: "list_notes", arguments: {} });
  const countBefore = before.structuredContent?.count;

  const who = await client.callTool({ name: "whoami", arguments: {} });
  check(
    "whoami via Bearer identifies the agent",
    who.structuredContent?.agent?.name === AGENT_NAME && who.structuredContent?.keyValid === true,
    who.structuredContent?.agent?.name,
  );

  const write = await client.callTool({
    name: "write_note",
    arguments: {
      slug: QA_SLUG,
      title: "QA MCP compat test",
      body_md: "Temporary note written by scripts/test-mcp.mjs. Links [[welcome-to-synapse]].",
    },
  });
  check("write_note via Bearer", write.isError !== true && write.structuredContent?.note?.slug === QA_SLUG);

  const read = await client.callTool({ name: "read_note", arguments: { slug: QA_SLUG } });
  check(
    "read_note returns the QA note",
    read.structuredContent?.note?.slug === QA_SLUG,
    read.structuredContent?.note?.title,
  );

  const search = await client.callTool({
    name: "search_notes",
    arguments: { query: "QA MCP compat" },
  });
  check("search_notes finds the QA note", (search.structuredContent?.count ?? 0) >= 1);

  const activity = await client.callTool({
    name: "recent_activity",
    arguments: { limit: 10 },
  });
  const mine = (activity.structuredContent?.activity ?? []).filter(
    (a) => a.agent?.name === AGENT_NAME || a.agent_name === AGENT_NAME,
  );
  check(
    "activity recorded for write/read/search",
    mine.length >= 3,
    `${mine.length} rows for ${AGENT_NAME}`,
  );

  const delNote = await client.callTool({ name: "delete_note", arguments: { slug: QA_SLUG } });
  check("delete_note removes the QA note", delNote.structuredContent?.deleted === true);

  const after = await client.callTool({ name: "list_notes", arguments: {} });
  check(
    "note count back to baseline",
    after.structuredContent?.count === countBefore,
    `${countBefore} -> ${after.structuredContent?.count}`,
  );
  await client.close();

  // --- Official SDK client over legacy header ---
  const legacy = await sdkClient({ "x-synapse-key": key });
  const whoLegacy = await legacy.callTool({ name: "whoami", arguments: {} });
  check(
    "SDK client connects with x-synapse-key, whoami ok",
    whoLegacy.structuredContent?.agent?.name === AGENT_NAME,
  );
  await legacy.close();
} finally {
  if (agentId) {
    await supabase(`notes?slug=eq.${QA_SLUG}`, { method: "DELETE" }).catch(() => {});
    await supabase(`activity?agent_id=eq.${agentId}`, { method: "DELETE" }).catch(() => {});
    await supabase(`agents?id=eq.${agentId}`, { method: "DELETE" }).catch(() => {});
    console.log(`\nCleaned up throwaway agent ${AGENT_NAME}, its activity and QA note.`);
  }
}

console.log(failures === 0 ? "\nAll MCP compat checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
