"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import AuthGuard, { useNow } from "@/components/AuthGuard";
import BrainGraph, { type GlowTrigger } from "@/components/BrainGraph";
import {
  FOLDER_COLORS,
  actionBadgeColor,
  formatRelativeTime,
  safeHexColor,
  type ActivityEntry,
  type GraphResponse,
} from "@/components/types";

const POLL_INTERVAL_MS = 5000;

function BrainDashboard() {
  const now = useNow(15_000);
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [glowTriggers, setGlowTriggers] = useState<GlowTrigger[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);

  const seenActivityIdsRef = useRef<Set<number>>(new Set());
  const hasLoadedActivityRef = useRef(false);

  const loadGraph = useCallback(async () => {
    const res = await fetch("/api/graph", { cache: "no-store" });
    if (res.status === 401) {
      throw new Error("Unauthorized");
    }
    if (!res.ok) {
      throw new Error("Could not load graph");
    }
    const data = (await res.json()) as GraphResponse;
    setGraph(data);
  }, []);

  const loadActivity = useCallback(async (): Promise<ActivityEntry[]> => {
    const res = await fetch("/api/activity?limit=12", { cache: "no-store" });
    if (res.status === 401) {
      throw new Error("Unauthorized");
    }
    if (!res.ok) {
      throw new Error("Could not load activity");
    }
    const data = (await res.json()) as { activity: ActivityEntry[] };
    return data.activity ?? [];
  }, []);

  useEffect(() => {
    let active = true;

    const initialLoad = async () => {
      try {
        const [, initialActivity] = await Promise.all([loadGraph(), loadActivity()]);
        if (!active) return;

        seenActivityIdsRef.current = new Set(initialActivity.map((a) => a.id));
        hasLoadedActivityRef.current = true;
        setActivity(initialActivity);
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load brain data.");
      } finally {
        if (active) setLoading(false);
      }
    };

    void initialLoad();
    return () => {
      active = false;
    };
  }, [loadGraph, loadActivity, refreshCount]);

  // Poll /api/activity every 5s; trigger node glows on new touches
  useEffect(() => {
    let active = true;
    const poll = async () => {
      if (!hasLoadedActivityRef.current) return;
      try {
        const latest = await loadActivity();
        if (!active) return;

        const fresh = latest.filter((entry) => !seenActivityIdsRef.current.has(entry.id));
        if (fresh.length > 0) {
          for (const entry of fresh) {
            seenActivityIdsRef.current.add(entry.id);
          }

          const newGlows: GlowTrigger[] = fresh
            .filter((entry) => entry.note?.slug)
            .map((entry) => ({
              id: entry.id,
              slug: entry.note!.slug,
              color: safeHexColor(entry.agent?.color, "#24B3A7"),
            }));

          if (newGlows.length > 0) {
            setGlowTriggers((prev) => [...prev.slice(-30), ...newGlows]);
          }

          // Gently sync graph if a note was written or deleted
          if (fresh.some((entry) => entry.action === "write" || entry.action === "delete")) {
            void loadGraph().catch(() => {
              // Keep current graph visible on transient polling errors
            });
          }
        }

        setActivity(latest);
      } catch {
        // Keep current dashboard alive during transient network errors
      }
    };

    const id = window.setInterval(() => {
      void poll();
    }, POLL_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [loadActivity, loadGraph]);

  const folderEntries = Object.entries(FOLDER_COLORS);

  return (
    <div className="space-y-4 synapse-enter min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
            Brain
          </h1>
          <p className="text-xs sm:text-sm text-ink/70">
            {graph
              ? `${graph.nodes.length} notes · ${graph.edges.length} links · click a node to open`
              : "Shared note graph across agents"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink">
            {folderEntries.map(([folder, color]) => (
              <span key={folder} className="inline-flex items-center gap-1.5 capitalize">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: color }}
                />
                {folder}
              </span>
            ))}
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-lg bg-dark px-2.5 py-1.5 text-[11px] font-medium text-white">
            <span className="h-2 w-2 rounded-full bg-teal synapse-live-dot" />
            Live · 5s
          </span>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-accent px-4 py-3 text-sm font-medium text-ink synapse-fade-in"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setError(null);
              setRefreshCount((n) => n + 1);
            }}
            className="synapse-press rounded-md bg-ink px-3 py-1 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4 min-w-0">
        <div className="min-w-0">
          {loading && !graph ? (
            <div className="flex h-[420px] sm:h-[520px] w-full items-center justify-center rounded-2xl bg-dark text-white">
              <div className="flex items-center gap-2.5 text-sm synapse-skeleton">
                <span className="h-2.5 w-2.5 rounded-full bg-teal" />
                Loading graph…
              </div>
            </div>
          ) : (
            <BrainGraph
              nodes={graph?.nodes ?? []}
              edges={graph?.edges ?? []}
              glowTriggers={glowTriggers}
            />
          )}
        </div>

        <aside className="flex flex-col rounded-2xl border border-border bg-surface p-3.5 sm:p-4 min-w-0">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">Recent activity</h2>
            <Link
              href="/activity"
              className="synapse-press rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-ink hover:bg-light/50"
            >
              View all
            </Link>
          </div>

          {loading && activity.length === 0 ? (
            <div className="space-y-2.5 py-2">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-11 rounded-lg bg-muted synapse-skeleton"
                />
              ))}
            </div>
          ) : activity.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-canvas-bg px-3 py-6 text-center text-xs text-ink/70">
              No activity recorded yet.
            </div>
          ) : (
            <ul className="space-y-2 overflow-y-auto lg:max-h-[452px] min-w-0">
              {activity.slice(0, 10).map((entry, idx) => (
                <li
                  key={entry.id}
                  style={{ "--stagger-index": Math.min(idx, 10) } as React.CSSProperties}
                  className="synapse-stagger rounded-xl border border-border/80 bg-canvas-bg px-3 py-2 text-xs min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: safeHexColor(entry.agent?.color, "#7CB3AE"),
                        }}
                      />
                      <span className="truncate font-semibold text-ink">
                        {entry.agent?.name ?? "System"}
                      </span>
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink"
                        style={{ backgroundColor: actionBadgeColor(entry.action) }}
                      >
                        {entry.action}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-ink/60">
                      {now === null ? "" : formatRelativeTime(entry.created_at, now)}
                    </span>
                  </div>

                  {entry.note ? (
                    <Link
                      href={`/notes/${encodeURIComponent(entry.note.slug)}`}
                      className="mt-1 block truncate font-medium text-dark underline decoration-teal/60 underline-offset-2 hover:decoration-teal"
                    >
                      {entry.note.title}
                    </Link>
                  ) : entry.detail ? (
                    <p className="mt-1 truncate text-ink/70">{entry.detail}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <AuthGuard>
      <BrainDashboard />
    </AuthGuard>
  );
}
