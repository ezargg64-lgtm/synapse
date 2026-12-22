import { z } from "zod";
import { logActivity, toPublicAgent } from "./agents";
import {
  getBacklinks,
  getGraph,
  listNotesSchema,
  listNotes,
  readNote,
  recentActivity,
  searchNotes,
  searchSchema,
  slugSchema,
  writeNote,
  writeNoteSchema,
  deleteNote,
} from "./notes";
import type { Agent } from "./supabase";

// MCP tool registry. The route handler (app/api/mcp/route.ts) speaks JSON-RPC;
// this module owns the tool list, input validation and activity logging.

type JsonSchema = {
  type: "object";
  properties: Record<string, { type: string; description: string; minimum?: number; maximum?: number }>;
  required?: string[];
  additionalProperties?: boolean;
};

type ToolAnnotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
};

type ToolDef = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  annotations?: ToolAnnotations;
  run: (agent: Agent, args: unknown) => Promise<unknown>;
};

export class ToolError extends Error {}

const slugArg = z.object({ slug: slugSchema });
const recentArgs = z.object({ limit: z.number().int().min(1).max(200).optional() });

const tools: ToolDef[] = [
  {
    name: "search_notes",
    description: "Search the shared brain. Case-insensitive match on note title and body. Returns slugs, titles and snippets.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Text to look for in titles and bodies." } },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(agent, args) {
      const { query } = searchSchema.parse(args);
      const results = await searchNotes(query);
      await logActivity(agent.id, "search", null, query);
      return { query, count: results.length, results };
    },
  },
  {
    name: "read_note",
    description: "Read one note by slug: full Markdown body plus the notes that link to it (backlinks).",
    inputSchema: {
      type: "object",
      properties: { slug: { type: "string", description: "Note slug, e.g. welcome-to-synapse." } },
      required: ["slug"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(agent, args) {
      const { slug } = slugArg.parse(args);
      const note = await readNote(slug);
      if (!note) throw new ToolError(`Note not found: ${slug}`);
      const backlinks = await getBacklinks(slug);
      await logActivity(agent.id, "read", note.id, slug);
      return { note, backlinks };
    },
  },
  {
    name: "write_note",
    description:
      "Create or update a note by slug. Link other notes with [[slug]] or [[slug|label]]; links are recomputed on every write.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Lowercase slug, letters/digits/hyphens, e.g. project-plan." },
        title: { type: "string", description: "Human-readable title." },
        body_md: { type: "string", description: "Markdown body. Use [[slug]] wikilinks to connect notes." },
        folder: { type: "string", description: "Optional folder slug (default 'brain', or the note's current folder)." },
      },
      required: ["slug", "title", "body_md"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(agent, args) {
      const input = writeNoteSchema.parse(args);
      const { note, created, links } = await writeNote(agent, input);
      await logActivity(agent.id, "write", note.id, note.slug);
      return {
        created,
        note: { id: note.id, slug: note.slug, title: note.title, folder: note.folder, updated_at: note.updated_at },
        links,
      };
    },
  },
  {
    name: "list_notes",
    description: "List notes (slug, title, folder, updated_at), newest first. Optionally filter by folder.",
    inputSchema: {
      type: "object",
      properties: { folder: { type: "string", description: "Optional folder slug to filter by." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(agent, args) {
      const { folder } = listNotesSchema.parse(args ?? {});
      const notes = await listNotes(folder);
      await logActivity(agent.id, "list", null, folder ?? "all");
      return { folder: folder ?? null, count: notes.length, notes };
    },
  },
  {
    name: "get_graph",
    description: "Get the brain graph: nodes are notes (with incoming link counts), edges are wikilinks between existing notes.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(agent) {
      const graph = await getGraph();
      await logActivity(agent.id, "graph", null, `${graph.nodes.length} nodes, ${graph.edges.length} edges`);
      return graph;
    },
  },
  {
    name: "recent_activity",
    description: "Recent reads and writes by all agents, newest first.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", description: "How many entries (1-200, default 20).", minimum: 1, maximum: 200 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(agent, args) {
      const { limit = 20 } = recentArgs.parse(args ?? {});
      const activity = await recentActivity(limit);
      await logActivity(agent.id, "list", null, `recent_activity limit=${limit}`);
      return { count: activity.length, activity };
    },
  },
  {
    name: "whoami",
    description: "Return the agent identity for the key in use. Confirms the key is valid.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(agent) {
      return { agent: toPublicAgent(agent), keyValid: true };
    },
  },
  {
    name: "delete_note",
    description: "Delete a note by slug. Its outgoing links are removed; activity history is kept.",
    inputSchema: {
      type: "object",
      properties: { slug: { type: "string", description: "Slug of the note to delete." } },
      required: ["slug"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    async run(agent, args) {
      const { slug } = slugArg.parse(args);
      const deleted = await deleteNote(slug);
      if (!deleted) throw new ToolError(`Note not found: ${slug}`);
      // The note row is gone, so note_id stays null; the slug is kept in detail.
      await logActivity(agent.id, "delete", null, slug);
      return { deleted: true, slug, title: deleted.title };
    },
  },
];

const toolsByName = new Map(tools.map((t) => [t.name, t]));

export function listTools() {
  return tools.map(({ name, description, inputSchema, annotations }) => ({
    name,
    description,
    inputSchema,
    ...(annotations ? { annotations } : {}),
  }));
}

export function hasTool(name: string): boolean {
  return toolsByName.has(name);
}

export type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

/** Run a tool. Validation and execution failures become `isError` results, never throws. */
export async function callTool(agent: Agent, name: string, args: unknown): Promise<ToolResult> {
  const tool = toolsByName.get(name);
  if (!tool) return toolError(`Unknown tool: ${name}`);
  try {
    const result = await tool.run(agent, args ?? {});
    // Text content for every client, structuredContent for clients that parse it.
    const structured =
      typeof result === "object" && result !== null && !Array.isArray(result)
        ? { structuredContent: result as Record<string, unknown> }
        : {};
    return { content: [{ type: "text", text: JSON.stringify(result) }], ...structured };
  } catch (err) {
    if (err instanceof z.ZodError) {
      const details = err.issues.map((i) => `${i.path.join(".") || "arguments"}: ${i.message}`).join("; ");
      return toolError(`Invalid arguments for ${name}: ${details}`);
    }
    if (err instanceof ToolError) return toolError(err.message);
    console.error(`[mcp] tool ${name} failed:`, err instanceof Error ? err.message : err);
    return toolError(`Tool ${name} failed due to a server error. Try again.`);
  }
}

function toolError(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}
