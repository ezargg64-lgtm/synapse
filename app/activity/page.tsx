"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import AuthGuard, { useNow } from "@/components/AuthGuard";
import {
  actionBadgeColor,
  formatRelativeTime,
  formatShortTimestamp,
  safeHexColor,
  type ActivityEntry,
} from "@/components/types";

const POLL_INTERVAL_MS = 5000;

function ActivityFeed() {
  const now = useNow(15_000);
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);
  const [animateInitial, setAnimateInitial] = useState(true);
  const [initialIds, setInitialIds] = useState<Set<number> | null>(null);
  const hasLoadedOnceRef = useRef(false);

  const fetchActivity = useCallback(async (): Promise<ActivityEntry[]> => {
    const res = await fetch("/api/activity?limit=80", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(res.status === 401 ? "Unauthorized" : "Could not load activity feed.");
    }
    const data = (await res.json()) as { activity: ActivityEntry[] };
    return data.activity ?? [];
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const list = await fetchActivity();
        if (!active) return;
        if (!hasLoadedOnceRef.current) {
          setInitialIds(new Set(list.map((a) => a.id)));
          hasLoadedOnceRef.current = true;
          // Disable stagger replay after first-load entrance completes
          window.setTimeout(() => {
            if (active) setAnimateInitial(false);
          }, Math.min(list.length, 16) * 50 + 350);
        }
        setEntries(list);
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Network error loading activity.");
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [fetchActivity, refreshCount]);

  useEffect(() => {
    let active = true;
    const id = window.setInterval(() => {
      if (!hasLoadedOnceRef.current) return;
      void fetchActivity()
        .then((list) => {
          if (active) {
            setEntries(list);
            setError(null);
          }
        })
        .catch(() => {
          // Keep existing feed visible on transient poll errors
        });
    }, POLL_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [fetchActivity]);

  return (
    <div className="space-y-4 synapse-enter min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
            Activity
          </h1>
          <p className="text-xs sm:text-sm text-ink/70">
            Every read, write, search, and graph touch across your agents.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg bg-dark px-2.5 py-1.5 text-[11px] font-medium text-white">
          <span className="h-2 w-2 rounded-full bg-teal synapse-live-dot" />
          Live · 5s
        </span>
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

      <div className="rounded-2xl border border-border bg-surface overflow-hidden">
        {loading && entries.length === 0 ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 rounded-lg bg-muted synapse-skeleton" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-ink">No activity yet</p>
            <p className="mt-1 text-xs text-ink/70">
              When an agent calls an MCP tool, events will appear here automatically.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border/80">
            {entries.map((entry, idx) => {
              const isInitial = animateInitial && (initialIds?.has(entry.id) ?? false);
              return (
                <li
                  key={entry.id}
                  style={
                    isInitial
                      ? ({ "--stagger-index": Math.min(idx, 16) } as CSSProperties)
                      : undefined
                  }
                  className={`${
                    isInitial ? "synapse-stagger" : ""
                  } flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4 px-4 py-3 min-w-0 hover:bg-canvas-bg/70 transition-colors duration-200 ease-out`}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-ink/15"
                      style={{
                        backgroundColor: safeHexColor(entry.agent?.color, "#7CB3AE"),
                      }}
                    />
                    <span className="text-sm font-semibold text-ink">
                      {entry.agent?.name ?? "System"}
                    </span>
                    <span
                      className="rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink"
                      style={{ backgroundColor: actionBadgeColor(entry.action) }}
                    >
                      {entry.action}
                    </span>

                    {entry.note ? (
                      <Link
                        href={`/notes/${encodeURIComponent(entry.note.slug)}`}
                        className="truncate max-w-full sm:max-w-xs text-sm font-medium text-dark underline decoration-teal/60 underline-offset-2 hover:decoration-teal"
                      >
                        {entry.note.title}
                      </Link>
                    ) : entry.detail ? (
                      <span className="truncate max-w-full sm:max-w-sm text-xs text-ink/75 font-mono">
                        {entry.detail}
                      </span>
                    ) : null}

                    {entry.note && entry.detail && (
                      <span className="truncate max-w-full sm:max-w-[200px] text-xs text-ink/60 font-mono">
                        · {entry.detail}
                      </span>
                    )}
                  </div>

                  <time
                    dateTime={entry.created_at}
                    title={formatShortTimestamp(entry.created_at)}
                    className="shrink-0 font-mono text-[11px] text-ink/65"
                  >
                    {now === null ? "" : formatRelativeTime(entry.created_at, now)}
                  </time>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function ActivityPage() {
  return (
    <AuthGuard>
      <ActivityFeed />
    </AuthGuard>
  );
}
