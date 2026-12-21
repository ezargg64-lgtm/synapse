import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-only Supabase client. Uses the service role key, so this module must
// never be imported from a client component.

export type Agent = {
  id: string;
  name: string;
  key_hash: string;
  color: string;
  created_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
};

/** Agent row safe to send to the browser or to other agents. */
export type PublicAgent = Omit<Agent, "key_hash">;

export type Note = {
  id: string;
  slug: string;
  title: string;
  body_md: string;
  folder: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type Link = {
  id: string;
  from_note_id: string;
  to_slug: string;
  created_at: string;
};

export type ActivityAction =
  | "read"
  | "write"
  | "search"
  | "list"
  | "graph"
  | "delete";

export type Activity = {
  id: number;
  agent_id: string | null;
  action: ActivityAction;
  note_id: string | null;
  detail: string | null;
  created_at: string;
};

export const PUBLIC_AGENT_COLUMNS =
  "id, name, color, created_at, last_seen_at, revoked_at";

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("lib/supabase is server-only and must not run in the browser.");
  }
  if (client) return client;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const missing = [
    !url && "SUPABASE_URL",
    !key && "SUPABASE_SERVICE_ROLE_KEY",
  ].filter(Boolean);
  if (!url || !key) {
    throw new Error(
      `Supabase is not configured: missing ${missing.join(", ")}. Set it in .env.local or the deployment environment.`,
    );
  }

  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}
