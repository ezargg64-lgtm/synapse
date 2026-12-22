import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { lastAgentActivity, type ActivityEntry } from "./notes";
import {
  PUBLIC_AGENT_COLUMNS,
  getSupabase,
  type ActivityAction,
  type Agent,
  type PublicAgent,
} from "./supabase";

export const AGENT_KEY_HEADER = "x-synapse-key";
const KEY_PREFIX = "syn_";
const KEY_REGEX = /^syn_[0-9a-f]{64}$/;

/** New agent key: `syn_` + 32 random bytes as hex. Shown to the owner once. */
export function generateAgentKey(): string {
  return KEY_PREFIX + randomBytes(32).toString("hex");
}

/** SHA-256 hex of the key; this is what the database stores. */
export function hashAgentKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/**
 * Extract the agent key from a request. Two header styles are accepted so any
 * MCP client can connect without custom header support:
 *   Authorization: Bearer <key>   (Claude Code, Cursor, Antigravity, Hermes, ...)
 *   x-synapse-key: <key>          (original Synapse header, still supported)
 * The first candidate that looks like a Synapse key wins.
 */
export function extractAgentKey(req: Request): string | null {
  const bearer = req.headers.get("authorization")?.trim().match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const candidates = [req.headers.get(AGENT_KEY_HEADER)?.trim(), bearer];
  for (const candidate of candidates) {
    if (candidate && KEY_REGEX.test(candidate)) return candidate;
  }
  return null;
}

/**
 * Resolve the calling agent from the Authorization Bearer token or the
 * `x-synapse-key` header. Returns null for a missing, malformed, unknown or
 * revoked key.
 */
export async function authenticateAgent(req: Request): Promise<Agent | null> {
  const key = extractAgentKey(req);
  if (!key) return null;

  const { data, error } = await getSupabase()
    .from("agents")
    .select("*")
    .eq("key_hash", hashAgentKey(key))
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw new Error(`Agent lookup failed: ${error.message}`);
  return (data as Agent | null) ?? null;
}

/** Update agents.last_seen_at without writing an activity row. */
export async function touchAgent(agentId: string): Promise<void> {
  const { error } = await getSupabase()
    .from("agents")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", agentId);
  if (error) console.error("[agents] touch failed:", error.message);
}

/**
 * Record an activity row and bump the agent's last_seen_at.
 * Failures are logged, not thrown, so a logging hiccup never breaks a tool call.
 */
export async function logActivity(
  agentId: string,
  action: ActivityAction,
  noteId: string | null = null,
  detail: string | null = null,
): Promise<void> {
  const supabase = getSupabase();
  const [insert] = await Promise.all([
    supabase.from("activity").insert({
      agent_id: agentId,
      action,
      note_id: noteId,
      detail: detail ? detail.slice(0, 500) : null,
    }),
    touchAgent(agentId),
  ]);
  if (insert.error) console.error("[agents] activity insert failed:", insert.error.message);
}

// ---------- Owner-side agent management (never exposes key_hash) ----------

export const DEFAULT_AGENT_COLOR = "#24B3A7";

export const agentInputSchema = z.object({
  name: z.string().trim().min(1, "name is required").max(40),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "color must be a hex color like #24B3A7")
    .optional(),
});
export type AgentInput = z.infer<typeof agentInputSchema>;

export type AgentWithActivity = PublicAgent & { last_activity: ActivityEntry | null };

export function toPublicAgent(agent: Agent | PublicAgent): PublicAgent {
  return {
    id: agent.id,
    name: agent.name,
    color: agent.color,
    created_at: agent.created_at,
    last_seen_at: agent.last_seen_at,
    revoked_at: agent.revoked_at,
  };
}

export async function listAgents(): Promise<AgentWithActivity[]> {
  const { data, error } = await getSupabase()
    .from("agents")
    .select(PUBLIC_AGENT_COLUMNS)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`listAgents: ${error.message}`);
  const agents = (data ?? []) as PublicAgent[];
  return Promise.all(
    agents.map(async (a) => ({ ...toPublicAgent(a), last_activity: await lastAgentActivity(a.id) })),
  );
}

/**
 * Create an agent, or rotate the key of an existing agent with the same name.
 * Rotation also clears revoked_at. The plain key is returned once and never stored.
 */
export async function issueAgentKey(
  input: AgentInput,
): Promise<{ agent: PublicAgent; key: string; created: boolean }> {
  const { name, color } = agentInputSchema.parse(input);
  const supabase = getSupabase();
  const key = generateAgentKey();
  const key_hash = hashAgentKey(key);

  const existing = await supabase.from("agents").select("id").eq("name", name).maybeSingle();
  if (existing.error) throw new Error(`issueAgentKey: ${existing.error.message}`);

  if (existing.data) {
    const { data, error } = await supabase
      .from("agents")
      .update({ key_hash, revoked_at: null, ...(color ? { color } : {}) })
      .eq("id", (existing.data as { id: string }).id)
      .select(PUBLIC_AGENT_COLUMNS)
      .single();
    if (error) throw new Error(`issueAgentKey: ${error.message}`);
    return { agent: toPublicAgent(data as PublicAgent), key, created: false };
  }

  const { data, error } = await supabase
    .from("agents")
    .insert({ name, key_hash, color: color ?? DEFAULT_AGENT_COLOR })
    .select(PUBLIC_AGENT_COLUMNS)
    .single();
  if (error) throw new Error(`issueAgentKey: ${error.message}`);
  return { agent: toPublicAgent(data as PublicAgent), key, created: true };
}

/** Revoke an agent's key. Returns null when the agent does not exist. */
export async function revokeAgent(id: string): Promise<PublicAgent | null> {
  const { data, error } = await getSupabase()
    .from("agents")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .select(PUBLIC_AGENT_COLUMNS)
    .maybeSingle();
  if (error) throw new Error(`revokeAgent: ${error.message}`);
  return data ? toPublicAgent(data as PublicAgent) : null;
}
