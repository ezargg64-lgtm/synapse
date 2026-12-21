export type GraphNode = {
  slug: string;
  title: string;
  folder: string;
  linksIn: number;
};

export type GraphEdge = {
  from: string;
  to: string;
};

export type GraphResponse = {
  nodes: GraphNode[];
  edges: GraphEdge[];
};

export type ActivityAction = "read" | "write" | "search" | "list" | "graph" | "delete" | string;

export type ActivityEntry = {
  id: number;
  action: ActivityAction;
  detail: string | null;
  created_at: string;
  agent: { id: string; name: string; color: string } | null;
  note: { id: string; slug: string; title: string } | null;
};

export type AgentRecord = {
  id: string;
  name: string;
  color: string;
  created_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
  last_activity: ActivityEntry | null;
};

export type NoteRecord = {
  id: string;
  slug: string;
  title: string;
  body_md: string;
  folder: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type Backlink = {
  slug: string;
  title: string;
  folder: string;
};

export type NoteDetailResponse = {
  note: NoteRecord;
  backlinks: Backlink[];
  touches: ActivityEntry[];
};

export const FOLDER_COLORS: Record<string, string> = {
  brain: "#24B3A7",
  projects: "#F2AA31",
  research: "#7CB3AE",
};

const FALLBACK_FOLDER_PALETTE = ["#24B3A7", "#F2AA31", "#7CB3AE"];

export function folderColor(folder: string): string {
  const key = folder.toLowerCase();
  if (FOLDER_COLORS[key]) return FOLDER_COLORS[key];
  let hash = 0;
  for (let i = 0; i < folder.length; i += 1) {
    hash = (hash * 31 + folder.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_FOLDER_PALETTE[hash % FALLBACK_FOLDER_PALETTE.length];
}

export const ACTIVE_WINDOW_MS = 5 * 60 * 1000;

export function isAgentActive(lastSeenAt: string | null, revokedAt: string | null, nowMs: number): boolean {
  if (revokedAt || !lastSeenAt) return false;
  const ts = Date.parse(lastSeenAt);
  if (Number.isNaN(ts)) return false;
  return nowMs - ts <= ACTIVE_WINDOW_MS;
}

export function formatRelativeTime(iso: string | null, nowMs: number): string {
  if (!iso) return "never";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "unknown";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMo = Math.floor(diffDay / 30);
  return `${diffMo}mo ago`;
}

export function formatShortTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function safeHexColor(color: string | null | undefined, fallback = "#24B3A7"): string {
  if (!color) return fallback;
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : fallback;
}

export function actionBadgeColor(action: string): string {
  switch (action) {
    case "write":
      return "#F2AA31";
    case "read":
      return "#24B3A7";
    case "delete":
      return "#F2AA31";
    default:
      return "#7CB3AE";
  }
}

export const AUTH_CHANGE_EVENT = "synapse:auth-change";
export function notifyAuthChange(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
  }
}
