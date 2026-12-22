"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import AuthGuard, { useNow } from "@/components/AuthGuard";
import { describeActivity, isQaNoiseEntry } from "@/components/activityFormat";
import {
  actionBadgeColor,
  formatRelativeTime,
  formatShortTimestamp,
  safeHexColor,
  type ActivityEntry,
} from "@/components/types";

const POLL_INTERVAL_MS = 5000;
const ACTIONS = ["all", "write", "read", "search", "list", "graph", "delete"] as const;

function ActivityFeed() {
  const now = useNow(15_000);
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);
  const [animateInitial, setAnimateInitial] = useState(true);
  const [initialIds, setInitialIds] = useState<Set<number> | null>(null);
  const hasLoadedOnceRef = useRef(false);

  // Filters
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [hideQa, setHideQa] = useState(true);

  const fetchActivity = useCallback(async (): Promise<ActivityEntry[]> => {
    const res = await fetch("/api/activity?limit=120", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(
        res.status === 401
          ? "Your session expired. Please sign in again."
          : "Could not load the activity feed.",
      );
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
      if (!hasLoadedOnceRef.current || document.hidden) return;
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

  const availableAgents = useMemo(() => {
    const names = new Set<string>();
    for (const e of entries) {
      if (e.agent?.name) names.add(e.agent.name);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [entries]);

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (hideQa && isQaNoiseEntry(entry)) return false;
      if (agentFilter !== "all" && (entry.agent?.name ?? "System") !== agentFilter) return false;
      if (actionFilter !== "all" && entry.action !== actionFilter) return false;
      return true;
    });
  }, [entries, hideQa, agentFilter, actionFilter]);

  const qaCount = useMemo(
    () => entries.filter((e) => isQaNoiseEntry(e)).length,
    [entries],
  );

  const hasActiveFilter = agentFilter !== "all" || actionFilter !== "all";

  return (
    <div className="space-y-4 synapse-enter min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
            Activity
          </h1>
          <p className="text-xs sm:text-sm text-ink/70">
            Showing {filteredEntries.length} of {entries.length} events across your agents.
          </p>
        </div>

        <span className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] bg-dark px-3 text-xs font-medium text-white">
          <span className="h-2 w-2 rounded-full bg-teal synapse-live-dot" />
          Live · 5s
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-[12px] border border-border bg-surface p-3.5">
        <div className="flex flex-col gap-1 min-w-[140px] flex-1 sm:flex-none">
          <label htmlFor="filter-agent" className="text-xs font-medium text-ink">
            Agent
          </label>
          <select
            id="filter-agent"
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="min-h-[40px] rounded-[8px] border border-border bg-canvas-bg px-3 text-sm text-ink outline-none focus:border-teal"
          >
            <option value="all">All agents</option>
            {availableAgents.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1 min-w-[140px] flex-1 sm:flex-none">
          <label htmlFor="filter-action" className="text-xs font-medium text-ink">
            Action
          </label>
          <select
            id="filter-action"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="min-h-[40px] rounded-[8px] border border-border bg-canvas-bg px-3 text-sm text-ink capitalize outline-none focus:border-teal"
          >
            {ACTIONS.map((act) => (
              <option key={act} value={act} className="capitalize">
                {act === "all" ? "All actions" : act}
              </option>
            ))}
          </select>
        </div>

        {qaCount > 0 && (
          <button
            type="button"
            onClick={() => setHideQa((v) => !v)}
            className={`synapse-press min-h-[40px] rounded-[8px] border px-3 text-xs font-medium cursor-pointer ${
              hideQa
                ? "border-teal bg-teal/15 text-ink"
                : "border-border bg-canvas-bg text-ink/80"
            }`}
          >
            {hideQa ? `QA hidden (${qaCount})` : `Showing QA (${qaCount})`}
          </button>
        )}

        {hasActiveFilter && (
          <button
            type="button"
            onClick={() => {
              setAgentFilter("all");
              setActionFilter("all");
            }}
            className="synapse-press min-h-[40px] rounded-[8px] border border-border px-3 text-xs font-medium text-ink hover:bg-muted cursor-pointer"
          >
            Clear filters
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-accent px-4 py-3 text-sm font-medium text-ink synapse-fade-in"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setError(null);
              setRefreshCount((n) => n + 1);
            }}
            className="synapse-press min-h-[40px] rounded-[8px] bg-ink px-4 text-xs font-semibold text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <div className="rounded-[16px] border border-border bg-surface overflow-hidden">
        {loading && entries.length === 0 ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 rounded-[8px] bg-muted synapse-skeleton" />
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-ink">
              {hasActiveFilter ? "No events match these filters" : "No activity yet"}
            </p>
            <p className="mt-1 text-xs text-ink/70">
              {hasActiveFilter
                ? "Try selecting another agent or clearing your filters."
                : "When an agent calls an MCP tool, events will appear here automatically."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border/80">
            {filteredEntries.map((entry, idx) => {
              const isInitial = animateInitial && (initialIds?.has(entry.id) ?? false);
              const desc = describeActivity(entry);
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
                  } flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4 px-4 py-3.5 min-w-0 hover:bg-canvas-bg/70 transition-colors duration-200 ease-out`}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0 text-sm">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-ink/15"
                      style={{
                        backgroundColor: safeHexColor(entry.agent?.color, "#7CB3AE"),
                      }}
                    />
                    <span className="font-semibold text-ink">{desc.actor}</span>
                    <span
                      className="rounded-[6px] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink"
                      style={{ backgroundColor: actionBadgeColor(entry.action) }}
                    >
                      {entry.action}
                    </span>

                    <span className="text-ink/80">{desc.verb}</span>

                    {desc.noteSlug && desc.target ? (
                      <Link
                        href={`/notes/${encodeURIComponent(desc.noteSlug)}`}
                        className="truncate max-w-full sm:max-w-xs font-medium text-dark underline decoration-teal/70 underline-offset-2 hover:decoration-teal"
                      >
                        {desc.target}
                      </Link>
                    ) : null}

                    {desc.extra && (
                      <span className="truncate max-w-full sm:max-w-sm text-xs text-ink/70">
                        {desc.extra}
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
