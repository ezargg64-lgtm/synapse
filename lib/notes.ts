import { z } from "zod";
import { getSupabase, type Activity, type Agent, type Note } from "./supabase";
import { SLUG_REGEX, parseWikilinks } from "./wikilinks";

// ---------- Schemas (shared by REST routes and MCP tools) ----------

export const slugSchema = z
  .string()
  .trim()
  .min(1, "slug is required")
  .max(120, "slug is too long")
  .regex(SLUG_REGEX, "slug must be lowercase letters, digits and single hyphens (e.g. my-note)");

export const folderSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(SLUG_REGEX, "folder must be lowercase letters, digits and single hyphens");

export const writeNoteSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(1, "title is required").max(200),
  body_md: z.string().max(200_000, "body_md is too long (max 200k chars)"),
  folder: folderSchema.optional(),
});
export type WriteNoteInput = z.infer<typeof writeNoteSchema>;

export const searchSchema = z.object({
  query: z.string().trim().min(1, "query is required").max(200),
});

export const listNotesSchema = z.object({
  folder: folderSchema.optional(),
});

export const activityLimitSchema = z.coerce.number().int().min(1).max(200).default(50);

export const DEFAULT_FOLDER = "brain";

// ---------- Result types ----------

export type NoteSummary = Pick<Note, "id" | "slug" | "title" | "folder" | "created_by" | "updated_at">;

export type SearchResult = NoteSummary & { snippet: string };

export type GraphNode = { slug: string; title: string; folder: string; linksIn: number };
export type GraphEdge = { from: string; to: string };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[] };

export type ActivityEntry = {
  id: number;
  action: Activity["action"];
  detail: string | null;
  created_at: string;
  agent: { id: string; name: string; color: string } | null;
  note: { id: string; slug: string; title: string } | null;
};

export type Backlink = { slug: string; title: string; folder: string };

const SUMMARY_COLUMNS = "id, slug, title, folder, created_by, updated_at";

function fail(context: string, message: string): never {
  throw new Error(`${context}: ${message}`);
}

// ---------- Queries ----------

export async function listNotes(folder?: string): Promise<NoteSummary[]> {
  let query = getSupabase()
    .from("notes")
    .select(SUMMARY_COLUMNS)
    .order("updated_at", { ascending: false })
    .limit(1000);
  if (folder) query = query.eq("folder", folder);
  const { data, error } = await query;
  if (error) fail("listNotes", error.message);
  return (data ?? []) as NoteSummary[];
}

export async function readNote(slug: string): Promise<Note | null> {
  const { data, error } = await getSupabase().from("notes").select("*").eq("slug", slug).maybeSingle();
  if (error) fail("readNote", error.message);
  return (data as Note | null) ?? null;
}

/** Escape LIKE wildcards so the user query is matched literally. */
function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function makeSnippet(body: string, query: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const idx = flat.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return flat.slice(0, 160);
  const start = Math.max(0, idx - 60);
  const end = Math.min(flat.length, idx + query.length + 100);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}

/** Case-insensitive match on title or body. Title matches rank first. */
export async function searchNotes(query: string): Promise<SearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const pattern = likePattern(q);
  const supabase = getSupabase();
  const columns = `${SUMMARY_COLUMNS}, body_md`;
  // Two queries instead of .or() so commas/parentheses in the query cannot break the filter.
  const [byTitle, byBody] = await Promise.all([
    supabase.from("notes").select(columns).ilike("title", pattern).order("updated_at", { ascending: false }).limit(50),
    supabase.from("notes").select(columns).ilike("body_md", pattern).order("updated_at", { ascending: false }).limit(50),
  ]);
  if (byTitle.error) fail("searchNotes", byTitle.error.message);
  if (byBody.error) fail("searchNotes", byBody.error.message);

  const seen = new Set<string>();
  const results: SearchResult[] = [];
  for (const row of [...(byTitle.data ?? []), ...(byBody.data ?? [])] as (NoteSummary & { body_md: string })[]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const { body_md, ...summary } = row;
    results.push({ ...summary, snippet: makeSnippet(body_md, q) });
  }
  return results.slice(0, 50);
}

/**
 * Create or update a note by slug, then recompute its outgoing links.
 * created_by is only set when the note is first created.
 */
