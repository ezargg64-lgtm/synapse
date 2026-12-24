"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import AuthGuard, { useNow } from "@/components/AuthGuard";
import BrainGraph from "@/components/BrainGraph";
import type { GlowTrigger } from "@/components/BrainGraph3D";
import MarkdownView from "@/components/MarkdownView";
import {
  describeActivity,
  isQaNoiseEntry,
  stripDuplicateLeadingHeading,
} from "@/components/activityFormat";
import {
  FOLDER_COLORS,
  actionBadgeColor,
  folderColor,
  formatRelativeTime,
  safeHexColor,
  type ActivityEntry,
  type GraphNode,
  type GraphResponse,
  type NoteDetailResponse,
} from "@/components/types";

const BrainGraph3D = dynamic(() => import("@/components/BrainGraph3D"), {
  ssr: false,
  loading: () => (
    <div
      className="flex h-full w-full items-center justify-center text-white"
      style={{
        background:
          "radial-gradient(circle at 46% 48%, rgba(14, 68, 64, 0.96) 0%, rgba(8, 30, 28, 0.98) 42%, rgba(4, 9, 9, 1) 100%)",
      }}
    >
      <div className="flex items-center gap-2.5 rounded-full border border-light/25 bg-[#061514]/75 px-4 py-2 text-xs text-white backdrop-blur-md">
        <span className="h-2 w-2 rounded-full bg-teal synapse-live-dot" />
        Loading 3D brain…
      </div>
    </div>
  ),
});

const POLL_INTERVAL_MS = 5000;

