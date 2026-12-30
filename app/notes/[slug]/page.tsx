"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState, type CSSProperties } from "react";
import AuthGuard, { useNow } from "@/components/AuthGuard";
import MarkdownView from "@/components/MarkdownView";
import { describeActivity, stripDuplicateLeadingHeading } from "@/components/activityFormat";
import { ActionBadge, AgentAvatar, Icon } from "@/components/ui";
import {
  folderColor,
  formatRelativeTime,
  formatShortTimestamp,
  type GraphResponse,
  type NoteDetailResponse,
} from "@/components/types";

type LoadState =
  | { status: "loading" }
  | { status: "not-found" }
  | { status: "error"; message: string }
  | { status: "ready"; data: NoteDetailResponse; titleBySlug: Record<string, string> };

function NoteContent() {
  const params = useParams<{ slug: string }>();
  const rawSlug = typeof params.slug === "string" ? params.slug : "";
  const now = useNow(15_000);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!rawSlug) return;
    let active = true;

    const load = async () => {
      try {
        const [noteRes, graphRes] = await Promise.all([
          fetch(`/api/notes/${encodeURIComponent(rawSlug)}`, { cache: "no-store" }),
          fetch("/api/graph", { cache: "no-store" }).catch(() => null),
        ]);
        if (!active) return;

        if (noteRes.status === 404 || noteRes.status === 400) {
          setState({ status: "not-found" });
          return;
        }
        if (!noteRes.ok) {
          setState({
            status: "error",
            message:
              noteRes.status === 401
                ? "Your session expired. Please sign in again."
                : "Could not load this note.",
          });
          return;
        }

        const data = (await noteRes.json()) as NoteDetailResponse;
        const titleBySlug: Record<string, string> = {};
        if (graphRes && graphRes.ok) {
          const graphData = (await graphRes.json().catch(() => null)) as GraphResponse | null;
          for (const n of graphData?.nodes ?? []) {
            titleBySlug[n.slug] = n.title;
          }
        }

        if (active) setState({ status: "ready", data, titleBySlug });
      } catch {
        if (active) {
          setState({ status: "error", message: "Network error loading note." });
        }
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [rawSlug, attempt]);

  if (state.status === "loading") {
    return <NoteFallback />;
  }

  if (state.status === "not-found") {
    return (
      <div className="ui-card mx-auto mt-10 max-w-md p-8 text-center synapse-enter">
        <span className="ui-badge" style={{ "--c": "#F2AA31" } as CSSProperties}>
          404
        </span>
        <h1 className="mt-4 text-xl font-semibold tracking-[-0.02em] text-fg">Note not found</h1>
        <p className="mt-2 text-sm text-fg-2">
          No note exists at <code className="ui-kbd">{rawSlug}</code>.
        </p>
        <Link href="/" className="ui-btn ui-btn-primary mt-6">
          Back to Brain
        </Link>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="ui-card mx-auto mt-10 max-w-md p-7 text-center synapse-enter">
        <p className="text-sm font-medium text-fg">{state.message}</p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              setState({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
            className="ui-btn ui-btn-primary"
          >
            Retry
          </button>
          <Link href="/" className="ui-btn ui-btn-secondary">
            Back to Brain
          </Link>
        </div>
      </div>
    );
  }

  const { note, backlinks, touches } = state.data;
  const cleanBody = stripDuplicateLeadingHeading(note.body_md, note.title);
  const tint = folderColor(note.folder);

  return (
    <div className="space-y-8 synapse-enter min-w-0">
      <Link href="/" className="ui-btn ui-btn-ghost ui-btn-sm -ml-2.5">
        <Icon name="arrow-left" className="h-3.5 w-3.5" />
        Brain
      </Link>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_300px] min-w-0">
        <article className="min-w-0">
          <header className="mb-8 space-y-4 border-b border-line pb-7">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="ui-badge" style={{ "--c": tint } as CSSProperties}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tint }} />
                {note.folder}
              </span>
              <span title={formatShortTimestamp(note.updated_at)} className="font-mono text-[11px] text-fg-3">
                Updated{" "}
                {now === null ? formatShortTimestamp(note.updated_at) : formatRelativeTime(note.updated_at, now)}
              </span>
            </div>
            <h1 className="text-[clamp(1.85rem,1.4rem+1.6vw,2.6rem)] font-semibold leading-[1.1] tracking-[-0.035em] text-fg">
              {note.title}
            </h1>
          </header>

          <div className="max-w-[70ch]">
            <MarkdownView content={cleanBody} titleBySlug={state.titleBySlug} variant="dark" />
          </div>
        </article>

        <aside className="space-y-4 min-w-0 lg:sticky lg:top-[84px] lg:self-start">
          <section className="ui-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-fg-3">Backlinks</h2>
              <span className="font-mono text-[11px] text-fg-3">{backlinks.length}</span>
            </div>

            {backlinks.length === 0 ? (
              <p className="text-[13px] text-fg-3">No notes link here yet.</p>
            ) : (
              <ul className="-mx-1.5 space-y-0.5">
                {backlinks.map((link, idx) => (
                  <li
                    key={link.slug}
                    style={{ "--stagger-index": Math.min(idx, 12) } as CSSProperties}
                    className="synapse-stagger"
                  >
                    <Link
                      href={`/notes/${encodeURIComponent(link.slug)}`}
                      className="synapse-press flex min-h-[38px] items-center gap-2.5 rounded-[8px] px-2 text-[13px] text-fg-2 hover:bg-white/[0.05] hover:text-fg min-w-0"
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: folderColor(link.folder) }}
                      />
                      <span className="truncate">{link.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="ui-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-fg-3">Agent touches</h2>
              <span className="font-mono text-[11px] text-fg-3">{touches.length}</span>
            </div>

            {touches.length === 0 ? (
              <p className="text-[13px] text-fg-3">No agent activity on this note yet.</p>
            ) : (
              <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[11px] before:top-2 before:w-px before:bg-line-strong">
                {touches.map((entry, idx) => {
                  const desc = describeActivity(entry);
                  return (
                    <li
                      key={entry.id}
                      style={{ "--stagger-index": Math.min(idx, 12) } as CSSProperties}
                      className="synapse-stagger relative flex items-start gap-2.5 text-xs"
                    >
                      <span className="relative z-[1] rounded-[7px] bg-elev-1">
                        <AgentAvatar name={desc.actor} color={entry.agent?.color} size="sm" />
                      </span>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="truncate text-[13px] font-medium text-fg">{desc.actor}</span>
                          <span className="shrink-0 font-mono text-[10.5px] text-fg-3">
                            {now === null ? "" : formatRelativeTime(entry.created_at, now)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 min-w-0">
                          <ActionBadge action={entry.action} />
                          {desc.extra && <p className="truncate text-[11.5px] text-fg-3">{desc.extra}</p>}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function NoteFallback() {
  return (
    <div className="space-y-8">
      <div className="ui-skeleton h-8 w-20" />
      <div className="space-y-4 border-b border-line pb-7">
        <div className="ui-skeleton h-5 w-40" />
        <div className="ui-skeleton h-10 w-2/3" />
      </div>
      <div className="max-w-[70ch] space-y-3">
        <div className="ui-skeleton h-4 w-full" />
        <div className="ui-skeleton h-4 w-11/12" />
        <div className="ui-skeleton h-4 w-4/5" />
      </div>
    </div>
  );
}

export default function NotePage() {
  return (
    <AuthGuard>
      <Suspense fallback={<NoteFallback />}>
        <NoteContent />
      </Suspense>
    </AuthGuard>
  );
}
