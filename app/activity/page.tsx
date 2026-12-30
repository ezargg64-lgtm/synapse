"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import AuthGuard, { useNow } from "@/components/AuthGuard";
import { describeActivity, isQaNoiseEntry } from "@/components/activityFormat";
import { ActionBadge, AgentAvatar, LiveIndicator, PageHeader } from "@/components/ui";
import {
  formatRelativeTime,
  formatShortTimestamp,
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

  const dayLabel = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Earlier";
    if (now !== null) {
      const today = new Date(now);
      const yesterday = new Date(now - 86_400_000);
      if (d.toDateString() === today.toDateString()) return "Today";
      if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    }
    return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" }).format(d);
  };

  return (
    <div className="space-y-8 synapse-enter min-w-0">
      <PageHeader
        eyebrow="Agent telemetry"
        title="Activity"
        description="Every MCP tool call, attributed to the agent that made it. Updates every five seconds."
        actions={<LiveIndicator label="Live · 5s" />}
      />

      {/* Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div className="ui-segmented" role="group" aria-label="Filter by action">
            {ACTIONS.map((act) => (
              <button
                key={act}
                type="button"
                aria-pressed={actionFilter === act}
                onClick={() => setActionFilter(act)}
                className="ui-segment capitalize"
              >
                {act === "all" ? "All" : act}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="filter-agent" className="sr-only">
            Agent
          </label>
          <select
            id="filter-agent"
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="ui-input !min-h-[38px] !w-auto min-w-[160px] !text-[13px]"
          >
            <option value="all">All agents</option>
            {availableAgents.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          {qaCount > 0 && (
            <button
              type="button"
              aria-pressed={!hideQa}
              onClick={() => setHideQa((v) => !v)}
              className="ui-btn ui-btn-secondary !min-h-[38px]"
            >
              {hideQa ? `Show QA (${qaCount})` : `Hide QA (${qaCount})`}
            </button>
          )}

          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setAgentFilter("all");
                setActionFilter("all");
              }}
              className="ui-btn ui-btn-ghost !min-h-[38px]"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="ui-alert synapse-fade-in">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setError(null);
              setRefreshCount((n) => n + 1);
            }}
            className="ui-btn ui-btn-warn ui-btn-sm"
          >
            Retry
          </button>
        </div>
      )}

      <section className="ui-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-fg-3">Event stream</p>
          <p className="font-mono text-[11px] text-fg-3">
            {filteredEntries.length} / {entries.length}
          </p>
        </div>

        {loading && entries.length === 0 ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="ui-skeleton h-8 w-8 !rounded-[10px]" />
                <div className="flex-1 space-y-1.5">
                  <div className="ui-skeleton h-3 w-2/5" />
                  <div className="ui-skeleton h-3 w-3/5" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="text-sm font-medium text-fg">
              {hasActiveFilter ? "No events match these filters" : "No activity yet"}
            </p>
            <p className="mx-auto mt-1.5 max-w-sm text-[13px] text-fg-3">
              {hasActiveFilter
                ? "Try another agent or action, or clear the filters."
                : "When an agent calls an MCP tool, events will appear here automatically."}
            </p>
          </div>
        ) : (
          <ol>
            {filteredEntries.map((entry, idx) => {
              const isInitial = animateInitial && (initialIds?.has(entry.id) ?? false);
              const desc = describeActivity(entry);
              const label = dayLabel(entry.created_at);
              const showDay = idx === 0 || dayLabel(filteredEntries[idx - 1].created_at) !== label;
              return (
                <li key={entry.id}>
                  {showDay && (
                    <div className="border-b border-line bg-black/20 px-5 py-2 font-mono text-[10.5px] uppercase tracking-[0.14em] text-fg-3">
                      {label}
                    </div>
                  )}
                  <div
                    style={
                      isInitial
                        ? ({ "--stagger-index": Math.min(idx, 16) } as CSSProperties)
                        : undefined
                    }
                    className={`${
                      isInitial ? "synapse-stagger" : ""
                    } ui-row flex items-start gap-3.5 border-b border-line px-5 py-3.5 last:border-b-0 min-w-0`}
                  >
                    <AgentAvatar name={desc.actor} color={entry.agent?.color} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-6">
                        <span className="font-medium text-fg">{desc.actor}</span>
                        <span className="text-fg-2">{desc.verb}</span>
                        {desc.noteSlug && desc.target ? (
                          <Link
                            href={`/notes/${encodeURIComponent(desc.noteSlug)}`}
                            className="ui-link truncate max-w-full sm:max-w-xs font-medium"
                          >
                            {desc.target}
                          </Link>
                        ) : null}
                      </div>
                      {desc.extra && (
                        <p className="mt-0.5 truncate text-[13px] text-fg-3">{desc.extra}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">
                      <ActionBadge action={entry.action} />
                      <time
                        dateTime={entry.created_at}
                        title={formatShortTimestamp(entry.created_at)}
                        className="font-mono text-[11px] text-fg-3"
                      >
                        {now === null ? "" : formatRelativeTime(entry.created_at, now)}
                      </time>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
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