function BrainDashboard() {
  const now = useNow(15_000);
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [glowTriggers, setGlowTriggers] = useState<GlowTrigger[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);

  // Renderer flag: 3D by default; legacy 2D fallback available behind toggle or WebGL error
  const [use2DFallback, setUse2DFallback] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);

  // Selection & inline note preview state
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [noteDetail, setNoteDetail] = useState<NoteDetailResponse | null>(null);
  const [noteLoading, setNoteLoading] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const seenActivityIdsRef = useRef<Set<number>>(new Set());
  const hasLoadedActivityRef = useRef(false);

  // Respect ?renderer=2d flag on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("renderer") === "2d") {
      const id = window.setTimeout(() => setUse2DFallback(true), 0);
      return () => window.clearTimeout(id);
    }
  }, []);

  const loadGraph = useCallback(async () => {
    const res = await fetch("/api/graph", { cache: "no-store" });
    if (res.status === 401) throw new Error("Your session expired. Please sign in again.");
    if (!res.ok) throw new Error("Could not load the note graph.");
    const data = (await res.json()) as GraphResponse;
    setGraph(data);
  }, []);

  const loadActivity = useCallback(async (): Promise<ActivityEntry[]> => {
    const res = await fetch("/api/activity?limit=16", { cache: "no-store" });
    if (res.status === 401) throw new Error("Your session expired. Please sign in again.");
    if (!res.ok) throw new Error("Could not load recent activity.");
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

  // Poll /api/activity every 5s; trigger node glows and fiber pulses on new touches
  useEffect(() => {
    let active = true;
    const poll = async () => {
      if (!hasLoadedActivityRef.current || document.hidden) return;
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
              color: safeHexColor(entry.agent?.color, "#F2AA31"),
            }));

          if (newGlows.length > 0) {
            setGlowTriggers((prev) => [...prev.slice(-30), ...newGlows]);
          }

          if (fresh.some((entry) => entry.action === "write" || entry.action === "delete")) {
            void loadGraph().catch(() => {
              // Keep current graph visible during transient polling errors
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

  // Fetch inline note preview whenever a node is selected
  useEffect(() => {
    if (!selectedNode) return;

    let active = true;

    const fetchDetail = async () => {
      setNoteLoading(true);
      setNoteError(null);
      try {
        const res = await fetch(`/api/notes/${encodeURIComponent(selectedNode.slug)}`, {
          cache: "no-store",
        });
        if (!active) return;
        if (res.status === 404) {
          setNoteError("This note no longer exists.");
          setNoteDetail(null);
          return;
        }
        if (!res.ok) {
          setNoteError("Could not load this note.");
          setNoteDetail(null);
          return;
        }
        const data = (await res.json()) as NoteDetailResponse;
        if (active) setNoteDetail(data);
      } catch {
        if (active) {
          setNoteError("Network error while loading this note.");
          setNoteDetail(null);
        }
      } finally {
        if (active) setNoteLoading(false);
      }
    };

    const timer = window.setTimeout(() => {
      void fetchDetail();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [selectedNode]);

  const cleanActivity = useMemo(
    () => activity.filter((e) => !isQaNoiseEntry(e)),
    [activity],
  );

  const titleBySlug = useMemo(() => {
    const map: Record<string, string> = {};
    for (const n of graph?.nodes ?? []) {
      map[n.slug] = n.title;
    }
    return map;
  }, [graph]);

  const sortedNotes = useMemo(() => {
    return [...(graph?.nodes ?? [])].sort((a, b) => {
      if (b.linksIn !== a.linksIn) return b.linksIn - a.linksIn;
      return a.title.localeCompare(b.title);
    });
  }, [graph]);

  const folderEntries = Object.entries(FOLDER_COLORS);
  const showing2D = use2DFallback || webglFailed;

  const handleClosePreview = () => {
    setSelectedNode(null);
    setNoteDetail(null);
    setNoteError(null);
    setNoteLoading(false);
    setResetSignal((n) => n + 1);
  };

  const handleResetView = () => {
    setSelectedNode(null);
    setNoteDetail(null);
    setNoteError(null);
    setNoteLoading(false);
    setResetSignal((n) => n + 1);
  };

  const handleSelectNode = useCallback((node: GraphNode | null) => {
    setSelectedNode(node);
    if (!node) {
      setNoteDetail(null);
      setNoteError(null);
      setNoteLoading(false);
    }
  }, []);

  const handleWebGLError = useCallback(() => {
    setWebglFailed(true);
  }, []);

  return (
    <div className="relative flex flex-col lg:block min-h-[100dvh] w-full text-white overflow-x-hidden">
      {/* Fullscreen 3D hologram stage (or flagged 2D fallback) */}
      <div className="relative h-[58dvh] min-h-[360px] max-h-[540px] lg:fixed lg:inset-0 lg:h-auto lg:max-h-none w-full pt-[98px] sm:pt-[56px] lg:pt-0">
        <div className="holo-stage absolute inset-0">
          <div className="relative z-[2] h-full w-full">
            {loading && !graph ? (
              <div className="flex h-full w-full items-center justify-center">
                <div className="flex items-center gap-2.5 rounded-full border border-teal/25 bg-[#04100f]/75 px-4 py-2 text-xs text-white backdrop-blur-md">
                  <span className="h-2 w-2 rounded-full bg-teal synapse-live-dot" />
                  Loading brain graph…
                </div>
              </div>
            ) : showing2D ? (
              <BrainGraph
                nodes={graph?.nodes ?? []}
                edges={graph?.edges ?? []}
                glowTriggers={glowTriggers}
              />
            ) : (
              <BrainGraph3D
                nodes={graph?.nodes ?? []}
                edges={graph?.edges ?? []}
                glowTriggers={glowTriggers}
                selectedSlug={selectedNode?.slug ?? null}
                onSelectNode={handleSelectNode}
                resetSignal={resetSignal}
                onWebGLError={handleWebGLError}
              />
            )}
          </div>
        </div>

        {/* Error toast */}
        {error && (
          <div
            role="alert"
            className="absolute top-[106px] sm:top-[68px] left-3 right-3 lg:right-auto lg:max-w-md z-30 flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-accent px-4 py-3 text-sm font-medium text-ink shadow-lg synapse-fade-in"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setError(null);
                setRefreshCount((n) => n + 1);
              }}
              className="synapse-press min-h-[40px] sm:min-h-[34px] rounded-[8px] bg-ink px-3.5 text-xs font-semibold text-white cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Desktop floating bottom-left legend & view controls */}
        <div className="hidden lg:flex fixed bottom-5 left-5 z-20 flex-col gap-2">
          <div className="synapse-glass rounded-[12px] px-3.5 py-3 text-xs text-white min-w-[200px]">
            <div className="flex flex-col gap-1.5">
              {folderEntries.map(([folder, color]) => (
                <div key={folder} className="flex items-center gap-2 capitalize">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <span className="text-white/90">{folder}</span>
                </div>
              ))}
            </div>
            <div className="mt-2.5 pt-2 border-t border-light/15 text-[11px] text-white/70 font-mono">
              {graph ? `${graph.nodes.length} notes · ${graph.edges.length} links` : "Loading…"}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetView}
              className="synapse-press synapse-glass min-h-[36px] rounded-[8px] px-3 text-xs font-medium text-white/90 hover:text-white hover:border-teal/60 cursor-pointer"
            >
              Reset view
            </button>
            <button
              type="button"
              onClick={() => setUse2DFallback((v) => !v)}
              disabled={webglFailed}
              className="synapse-press synapse-glass min-h-[36px] rounded-[8px] px-3 text-xs font-medium text-white/85 hover:text-white hover:border-teal/60 disabled:opacity-50 cursor-pointer"
              title={webglFailed ? "WebGL unavailable — using 2D fallback" : "Toggle 2D fallback"}
            >
              {showing2D ? "2D fallback" : "Switch to 2D"}
            </button>
          </div>
        </div>
      </div>

      {/* Desktop floating right liquid-glass drawer: Activity or Note Preview */}
      <aside className="hidden lg:flex fixed top-[72px] right-5 bottom-5 z-20 w-[320px] flex-col rounded-[16px] synapse-glass overflow-hidden">
        {selectedNode ? (
          <div className="flex h-full flex-col min-h-0 synapse-fade-in">
            <div className="flex items-center justify-between gap-2 border-b border-light/15 px-4 py-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/85 capitalize">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: folderColor(selectedNode.folder) }}
                />
                {selectedNode.folder}
              </span>
              <button
                type="button"
                onClick={handleClosePreview}
                className="synapse-press min-h-[32px] rounded-[8px] border border-light/25 px-2.5 text-xs font-medium text-white hover:bg-white/10 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 min-h-0">
              <div>
                <h2 className="text-lg font-semibold leading-snug tracking-tight text-white">
                  {selectedNode.title}
                </h2>
                <p className="mt-1 text-xs text-white/65">
                  {selectedNode.linksIn} incoming {selectedNode.linksIn === 1 ? "link" : "links"}
                </p>
              </div>

              {noteLoading ? (
                <div className="space-y-2">
                  <div className="h-4 w-3/4 rounded-[8px] bg-white/10 synapse-skeleton" />
                  <div className="h-4 w-full rounded-[8px] bg-white/10 synapse-skeleton" />
                  <div className="h-4 w-5/6 rounded-[8px] bg-white/10 synapse-skeleton" />
                </div>
              ) : noteError ? (
                <div role="alert" className="rounded-[12px] bg-accent px-3 py-2.5 text-xs font-medium text-ink">
                  {noteError}
                </div>
              ) : noteDetail ? (
                <>
                  <div className="text-sm">
                    <MarkdownView
                      variant="dark"
                      content={stripDuplicateLeadingHeading(
                        noteDetail.note.body_md,
                        noteDetail.note.title,
                      )}
                      titleBySlug={titleBySlug}
                    />
                  </div>

                  {noteDetail.backlinks.length > 0 && (
                    <div className="pt-3 border-t border-light/15 space-y-2">
                      <h3 className="text-xs font-semibold text-white/80">
                        Referenced by ({noteDetail.backlinks.length})
                      </h3>
                      <ul className="space-y-1.5">
                        {noteDetail.backlinks.map((bl) => (
                          <li key={bl.slug}>
                            <button
                              type="button"
                              onClick={() => {
                                const match = graph?.nodes.find((n) => n.slug === bl.slug);
                                if (match) setSelectedNode(match);
                              }}
                              className="synapse-press flex w-full items-center gap-2 rounded-[8px] border border-light/20 bg-white/5 px-2.5 py-2 text-left text-xs text-white/90 hover:border-teal/60 cursor-pointer"
                            >
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: folderColor(bl.folder) }}
                              />
                              <span className="truncate">{bl.title}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            <div className="border-t border-light/15 px-4 py-3">
              <Link
                href={`/notes/${encodeURIComponent(selectedNode.slug)}`}
                className="synapse-press flex min-h-[40px] w-full items-center justify-center rounded-[8px] bg-teal px-3 text-xs font-semibold text-ink hover:opacity-90"
              >
                Open full note
              </Link>
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col min-h-0">
            <div className="flex items-center justify-between gap-2 border-b border-light/15 px-4 py-3">
              <h2 className="text-sm font-semibold text-white">Activity</h2>
              <Link
                href="/activity"
                className="synapse-press rounded-[8px] border border-light/25 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white/90 hover:bg-white/10"
              >
                View all
              </Link>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 min-h-0">
              {loading && cleanActivity.length === 0 ? (
                <div className="space-y-2">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-14 rounded-[12px] bg-white/10 synapse-skeleton" />
                  ))}
                </div>
              ) : cleanActivity.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-light/25 px-3 py-8 text-center text-xs text-white/70">
                  No agent activity yet.
                </div>
              ) : (
                <ul className="space-y-2">
                  {cleanActivity.slice(0, 8).map((entry, idx) => {
                    const desc = describeActivity(entry);
                    const isLatest = idx === 0;
                    return (
                      <li
                        key={entry.id}
                        style={{ "--stagger-index": Math.min(idx, 8) } as CSSProperties}
                        className={`synapse-stagger rounded-[12px] border px-3 py-2.5 text-xs ${
                          isLatest
                            ? "border-accent/65 bg-accent/14"
                            : "border-light/18 bg-white/[0.04]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: safeHexColor(entry.agent?.color, "#7CB3AE"),
                              }}
                            />
                            <span className="truncate font-semibold text-white">
                              {desc.actor}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[10px] text-white/60">
                            {now === null ? "" : formatRelativeTime(entry.created_at, now)}
                          </span>
                        </div>
                        <p className="mt-1 text-white/85 leading-snug">
                          {desc.verb}
                          {desc.target ? (
                            <>
                              {" "}
                              <button
                                type="button"
                                onClick={() => {
                                  if (!desc.noteSlug) return;
                                  const match = graph?.nodes.find((n) => n.slug === desc.noteSlug);
                                  if (match) setSelectedNode(match);
                                }}
                                className="font-medium text-teal hover:underline cursor-pointer text-left"
                              >
                                {desc.target}
                              </button>
                            </>
                          ) : desc.extra ? (
                            <span className="text-white/75"> {desc.extra}</span>
                          ) : null}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </aside>

      {/* Mobile bottom sheet: controls + latest activity + readable note list below graph */}
      <section className="lg:hidden relative z-10 flex-1 rounded-t-[16px] synapse-glass border-x-0 border-b-0 px-4 pt-3 pb-8 space-y-4">
        <div className="mx-auto h-1 w-10 rounded-full bg-light/35" aria-hidden="true" />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/85">
            {folderEntries.map(([folder, color]) => (
              <span key={folder} className="inline-flex items-center gap-1.5 capitalize">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
                {folder}
              </span>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleResetView}
              className="synapse-press min-h-[40px] rounded-[8px] border border-light/25 bg-white/5 px-3 text-xs font-medium text-white cursor-pointer"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => setUse2DFallback((v) => !v)}
              disabled={webglFailed}
              className="synapse-press min-h-[40px] rounded-[8px] border border-light/25 bg-white/5 px-3 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
            >
              {showing2D ? "2D" : "3D"}
            </button>
          </div>
        </div>

        {cleanActivity[0] && (() => {
          const latest = cleanActivity[0];
          const desc = describeActivity(latest);
          return (
            <div className="rounded-[12px] border border-accent/65 bg-accent/14 px-3.5 py-2.5 text-xs text-white">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: safeHexColor(latest.agent?.color, "#F2AA31") }}
                  />
                  <span className="truncate">
                    {desc.actor} {desc.verb} {desc.target ?? desc.extra ?? ""}
                  </span>
                </span>
                <span
                  className="shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-ink"
                  style={{ backgroundColor: actionBadgeColor(latest.action) }}
                >
                  {latest.action}
                </span>
              </div>
            </div>
          );
        })()}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Notes in graph</h2>
            <span className="font-mono text-xs text-white/65">
              {graph ? `${graph.nodes.length} notes · ${graph.edges.length} links` : ""}
            </span>
          </div>

          {sortedNotes.length === 0 && !loading ? (
            <p className="rounded-[12px] border border-dashed border-light/25 px-3 py-6 text-center text-xs text-white/70">
              No notes yet.
            </p>
          ) : (
            <ul className="divide-y divide-light/15 overflow-hidden rounded-[12px] border border-light/18 bg-white/[0.03]">
              {sortedNotes.map((node) => (
                <li key={node.slug}>
                  <Link
                    href={`/notes/${encodeURIComponent(node.slug)}`}
                    className="synapse-press flex min-h-[48px] items-center justify-between gap-3 px-3.5 py-2.5 text-sm text-white active:bg-white/10"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: folderColor(node.folder) }}
                      />
                      <span className="truncate font-medium">{node.title}</span>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-white/65">
                      {node.linksIn} in
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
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
