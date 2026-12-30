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
import { describeActivity } from "@/components/activityFormat";
import { ActionBadge, AgentAvatar, Icon, PageHeader } from "@/components/ui";
import {
  formatRelativeTime,
  isAgentActive,
  safeHexColor,
  type AgentRecord,
} from "@/components/types";

const COLOR_PRESETS = [
  { hex: "#24B3A7", label: "Teal" },
  { hex: "#F2AA31", label: "Amber" },
  { hex: "#7CB3AE", label: "Sage" },
];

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

  // Inline revoke confirmation (Cancel first, action-named confirm button)
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const fetchAgents = useCallback(async () => {
    const res = await fetch("/api/agents", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(
        res.status === 401
          ? "Your session expired. Please sign in again."
          : "Could not load agents.",
      );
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
          setError(
            res.status === 401
              ? "Your session expired. Please sign in again."
              : "Could not load agents.",
          );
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

  const activeCount =
    now === null ? 0 : agents.filter((a) => isAgentActive(a.last_seen_at, a.revoked_at, now)).length;

  return (
    <div className="space-y-8 synapse-enter min-w-0">
      <PageHeader
        eyebrow="Access"
        title="Agents"
        description="One key per agent, so every read and write is attributed. Active means seen in the last five minutes."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        {/* Create / Rotate Key form */}
        <section className="ui-card p-5 sm:p-6 lg:sticky lg:top-[84px]">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-teal/12 text-teal ring-1 ring-teal/20">
              <Icon name="key" className="h-4 w-4" />
            </span>
            <h2 className="ui-section-title">Issue or rotate a key</h2>
          </div>
          <p className="mt-2.5 ui-hint">
            Reusing an existing name rotates its key and restores access.
          </p>

          <form onSubmit={handleIssue} className="mt-5 space-y-4" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="agent-name" className="ui-label">
                Agent name
              </label>
              <input
                id="agent-name"
                type="text"
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. claude-code"
                className="ui-input"
              />
            </div>

            <div className="space-y-2">
              <span className="ui-label">Signal color</span>
              <div className="flex items-center gap-2">
                {COLOR_PRESETS.map((preset) => {
                  const selected = color.toLowerCase() === preset.hex.toLowerCase();
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setColor(preset.hex)}
                      aria-label={`Select ${preset.label} color`}
                      aria-pressed={selected}
                      className={`synapse-press h-9 w-9 rounded-full cursor-pointer ring-offset-2 ring-offset-elev-1 ${
                        selected ? "ring-2 ring-fg/80" : "ring-1 ring-white/10 hover:ring-white/30"
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  );
                })}
                <span className="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
                <label className="relative h-9 w-9 cursor-pointer overflow-hidden rounded-full ring-1 ring-white/10 hover:ring-white/30">
                  <span className="sr-only">Custom signal color</span>
                  <input
                    id="agent-color"
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="absolute -inset-2 h-[calc(100%+16px)] w-[calc(100%+16px)] cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
                <span className="ml-auto font-mono text-[11px] uppercase text-fg-3">{color}</span>
              </div>
            </div>

            <button type="submit" disabled={submitting} className="ui-btn ui-btn-primary w-full !min-h-[42px]">
              {submitting ? "Issuing…" : "Issue key"}
            </button>
          </form>

          {formError && (
            <div role="alert" className="ui-alert mt-4 synapse-fade-in">
              {formError}
            </div>
          )}

          {issuedKey && (
            <div
              role="status"
              className="mt-5 overflow-hidden rounded-[12px] border border-accent/30 bg-accent/[0.06] synapse-enter"
            >
              <div className="flex items-start justify-between gap-3 px-4 pt-3.5">
                <div>
                  <p className="text-[13px] font-semibold text-[#f8d394]">
                    {issuedKey.created ? "New key for" : "Rotated key for"} {issuedKey.agentName}
                  </p>
                  <p className="mt-0.5 text-xs text-fg-3">Copy it now. It will not be shown again.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIssuedKey(null)}
                  className="ui-btn ui-btn-ghost ui-btn-sm !px-2"
                  aria-label="Dismiss"
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="space-y-2.5 p-4">
                <code className="block break-all rounded-[8px] bg-black/40 px-3 py-2.5 font-mono text-xs leading-relaxed text-teal ring-1 ring-white/5 select-all">
                  {issuedKey.key}
                </code>
                <button type="button" onClick={handleCopy} className="ui-btn ui-btn-warn w-full">
                  <Icon name={copied ? "check" : "copy"} className="h-4 w-4" />
                  {copied ? "Copied" : "Copy key"}
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="min-w-0 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="ui-section-title">Registered agents</h2>
            {agents.length > 0 && (
              <p className="font-mono text-[11px] text-fg-3">
                {agents.length} total · <span className="text-teal">{activeCount} active</span>
              </p>
            )}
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

          {/* Agent cards — zero raw hex codes */}
          {loading && agents.length === 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="ui-skeleton h-52 !rounded-[16px]" />
              ))}
            </div>
          ) : agents.length === 0 ? (
            <div className="ui-empty">
              <p className="text-sm font-medium text-fg">No agents yet</p>
              <p className="mt-1.5 text-[13px] text-fg-3">Issue your first key to connect an agent.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {agents.map((agent, idx) => {
                const revoked = Boolean(agent.revoked_at);
                const active = now !== null && isAgentActive(agent.last_seen_at, agent.revoked_at, now);
                const dotColor = safeHexColor(agent.color, "#24B3A7");
                const isConfirming = confirmRevokeId === agent.id;
                const lastDesc = agent.last_activity ? describeActivity(agent.last_activity) : null;

                return (
                  <article
                    key={agent.id}
                    style={{ "--stagger-index": Math.min(idx, 12) } as CSSProperties}
                    className={`ui-card synapse-stagger synapse-hover-lift flex flex-col justify-between p-5 min-w-0 ${
                      revoked ? "opacity-70" : ""
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3 min-w-0">
                        <div className="flex items-center gap-3 min-w-0">
                          <AgentAvatar name={agent.name} color={dotColor} size="lg" />
                          <div className="min-w-0">
                            <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-fg">
                              {agent.name}
                            </h3>
                            <p className="mt-0.5 font-mono text-[11px] text-fg-3">
                              seen {now === null ? "—" : formatRelativeTime(agent.last_seen_at, now)}
                            </p>
                          </div>
                        </div>

                        {revoked ? (
                          <span className="ui-badge" style={{ "--c": "#F2AA31" } as CSSProperties}>
                            Revoked
                          </span>
                        ) : active ? (
                          <span className="ui-badge" style={{ "--c": "#24B3A7" } as CSSProperties}>
                            <span className="synapse-live !h-1.5 !w-1.5" />
                            Active
                          </span>
                        ) : (
                          <span className="ui-badge" style={{ "--c": "#8a9e9b" } as CSSProperties}>
                            Idle
                          </span>
                        )}
                      </div>

                      <div className="ui-card-inset mt-4 px-3.5 py-3 text-xs min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-fg-3">
                            Last activity
                          </p>
                          {agent.last_activity && (
                            <span className="font-mono text-[10.5px] text-fg-3">
                              {now === null
                                ? ""
                                : formatRelativeTime(agent.last_activity.created_at, now)}
                            </span>
                          )}
                        </div>
                        {agent.last_activity && lastDesc ? (
                          <div className="mt-2 flex items-center gap-2 min-w-0">
                            <ActionBadge action={agent.last_activity.action} />
                            {lastDesc.noteSlug && lastDesc.target ? (
                              <Link
                                href={`/notes/${encodeURIComponent(lastDesc.noteSlug)}`}
                                className="ui-link truncate text-[13px] font-medium"
                              >
                                {lastDesc.target}
                              </Link>
                            ) : lastDesc.extra ? (
                              <p className="truncate text-[13px] text-fg-2">{lastDesc.extra}</p>
                            ) : (
                              <p className="truncate text-[13px] text-fg-2">{lastDesc.verb}</p>
                            )}
                          </div>
                        ) : (
                          <p className="mt-2 text-[13px] text-fg-3">No activity yet.</p>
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
                            document.getElementById("agent-name")?.focus({ preventScroll: true });
                          }}
                          className="ui-btn ui-btn-secondary ui-btn-sm"
                        >
                          Rotate key
                        </button>
                      ) : isConfirming ? (
                        <>
                          <span className="mr-auto text-xs text-fg-3">Revoke access?</span>
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(null)}
                            disabled={revokingId === agent.id}
                            className="ui-btn ui-btn-ghost ui-btn-sm"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRevoke(agent.id)}
                            disabled={revokingId === agent.id}
                            className="ui-btn ui-btn-warn ui-btn-sm"
                          >
                            {revokingId === agent.id ? "Revoking…" : "Revoke key"}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeId(agent.id)}
                          className="ui-btn ui-btn-warn-soft ui-btn-sm"
                        >
                          Revoke key
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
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
