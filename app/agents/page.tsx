"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import AuthGuard, { useNow } from "@/components/AuthGuard";
import {
  actionBadgeColor,
  formatRelativeTime,
  isAgentActive,
  safeHexColor,
  type AgentRecord,
} from "@/components/types";

const COLOR_PRESETS = ["#24B3A7", "#F2AA31", "#7CB3AE"];

type IssuedKey = {
  agentName: string;
  key: string;
  created: boolean;
};

function AgentsManager() {
  const now = useNow(15_000);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);

  // Create/rotate form state
  const [name, setName] = useState("");
  const [color, setColor] = useState("#24B3A7");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // One-time revealed key (memory only — never stored)
  const [issuedKey, setIssuedKey] = useState<IssuedKey | null>(null);
  const [copied, setCopied] = useState(false);

  // Inline revoke confirmation
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const fetchAgents = useCallback(async () => {
    const res = await fetch("/api/agents", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(res.status === 401 ? "Unauthorized" : "Could not load agents.");
    }
    const data = (await res.json()) as { agents: AgentRecord[] };
    setAgents(data.agents ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch("/api/agents", { cache: "no-store" });
        if (!active) return;
        if (!res.ok) {
          setError(res.status === 401 ? "Unauthorized" : "Could not load agents.");
          return;
        }
        const data = (await res.json()) as { agents: AgentRecord[] };
        if (active) {
          setAgents(data.agents ?? []);
          setError(null);
        }
      } catch {
        if (active) setError("Network error loading agents.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [refreshCount]);

  const handleIssue = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError("Agent name is required.");
      return;
    }

    setSubmitting(true);
    setCopied(false);
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, color }),
      });

      const payload = (await res.json().catch(() => null)) as {
        agent?: AgentRecord;
        key?: string;
        created?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !payload?.key || !payload?.agent) {
        setFormError(payload?.error ?? "Failed to issue agent key.");
        return;
      }

      setIssuedKey({
        agentName: payload.agent.name,
        key: payload.key,
        created: payload.created ?? true,
      });
      setName("");
      await fetchAgents();
    } catch {
      setFormError("Network error issuing key.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!issuedKey) return;
    try {
      await navigator.clipboard.writeText(issuedKey.key);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFormError("Could not copy automatically. Select and copy the key manually.");
    }
  };

  const handleRevoke = async (agentId: string) => {
    setRevokingId(agentId);
    setError(null);
    try {
      const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(payload?.error ?? "Failed to revoke agent key.");
        return;
      }
      setConfirmRevokeId(null);
      await fetchAgents();
    } catch {
      setError("Network error revoking key.");
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="space-y-5 synapse-enter min-w-0">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
          Agents
        </h1>
        <p className="text-xs sm:text-sm text-ink/70">
          One key per agent. Active means seen within the last 5 minutes.
        </p>
      </div>

      {/* Create / Rotate Key form */}
      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-ink">Create or rotate agent key</h2>
        <p className="mt-0.5 text-xs text-ink/70">
          Using an existing agent name rotates its key and clears revoked status.
        </p>

        <form
          onSubmit={handleIssue}
          className="mt-4 flex flex-col sm:flex-row sm:items-end gap-3"
          noValidate
        >
          <div className="flex-1 min-w-0 space-y-1.5">
            <label htmlFor="agent-name" className="block text-xs font-medium text-ink">
              Agent name
            </label>
            <input
              id="agent-name"
              type="text"
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jarvis"
              className="w-full rounded-lg border border-border bg-canvas-bg px-3 py-2 text-sm text-ink outline-none focus:border-teal focus:ring-2 focus:ring-teal/25"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="agent-color" className="block text-xs font-medium text-ink">
              Color
            </label>
            <div className="flex items-center gap-2">
              {COLOR_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setColor(preset)}
                  aria-label={`Select color ${preset}`}
                  className={`synapse-press h-8 w-8 rounded-full border-2 cursor-pointer ${
                    color.toLowerCase() === preset.toLowerCase()
                      ? "border-ink scale-105"
                      : "border-transparent"
                  }`}
                  style={{ backgroundColor: preset }}
                />
              ))}
              <input
                id="agent-color"
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-8 w-9 cursor-pointer rounded border border-border bg-canvas-bg p-0.5"
              />
              <span className="font-mono text-[11px] text-ink/70 uppercase">
                {color}
              </span>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="synapse-press shrink-0 rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-ink hover:opacity-90 disabled:opacity-60 cursor-pointer"
          >
            {submitting ? "Issuing…" : "Issue key"}
          </button>
        </form>

        {formError && (
          <div
            role="alert"
            className="mt-3 rounded-lg bg-accent px-3 py-2 text-xs font-medium text-ink synapse-fade-in"
          >
            {formError}
          </div>
        )}

        {issuedKey && (
          <div
            role="status"
            className="mt-4 overflow-hidden rounded-xl border-2 border-accent bg-dark text-white synapse-enter"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 bg-accent px-4 py-2 text-ink">
              <p className="text-xs font-bold">
                {issuedKey.created ? "New key created" : "Key rotated"} for{" "}
                {issuedKey.agentName} — shown ONCE
              </p>
              <button
                type="button"
                onClick={() => setIssuedKey(null)}
                className="synapse-press rounded bg-ink/15 px-2 py-0.5 text-[11px] font-semibold text-ink hover:bg-ink/25 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <div className="p-4 space-y-2.5">
              <p className="text-xs text-white/85">
                Copy this key now. Only its SHA-256 hash is stored and it cannot be viewed again.
              </p>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <code className="flex-1 break-all rounded-lg bg-ink/70 px-3 py-2 font-mono text-xs text-teal select-all">
                  {issuedKey.key}
                </code>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="synapse-press shrink-0 rounded-lg bg-teal px-3.5 py-2 text-xs font-semibold text-ink hover:opacity-90 cursor-pointer"
                >
                  {copied ? "Copied!" : "Copy key"}
                </button>
              </div>
              <p className="font-mono text-[11px] text-light">
                Header: Authorization: Bearer &lt;key&gt; — setup snippets on the Connect page.
              </p>
            </div>
          </div>
        )}
      </section>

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

      {/* Agent cards */}
      {loading && agents.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-44 rounded-2xl bg-muted synapse-skeleton" />
          ))}
        </div>
      ) : agents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center">
          <p className="text-sm font-semibold text-ink">No agents yet</p>
          <p className="mt-1 text-xs text-ink/70">
            Issue your first key above to connect an agent.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {agents.map((agent, idx) => {
            const revoked = Boolean(agent.revoked_at);
            const active = now !== null && isAgentActive(agent.last_seen_at, agent.revoked_at, now);
            const dotColor = safeHexColor(agent.color, "#24B3A7");
            const isConfirming = confirmRevokeId === agent.id;

            return (
              <article
                key={agent.id}
                style={{ "--stagger-index": Math.min(idx, 12) } as CSSProperties}
                className="synapse-stagger flex flex-col justify-between rounded-2xl border border-border bg-surface p-4 min-w-0"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-4 w-4 shrink-0 rounded-full ring-2 ring-ink/10"
                        style={{ backgroundColor: dotColor }}
                      />
                      <h3 className="truncate text-base font-semibold text-ink">
                        {agent.name}
                      </h3>
                    </div>

                    {revoked ? (
                      <span className="shrink-0 rounded-full bg-dark px-2.5 py-0.5 text-[11px] font-semibold text-white">
                        Revoked
                      </span>
                    ) : active ? (
                      <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-teal px-2.5 py-0.5 text-[11px] font-semibold text-ink">
                        <span className="h-1.5 w-1.5 rounded-full bg-ink synapse-live-dot" />
                        Active
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-light px-2.5 py-0.5 text-[11px] font-semibold text-ink">
                        Idle
                      </span>
                    )}
                  </div>

                  <dl className="mt-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-ink/65">Last seen</dt>
                      <dd className="font-mono text-ink">
                        {now === null ? "—" : formatRelativeTime(agent.last_seen_at, now)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-ink/65">Color</dt>
                      <dd className="font-mono uppercase text-ink/85">{dotColor}</dd>
                    </div>
                  </dl>

                  <div className="mt-3 rounded-xl border border-border/80 bg-canvas-bg px-3 py-2 text-xs min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-ink/60">
                      Last activity
                    </p>
                    {agent.last_activity ? (
                      <div className="mt-1 space-y-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase text-ink"
                            style={{
                              backgroundColor: actionBadgeColor(agent.last_activity.action),
                            }}
                          >
                            {agent.last_activity.action}
                          </span>
                          <span className="font-mono text-[10px] text-ink/60">
                            {now === null
                              ? ""
                              : formatRelativeTime(agent.last_activity.created_at, now)}
                          </span>
                        </div>
                        {agent.last_activity.note ? (
                          <Link
                            href={`/notes/${encodeURIComponent(agent.last_activity.note.slug)}`}
                            className="block truncate font-medium text-dark underline decoration-teal/60 underline-offset-2 hover:decoration-teal"
                          >
                            {agent.last_activity.note.title}
                          </Link>
                        ) : agent.last_activity.detail ? (
                          <p className="truncate font-mono text-[11px] text-ink/75">
                            {agent.last_activity.detail}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <p className="mt-1 text-ink/65">No activity yet.</p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-end gap-2">
                  {revoked ? (
                    <button
                      type="button"
                      onClick={() => {
                        setName(agent.name);
                        setColor(dotColor);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className="synapse-press rounded-lg bg-light px-3 py-1.5 text-xs font-semibold text-ink hover:opacity-90 cursor-pointer"
                    >
                      Rotate key
                    </button>
                  ) : isConfirming ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setConfirmRevokeId(null)}
                        disabled={revokingId === agent.id}
                        className="synapse-press rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-muted cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRevoke(agent.id)}
                        disabled={revokingId === agent.id}
                        className="synapse-press rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-ink hover:opacity-90 disabled:opacity-60 cursor-pointer"
                      >
                        {revokingId === agent.id ? "Revoking…" : "Confirm revoke"}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRevokeId(agent.id)}
                      className="synapse-press rounded-lg border border-accent bg-accent/15 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-accent cursor-pointer"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AgentsPage() {
  return (
    <AuthGuard>
      <AgentsManager />
    </AuthGuard>
  );
}
