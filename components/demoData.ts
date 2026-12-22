import type { ActivityEntry, GraphEdge, GraphNode, GraphResponse } from "./types";

/**
 * Deterministic baseline matching supabase/seed.sql (3 agents, 14 notes, 24 links).
 * Used exclusively by the local synthetic benchmark / preview mode when requested,
 * never as a silent fallback masking real backend errors.
 */
export const SEED_GRAPH: GraphResponse = {
  nodes: [
    { slug: "welcome-to-synapse", title: "Welcome to Synapse", folder: "brain", linksIn: 5 },
    { slug: "how-agents-share-memory", title: "How agents share memory", folder: "brain", linksIn: 2 },
    { slug: "wikilinks-and-the-graph", title: "Wikilinks and the graph", folder: "brain", linksIn: 2 },
    { slug: "activity-and-attribution", title: "Activity and attribution", folder: "brain", linksIn: 3 },
    { slug: "agent-keys", title: "Agent keys", folder: "brain", linksIn: 2 },
    { slug: "folders-and-colors", title: "Folders and colors", folder: "brain", linksIn: 1 },
    { slug: "the-live-dashboard", title: "The live dashboard", folder: "projects", linksIn: 2 },
    { slug: "the-demo-scenario", title: "The demo scenario", folder: "projects", linksIn: 2 },
    { slug: "mcp-tools", title: "MCP tools", folder: "projects", linksIn: 1 },
    { slug: "security-notes", title: "Security notes", folder: "projects", linksIn: 1 },
    { slug: "roadmap", title: "Roadmap", folder: "projects", linksIn: 0 },
    { slug: "research-log", title: "Research log", folder: "research", linksIn: 2 },
    { slug: "example-research-entry", title: "Example research entry", folder: "research", linksIn: 1 },
    { slug: "weekly-summary", title: "Weekly summary", folder: "research", linksIn: 1 },
  ],
  edges: [
    { from: "welcome-to-synapse", to: "how-agents-share-memory" },
    { from: "welcome-to-synapse", to: "the-demo-scenario" },
    { from: "how-agents-share-memory", to: "wikilinks-and-the-graph" },
    { from: "how-agents-share-memory", to: "activity-and-attribution" },
    { from: "wikilinks-and-the-graph", to: "welcome-to-synapse" },
    { from: "wikilinks-and-the-graph", to: "folders-and-colors" },
    { from: "activity-and-attribution", to: "the-live-dashboard" },
    { from: "activity-and-attribution", to: "agent-keys" },
    { from: "agent-keys", to: "security-notes" },
    { from: "agent-keys", to: "activity-and-attribution" },
    { from: "the-live-dashboard", to: "the-demo-scenario" },
    { from: "the-demo-scenario", to: "welcome-to-synapse" },
    { from: "the-demo-scenario", to: "how-agents-share-memory" },
    { from: "mcp-tools", to: "activity-and-attribution" },
    { from: "folders-and-colors", to: "wikilinks-and-the-graph" },
    { from: "research-log", to: "example-research-entry" },
    { from: "research-log", to: "weekly-summary" },
    { from: "example-research-entry", to: "welcome-to-synapse" },
    { from: "example-research-entry", to: "research-log" },
    { from: "weekly-summary", to: "research-log" },
    { from: "weekly-summary", to: "the-live-dashboard" },
    { from: "security-notes", to: "agent-keys" },
    { from: "roadmap", to: "welcome-to-synapse" },
    { from: "roadmap", to: "mcp-tools" },
  ],
};

export function createSeedActivity(nowMs = Date.now()): ActivityEntry[] {
  const ago = (mins: number) => new Date(nowMs - mins * 60_000).toISOString();
  return [
    {
      id: 6,
      action: "read",
      detail: "seed",
      created_at: ago(4),
      agent: { id: "jarvis", name: "Jarvis", color: "#24B3A7" },
      note: { id: "n11", slug: "example-research-entry", title: "Example research entry" },
    },
    {
      id: 5,
      action: "write",
      detail: "seed",
      created_at: ago(12),
      agent: { id: "asep", name: "Asep", color: "#7CB3AE" },
      note: { id: "n12", slug: "weekly-summary", title: "Weekly summary" },
    },
    {
      id: 4,
      action: "search",
      detail: "seed: shared memory",
      created_at: ago(18),
      agent: { id: "asep", name: "Asep", color: "#7CB3AE" },
      note: null,
    },
    {
      id: 3,
      action: "write",
      detail: "seed",
      created_at: ago(24),
      agent: { id: "endro", name: "Endro", color: "#F2AA31" },
      note: { id: "n10", slug: "research-log", title: "Research log" },
    },
    {
      id: 2,
      action: "read",
      detail: "seed",
      created_at: ago(31),
      agent: { id: "endro", name: "Endro", color: "#F2AA31" },
      note: { id: "n1", slug: "welcome-to-synapse", title: "Welcome to Synapse" },
    },
    {
      id: 1,
      action: "write",
      detail: "seed",
      created_at: ago(42),
      agent: { id: "jarvis", name: "Jarvis", color: "#24B3A7" },
      note: { id: "n1", slug: "welcome-to-synapse", title: "Welcome to Synapse" },
    },
  ];
}

/**
 * Deterministic synthetic graph generator for load testing (e.g., 200 notes).
 */
export function generateSyntheticGraph(count = 200): GraphResponse {
  const folders = ["brain", "projects", "research"] as const;
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const linksIn = new Array<number>(count).fill(0);

  for (let i = 0; i < count; i += 1) {
    nodes.push({
      slug: `synth-note-${i + 1}`,
      title: `Memory node ${i + 1}`,
      folder: folders[i % folders.length],
      linksIn: 0,
    });
  }

  // Deterministic pseudo-random edges anchored around 12 hub nodes
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let i = 0; i < count; i += 1) {
    const hub = i % Math.min(12, count);
    if (i !== hub) {
      edges.push({ from: nodes[i].slug, to: nodes[hub].slug });
      linksIn[hub] += 1;
    }
    const extra = Math.floor(rand() * 2) + 1;
    for (let k = 0; k < extra; k += 1) {
      const target = Math.floor(rand() * count);
      if (target !== i) {
        edges.push({ from: nodes[i].slug, to: nodes[target].slug });
        linksIn[target] += 1;
      }
    }
  }

  for (let i = 0; i < count; i += 1) {
    nodes[i].linksIn = linksIn[i];
  }

  return { nodes, edges };
}