export async function writeNote(
  agent: Pick<Agent, "id"> | null,
  input: WriteNoteInput,
): Promise<{ note: Note; created: boolean; links: string[] }> {
  const { slug, title, body_md } = writeNoteSchema.parse(input);
  const supabase = getSupabase();

  const existing = await readNote(slug);
  const folder = input.folder ?? existing?.folder ?? DEFAULT_FOLDER;
  let note: Note;

  if (existing) {
    const { data, error } = await supabase
      .from("notes")
      .update({ title, body_md, folder, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error) fail("writeNote", error.message);
    note = data as Note;
  } else {
    const { data, error } = await supabase
      .from("notes")
      .upsert(
        { slug, title, body_md, folder, created_by: agent?.id ?? null },
        { onConflict: "slug" },
      )
      .select("*")
      .single();
    if (error) fail("writeNote", error.message);
    note = data as Note;
  }

  // Recompute links: delete old, insert freshly parsed (self-links skipped).
  const links = parseWikilinks(body_md).filter((to) => to !== slug);
  const del = await supabase.from("links").delete().eq("from_note_id", note.id);
  if (del.error) fail("writeNote links", del.error.message);
  if (links.length > 0) {
    const ins = await supabase
      .from("links")
      .insert(links.map((to_slug) => ({ from_note_id: note.id, to_slug })));
    if (ins.error) fail("writeNote links", ins.error.message);
  }

  return { note, created: !existing, links };
}

/** Deletes the note (links cascade, activity keeps a null note_id). */
export async function deleteNote(slug: string): Promise<Note | null> {
  const { data, error } = await getSupabase().from("notes").delete().eq("slug", slug).select("*").maybeSingle();
  if (error) fail("deleteNote", error.message);
  return (data as Note | null) ?? null;
}

/** Nodes are notes; edges are wikilinks whose target note exists. */
export async function getGraph(): Promise<Graph> {
  const supabase = getSupabase();
  const [notesRes, linksRes] = await Promise.all([
    supabase.from("notes").select("id, slug, title, folder").order("slug").limit(5000),
    supabase.from("links").select("from_note_id, to_slug").limit(20000),
  ]);
  if (notesRes.error) fail("getGraph", notesRes.error.message);
  if (linksRes.error) fail("getGraph", linksRes.error.message);

  const notes = (notesRes.data ?? []) as Pick<Note, "id" | "slug" | "title" | "folder">[];
  const slugById = new Map(notes.map((n) => [n.id, n.slug]));
  const linksIn = new Map<string, number>(notes.map((n) => [n.slug, 0]));

  const edges: GraphEdge[] = [];
  for (const link of (linksRes.data ?? []) as { from_note_id: string; to_slug: string }[]) {
    const from = slugById.get(link.from_note_id);
    if (!from || !linksIn.has(link.to_slug) || from === link.to_slug) continue;
    edges.push({ from, to: link.to_slug });
    linksIn.set(link.to_slug, (linksIn.get(link.to_slug) ?? 0) + 1);
  }

  return {
    nodes: notes.map((n) => ({ slug: n.slug, title: n.title, folder: n.folder, linksIn: linksIn.get(n.slug) ?? 0 })),
    edges,
  };
}

/** Notes that link to the given slug. */
export async function getBacklinks(slug: string): Promise<Backlink[]> {
  const { data, error } = await getSupabase()
    .from("links")
    .select("notes!inner(slug, title, folder)")
    .eq("to_slug", slug);
  if (error) fail("getBacklinks", error.message);
  const rows = (data ?? []) as unknown as { notes: Backlink | Backlink[] | null }[];
  const out = new Map<string, Backlink>();
  for (const row of rows) {
    const n = Array.isArray(row.notes) ? row.notes[0] : row.notes;
    if (n && n.slug !== slug) out.set(n.slug, { slug: n.slug, title: n.title, folder: n.folder });
  }
  return [...out.values()].sort((a, b) => a.title.localeCompare(b.title));
}

// ---------- Activity ----------

const ACTIVITY_COLUMNS = "id, action, detail, created_at, agents(id, name, color), notes(id, slug, title)";

type One<T> = T | T[] | null;
type RawActivityRow = Pick<Activity, "id" | "action" | "detail" | "created_at"> & {
  agents: One<{ id: string; name: string; color: string }>;
  notes: One<{ id: string; slug: string; title: string }>;
};

function first<T>(value: One<T>): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function toEntry(row: RawActivityRow): ActivityEntry {
  return {
    id: row.id,
    action: row.action,
    detail: row.detail,
    created_at: row.created_at,
    agent: first(row.agents),
    note: first(row.notes),
  };
}

/** Latest activity, newest first, joined with agent name/color and note slug/title. */
export async function recentActivity(limit = 50): Promise<ActivityEntry[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 50, 1), 200);
  const { data, error } = await getSupabase()
    .from("activity")
    .select(ACTIVITY_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(safeLimit);
  if (error) fail("recentActivity", error.message);
  return ((data ?? []) as unknown as RawActivityRow[]).map(toEntry);
}

/** Activity touching one note, newest first. */
export async function noteActivity(noteId: string, limit = 20): Promise<ActivityEntry[]> {
  const { data, error } = await getSupabase()
    .from("activity")
    .select(ACTIVITY_COLUMNS)
    .eq("note_id", noteId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) fail("noteActivity", error.message);
  return ((data ?? []) as unknown as RawActivityRow[]).map(toEntry);
}

/** Most recent activity of one agent, or null. */
export async function lastAgentActivity(agentId: string): Promise<ActivityEntry | null> {
  const { data, error } = await getSupabase()
    .from("activity")
    .select(ACTIVITY_COLUMNS)
    .eq("agent_id", agentId)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) fail("lastAgentActivity", error.message);
  const rows = (data ?? []) as unknown as RawActivityRow[];
  return rows[0] ? toEntry(rows[0]) : null;
}
