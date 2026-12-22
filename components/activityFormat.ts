import type { ActivityEntry } from "./types";

const QA_NOISE_RE = /^(seed|qa|test|smoke|probe|debug|verify)([:_\-\s].*)?$/i;

/**
 * Filter out raw QA/seed internal labels so the Activity feed reads cleanly
 * in human language before demos. Preserves real search queries and notes.
 */
export function isInternalQaDetail(detail: string | null | undefined): boolean {
  if (!detail) return false;
  const trimmed = detail.trim();
  if (!trimmed) return true;
  if (/^seed$/i.test(trimmed)) return true;
  if (/^(qa|smoke|debug|probe)[\s:_-]/i.test(trimmed)) return true;
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) return true;
  return false;
}

/**
 * Returns true if an activity row is obvious QA test noise (used only when
 * the user toggles "Hide QA" / default clean feed view).
 */
export function isQaNoiseEntry(entry: ActivityEntry): boolean {
  const detail = entry.detail?.trim() ?? "";
  const slug = entry.note?.slug ?? "";
  if (slug.startsWith("qa-") || slug.startsWith("smoke-test-") || slug.startsWith("perf-")) {
    return true;
  }
  if (/^(qa|smoke|debug|probe)\b/i.test(detail) && !detail.toLowerCase().startsWith("seed")) {
    return true;
  }
  return false;
}

export function actionVerb(action: string): string {
  switch (action) {
    case "write":
      return "updated";
    case "read":
      return "read";
    case "search":
      return "searched";
    case "list":
      return "listed notes";
    case "graph":
      return "viewed the graph";
    case "delete":
      return "deleted";
    default:
      return action || "touched";
  }
}

export function humanizeDetail(entry: ActivityEntry): string | null {
  const raw = entry.detail?.trim();
  if (!raw) return null;

  // Strip benign "seed: <query>" prefix so seed data reads naturally
  if (/^seed\s*:\s*/i.test(raw)) {
    const cleaned = raw.replace(/^seed\s*:\s*/i, "").trim();
    if (!cleaned) return null;
    return entry.action === "search" ? `“${cleaned}”` : cleaned;
  }

  if (isInternalQaDetail(raw) || QA_NOISE_RE.test(raw) && !raw.includes(" ")) {
    return null;
  }

  // Convert key=value or "query=foo" into friendlier text
  if (/^query\s*=\s*/i.test(raw)) {
    return `“${raw.replace(/^query\s*=\s*/i, "").trim()}”`;
  }

  if (/^folder\s*=\s*/i.test(raw)) {
    return `in ${raw.replace(/^folder\s*=\s*/i, "").trim()}`;
  }

  return raw;
}

export function describeActivity(entry: ActivityEntry): {
  actor: string;
  verb: string;
  target: string | null;
  noteSlug: string | null;
  extra: string | null;
} {
  const actor = entry.agent?.name ?? "System";
  const verb = actionVerb(entry.action);
  const noteSlug = entry.note?.slug ?? null;
  const target = entry.note?.title ?? null;
  const extra = humanizeDetail(entry);

  return { actor, verb, target, noteSlug, extra };
}

/**
 * Strip a leading Markdown H1 if it duplicates the note's explicit title
 * so the note detail view never shows two identical titles stacked.
 */
export function stripDuplicateLeadingHeading(bodyMd: string, title: string): string {
  const normalizedTitle = title.trim().toLowerCase().replace(/\s+/g, " ");
  const match = bodyMd.match(/^\s*#\s+([^\n]+)\r?\n+/);
  if (!match) return bodyMd;
  const headingText = match[1].trim().replace(/#+\s*$/, "").toLowerCase().replace(/\s+/g, " ");
  if (headingText === normalizedTitle) {
    return bodyMd.slice(match[0].length);
  }
  return bodyMd;
}
