"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState, type CSSProperties } from "react";
import AuthGuard, { useNow } from "@/components/AuthGuard";
import MarkdownView from "@/components/MarkdownView";
import {
  actionBadgeColor,
  folderColor,
  formatRelativeTime,
  formatShortTimestamp,
  safeHexColor,
  type NoteDetailResponse,
} from "@/components/types";

type LoadState =
  | { status: "loading" }
  | { status: "not-found" }
  | { status: "error"; message: string }
  | { status: "ready"; data: NoteDetailResponse };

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
        const res = await fetch(`/api/notes/${encodeURIComponent(rawSlug)}`, {
          cache: "no-store",
        });
        if (!active) return;

        if (res.status === 404 || res.status === 400) {
          setState({ status: "not-found" });
          return;
        }
        if (!res.ok) {
          setState({
            status: "error",
            message: res.status === 401 ? "Unauthorized" : "Could not load note.",
          });
          return;
        }

        const data = (await res.json()) as NoteDetailResponse;
        if (active) setState({ status: "ready", data });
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
    return (
      <div className="space-y-4">
        <div className="h-6 w-28 rounded bg-muted synapse-skeleton" />
        <div className="h-64 rounded-2xl bg-muted synapse-skeleton" />
      </div>
    );
  }

  if (state.status === "not-found") {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-2xl border border-border bg-surface p-8 text-center synapse-enter">
        <span className="inline-block rounded-full bg-accent px-3 py-1 font-mono text-xs font-semibold text-ink">
          404
        </span>
        <h1 className="mt-3 text-xl font-semibold text-ink">Note not found</h1>
        <p className="mt-1.5 text-sm text-ink/70">
          No note exists for{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-ink">
            {rawSlug}
          </code>
          .
        </p>
        <Link
          href="/"
          className="synapse-press mt-5 inline-block rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-ink hover:opacity-90"
        >
          Back to Brain
        </Link>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-2xl border border-border bg-surface p-6 text-center synapse-enter">
        <p className="text-sm font-medium text-ink">{state.message}</p>
        <div className="mt-4 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              setState({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
            className="synapse-press rounded-lg bg-teal px-4 py-2 text-xs font-semibold text-ink hover:opacity-90 cursor-pointer"
          >
            Retry
          </button>
          <Link
            href="/"
            className="synapse-press rounded-lg border border-border px-4 py-2 text-xs font-medium text-ink hover:bg-muted"
          >
            Back to Brain
          </Link>
        </div>
      </div>
    );
  }

  const { note, backlinks, touches } = state.data;

  return (
    <div className="space-y-4 synapse-enter min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/"
          className="synapse-press inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-muted"
        >
          <span aria-hidden="true">←</span>
          Brain
        </Link>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className="rounded-full px-2.5 py-0.5 font-semibold capitalize text-ink"
            style={{ backgroundColor: folderColor(note.folder) }}
          >
            {note.folder}
          </span>
          <span
            title={formatShortTimestamp(note.updated_at)}
            className="font-mono text-[11px] text-ink/65"
          >
            Updated {now === null ? formatShortTimestamp(note.updated_at) : formatRelativeTime(note.updated_at, now)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 min-w-0">
        <article className="rounded-2xl border border-border bg-surface p-5 sm:p-7 min-w-0">
          <div className="mb-4 pb-3 border-b border-border/80 flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              {note.title}
            </h1>
            <span className="font-mono text-[11px] text-ink/55 break-all">
              {note.slug}
            </span>
          </div>

          <MarkdownView content={note.body_md} />
        </article>

        <aside className="space-y-4 min-w-0">
          <section className="rounded-2xl border border-border bg-surface p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">Backlinks</h2>
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-ink">
                {backlinks.length}
              </span>
            </div>

            {backlinks.length === 0 ? (
              <p className="text-xs text-ink/65">No notes link here yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {backlinks.map((link, idx) => (
                  <li
                    key={link.slug}
                    style={{ "--stagger-index": Math.min(idx, 12) } as CSSProperties}
                    className="synapse-stagger"
                  >
                    <Link
                      href={`/notes/${encodeURIComponent(link.slug)}`}
                      className="synapse-press flex items-center gap-2 rounded-lg border border-border/80 bg-canvas-bg px-3 py-2 text-xs font-medium text-ink hover:border-teal hover:bg-teal/15 min-w-0"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: folderColor(link.folder) }}
                      />
                      <span className="truncate">{link.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-surface p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">Agent touches</h2>
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-ink">
                {touches.length}
              </span>
            </div>

            {touches.length === 0 ? (
              <p className="text-xs text-ink/65">No agent activity on this note yet.</p>
            ) : (
              <ul className="space-y-2">
                {touches.map((entry, idx) => (
                  <li
                    key={entry.id}
                    style={{ "--stagger-index": Math.min(idx, 12) } as CSSProperties}
                    className="synapse-stagger rounded-lg border border-border/80 bg-canvas-bg px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: safeHexColor(entry.agent?.color, "#7CB3AE"),
                          }}
                        />
                        <span className="truncate font-semibold text-ink">
                          {entry.agent?.name ?? "System"}
                        </span>
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase text-ink"
                          style={{ backgroundColor: actionBadgeColor(entry.action) }}
                        >
                          {entry.action}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-ink/60">
                        {now === null ? "" : formatRelativeTime(entry.created_at, now)}
                      </span>
                    </div>
                    {entry.detail && (
                      <p className="mt-1 truncate font-mono text-[10px] text-ink/65">
                        {entry.detail}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function NoteFallback() {
  return (
    <div className="space-y-4">
      <div className="h-6 w-28 rounded bg-muted synapse-skeleton" />
      <div className="h-64 rounded-2xl bg-muted synapse-skeleton" />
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
