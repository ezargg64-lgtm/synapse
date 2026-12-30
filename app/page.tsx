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
import { ActionBadge, AgentAvatar, Icon } from "@/components/ui";
import {
  FOLDER_COLORS,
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
          "radial-gradient(56% 50% at 50% 46%, rgba(36, 179, 167, 0.12) 0%, transparent 68%), #060b0b",
      }}
    >
      <div className="ui-pill !h-9 !px-4 backdrop-blur-md">
        <span className="synapse-live" />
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
    <div className="relative flex flex-col lg:block min-h-[100dvh] w-full text-fg overflow-x-hidden">
      {/* Fullscreen 3D hologram stage (or flagged 2D fallback) */}
      <div className="relative h-[58dvh] min-h-[360px] max-h-[540px] lg:fixed lg:inset-0 lg:h-auto lg:max-h-none w-full pt-[108px] sm:pt-[60px] lg:pt-0">
        <div className="holo-stage absolute inset-0">
          <div className="relative z-[2] h-full w-full">
            {loading && !graph ? (
              <div className="flex h-full w-full items-center justify-center">
                <div className="ui-pill !h-9 !px-4 backdrop-blur-md">
                  <span className="synapse-live" />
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
            className="ui-alert absolute top-[118px] sm:top-[76px] left-3 right-3 lg:left-5 lg:right-auto lg:max-w-md z-30 !bg-[rgba(30,22,8,0.88)] backdrop-blur-xl shadow-lg synapse-fade-in"
          >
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

        {/* Desktop floating bottom-left legend & view controls */}
        <div className="hidden lg:flex fixed bottom-5 left-5 z-20 flex-col gap-2">
          <div className="synapse-glass rounded-[14px] px-4 py-3.5 text-xs min-w-[210px]">
            <p className="mb-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-3">Folders</p>
            <div className="flex flex-col gap-2">
              {folderEntries.map(([folder, color]) => (
                <div key={folder} className="flex items-center gap-2.5 capitalize">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: color, boxShadow: `0 0 10px ${color}` }}
                  />
                  <span className="text-fg-2">{folder}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-baseline gap-3 border-t border-line pt-3 font-mono">
              {graph ? (
                <>
                  <span>
                    <span className="text-sm text-fg">{graph.nodes.length}</span>{" "}
                    <span className="text-[10.5px] text-fg-3">notes</span>
                  </span>
                  <span>
                    <span className="text-sm text-fg">{graph.edges.length}</span>{" "}
                    <span className="text-[10.5px] text-fg-3">links</span>
                  </span>
                </>
              ) : (
                <span className="text-[11px] text-fg-3">Loading…</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetView}
              className="ui-btn ui-btn-sm synapse-glass !min-h-[34px] text-fg-2 hover:text-fg"
            >
              <Icon name="reset" className="h-3.5 w-3.5" />
              Reset view
            </button>
            <button
              type="button"
              onClick={() => setUse2DFallback((v) => !v)}
              disabled={webglFailed}
              className="ui-btn ui-btn-sm synapse-glass !min-h-[34px] text-fg-2 hover:text-fg"
              title={webglFailed ? "WebGL unavailable — using 2D fallback" : "Toggle 2D fallback"}
            >
              {showing2D ? "Switch to 3D" : "Switch to 2D"}
            </button>
          </div>
        </div>
      </div>

      {/* Desktop floating right liquid-glass drawer: Activity or Note Preview */}
      <aside className="hidden lg:flex fixed top-[76px] right-5 bottom-5 z-20 w-[340px] flex-col rounded-[18px] synapse-glass overflow-hidden">
        {selectedNode ? (
          <div className="flex h-full flex-col min-h-0 synapse-fade-in">
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <span
                className="ui-badge"
                style={{ "--c": folderColor(selectedNode.folder) } as CSSProperties}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: folderColor(selectedNode.folder) }}
                />
                {selectedNode.folder}
              </span>
              <button
                type="button"
                onClick={handleClosePreview}
                className="ui-btn ui-btn-ghost ui-btn-sm !px-2"
                aria-label="Close preview"
              >
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 min-h-0">
              <div>
                <h2 className="text-xl font-semibold leading-tight tracking-[-0.025em] text-fg">
                  {selectedNode.title}
                </h2>
                <p className="mt-1.5 font-mono text-[11px] text-fg-3">
                  {selectedNode.linksIn} incoming {selectedNode.linksIn === 1 ? "link" : "links"}
                </p>
              </div>

              {noteLoading ? (
                <div className="space-y-2">
                  <div className="ui-skeleton h-3.5 w-3/4" />
                  <div className="ui-skeleton h-3.5 w-full" />
                  <div className="ui-skeleton h-3.5 w-5/6" />
                </div>
              ) : noteError ? (
                <div role="alert" className="ui-alert !text-xs">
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
                    <div className="pt-4 border-t border-line space-y-2">
                      <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-3">
                        Referenced by · {noteDetail.backlinks.length}
                      </h3>
                      <ul className="-mx-1.5 space-y-0.5">
                        {noteDetail.backlinks.map((bl) => (
                          <li key={bl.slug}>
                            <button
                              type="button"
                              onClick={() => {
                                const match = graph?.nodes.find((n) => n.slug === bl.slug);
                                if (match) setSelectedNode(match);
                              }}
                              className="synapse-press flex w-full min-h-[34px] items-center gap-2.5 rounded-[8px] px-2 text-left text-[13px] text-fg-2 hover:bg-white/[0.06] hover:text-fg cursor-pointer"
                            >
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full"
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

            <div className="border-t border-line p-3">
              <Link
                href={`/notes/${encodeURIComponent(selectedNode.slug)}`}
                className="ui-btn ui-btn-primary w-full"
              >
                Open full note
                <Icon name="external" className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col min-h-0">
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="synapse-live" />
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg">Live activity</h2>
              </div>
              <Link href="/activity" className="ui-btn ui-btn-ghost ui-btn-sm !min-h-[28px]">
                View all
              </Link>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 min-h-0">
              {loading && cleanActivity.length === 0 ? (
                <div className="space-y-2">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div key={i} className="ui-skeleton h-14 !rounded-[12px]" />
                  ))}
                </div>
              ) : cleanActivity.length === 0 ? (
                <div className="ui-empty !py-10 text-xs text-fg-3">
                  No agent activity yet.
                </div>
              ) : (
                <ul className="space-y-1">
                  {cleanActivity.slice(0, 8).map((entry, idx) => {
                    const desc = describeActivity(entry);
                    const isLatest = idx === 0;
                    return (
                      <li
                        key={entry.id}
                        style={{ "--stagger-index": Math.min(idx, 8) } as CSSProperties}
                        className={`synapse-stagger flex items-start gap-3 rounded-[12px] px-2.5 py-2.5 text-xs ${
                          isLatest
                            ? "bg-white/[0.05] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                            : ""
                        }`}
                      >
                        <AgentAvatar name={desc.actor} color={entry.agent?.color} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[13px] font-medium text-fg">{desc.actor}</span>
                            <span className="shrink-0 font-mono text-[10.5px] text-fg-3">
                              {now === null ? "" : formatRelativeTime(entry.created_at, now)}
                            </span>
                          </div>
                          <p className="mt-0.5 leading-snug text-fg-2">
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
                                  className="font-medium text-[#7fe0d6] hover:underline underline-offset-2 cursor-pointer text-left"
                                >
                                  {desc.target}
                                </button>
                              </>
                            ) : desc.extra ? (
                              <span className="text-fg-3"> {desc.extra}</span>
                            ) : null}
                          </p>
                        </div>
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
      <section className="lg:hidden relative z-10 flex-1 -mt-4 rounded-t-[20px] synapse-glass border-x-0 border-b-0 px-4 pt-3 pb-10 space-y-5">
        <div className="mx-auto h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-fg-2">
            {folderEntries.map(([folder, color]) => (
              <span key={folder} className="inline-flex items-center gap-1.5 capitalize">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                {folder}
              </span>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={handleResetView} className="ui-btn ui-btn-secondary ui-btn-sm !min-h-[36px]">
              <Icon name="reset" className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={() => setUse2DFallback((v) => !v)}
              disabled={webglFailed}
              className="ui-btn ui-btn-secondary ui-btn-sm !min-h-[36px]"
            >
              {showing2D ? "3D" : "2D"}
            </button>
          </div>
        </div>

        {cleanActivity[0] && (() => {
          const latest = cleanActivity[0];
          const desc = describeActivity(latest);
          return (
            <div className="ui-card-inset flex items-center gap-3 px-3 py-2.5 text-xs">
              <AgentAvatar name={desc.actor} color={latest.agent?.color} size="sm" />
              <span className="min-w-0 flex-1 truncate text-fg-2">
                <span className="font-medium text-fg">{desc.actor}</span> {desc.verb}{" "}
                {desc.target ?? desc.extra ?? ""}
              </span>
              <ActionBadge action={latest.action} />
            </div>
          );
        })()}

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg">Notes in graph</h2>
            <span className="font-mono text-[11px] text-fg-3">
              {graph ? `${graph.nodes.length} notes · ${graph.edges.length} links` : ""}
            </span>
          </div>

          {sortedNotes.length === 0 && !loading ? (
            <p className="ui-empty !py-8 text-xs text-fg-3">No notes yet.</p>
          ) : (
            <ul className="ui-card divide-y divide-line overflow-hidden">
              {sortedNotes.map((node) => (
                <li key={node.slug}>
                  <Link
                    href={`/notes/${encodeURIComponent(node.slug)}`}
                    className="synapse-press flex min-h-[50px] items-center justify-between gap-3 px-4 py-2.5 text-sm text-fg active:bg-white/[0.06]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: folderColor(node.folder) }}
                      />
                      <span className="truncate font-medium">{node.title}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-fg-3">{node.linksIn} in</span>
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
