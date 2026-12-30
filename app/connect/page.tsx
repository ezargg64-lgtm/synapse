"use client";

import { useEffect, useMemo, useState } from "react";
import AuthGuard from "@/components/AuthGuard";
import { Icon, PageHeader } from "@/components/ui";

// Connect page: copy-ready MCP setup snippets per client. The endpoint is
// derived from the current origin, so the snippets are correct on localhost
// and on the deployed domain. A pasted key only lives in this tab's memory
// and is never sent anywhere by this page.

const KEY_PLACEHOLDER = "<your-agent-key>";

const TOOLS = [
  "search_notes",
  "read_note",
  "write_note",
  "list_notes",
  "get_graph",
  "recent_activity",
  "whoami",
  "delete_note",
];

type Snippet = {
  id: string;
  title: string;
  where: string;
  language: string;
  code: (endpoint: string, key: string) => string;
};

const SNIPPETS: Snippet[] = [
  {
    id: "claude-code",
    title: "Claude Code",
    where: "Run in your terminal. Add --scope user to make it available in every project.",
    language: "bash",
    code: (endpoint, key) =>
      `claude mcp add --transport http synapse ${endpoint} \\\n  --header "Authorization: Bearer ${key}"`,
  },
  {
    id: "cursor",
    title: "Cursor",
    where: "Save as .cursor/mcp.json in your project, or ~/.cursor/mcp.json for all projects.",
    language: "json",
    code: (endpoint, key) =>
      JSON.stringify(
        {
          mcpServers: {
            synapse: {
              url: endpoint,
              headers: { Authorization: `Bearer ${key}` },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: "antigravity",
    title: "Antigravity (agy)",
    where: "Run in your terminal. Flags must come before the server name.",
    language: "bash",
    code: (endpoint, key) =>
      `agy mcp add --type http --header "Authorization: Bearer ${key}" synapse ${endpoint}`,
  },
  {
    id: "hermes",
    title: "Hermes",
    where: "Add to ~/.hermes/config.yaml, then restart the gateway. Better: put the key in ~/.hermes/.env as SYNAPSE_KEY and reference it as ${SYNAPSE_KEY}.",
    language: "yaml",
    code: (endpoint, key) =>
      [
        "mcp_servers:",
        "  synapse:",
        `    url: "${endpoint}"`,
        "    headers:",
        `      Authorization: "Bearer ${key}"`,
        "    enabled: true",
      ].join("\n"),
  },
  {
    id: "generic",
    title: "DeepSeek harness & other MCP clients",
    where: "Generic streamable-HTTP MCP config. Works for any client that takes a URL plus headers; rename the fields if your harness calls them differently.",
    language: "json",
    code: (endpoint, key) =>
      JSON.stringify(
        {
          mcpServers: {
            synapse: {
              type: "http",
              url: endpoint,
              headers: { Authorization: `Bearer ${key}` },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: "curl",
    title: "Test with curl",
    where: "whoami confirms the key works. The legacy x-synapse-key header is accepted too.",
    language: "bash",
    code: (endpoint, key) =>
      [
        `curl -s ${endpoint} \\`,
        `  -H "Authorization: Bearer ${key}" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -H "Accept: application/json, text/event-stream" \\`,
        `  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"whoami","arguments":{}}}'`,
      ].join("\n"),
  },
];

function ConnectManager() {
  const [origin, setOrigin] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string>(SNIPPETS[0].id);

  useEffect(() => {
    const id = window.setTimeout(() => setOrigin(window.location.origin), 0);
    return () => window.clearTimeout(id);
  }, []);

  const endpoint = `${origin ?? "https://your-synapse-domain"}/api/mcp`;
  const effectiveKey = key.trim() || KEY_PLACEHOLDER;
  const snippets = useMemo(
    () => SNIPPETS.map((s) => ({ ...s, text: s.code(endpoint, effectiveKey) })),
    [endpoint, effectiveKey],
  );

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyError(null);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      setCopyError("Could not copy automatically. Select the snippet and copy it manually.");
    }
  };

  const current = snippets.find((s) => s.id === activeId) ?? snippets[0];

  return (
    <div className="space-y-8 synapse-enter min-w-0">
      <PageHeader
        eyebrow="Model Context Protocol"
        title="Connect an agent"
        description={
          <>
            Synapse speaks MCP over streamable HTTP. Any client can connect with a per-agent key, sent as{" "}
            <code className="ui-kbd">Authorization: Bearer &lt;key&gt;</code> or the legacy{" "}
            <code className="ui-kbd">x-synapse-key</code> header.
          </>
        }
      />

      <section className="ui-card grid grid-cols-1 gap-5 p-5 sm:p-6 md:grid-cols-2">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-white/8 font-mono text-[10.5px] text-fg-2">1</span>
            <span className="ui-label">MCP endpoint</span>
          </div>
          <div className="flex items-stretch gap-2">
            <code className="ui-card-inset flex min-h-[42px] flex-1 items-center break-all px-3 py-2 font-mono text-[12.5px] text-teal select-all">
              {endpoint}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy("endpoint", endpoint)}
              className="ui-btn ui-btn-secondary !px-3"
              aria-label="Copy endpoint"
            >
              <Icon name={copiedId === "endpoint" ? "check" : "copy"} className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-white/8 font-mono text-[10.5px] text-fg-2">2</span>
            <label htmlFor="connect-key" className="ui-label">
              Agent key <span className="text-fg-3">(optional)</span>
            </label>
          </div>
          <input
            id="connect-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="syn_… from the Agents page"
            className="ui-input font-mono"
          />
          <p className="ui-hint">Stays in this tab, never sent. Empty keeps a placeholder.</p>
        </div>
      </section>

      {copyError && (
        <div role="alert" className="ui-alert synapse-fade-in">
          {copyError}
        </div>
      )}

      <section className="space-y-3 min-w-0">
        <div className="flex items-center gap-2">
          <span className="grid h-5 w-5 place-items-center rounded-full bg-white/8 font-mono text-[10.5px] text-fg-2">3</span>
          <h2 className="ui-section-title">Pick your client</h2>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <div
            role="tablist"
            aria-label="MCP clients"
            className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 lg:flex-col lg:overflow-visible lg:pb-0"
          >
            {snippets.map((snippet) => {
              const selected = snippet.id === current.id;
              return (
                <button
                  key={snippet.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveId(snippet.id)}
                  className={`synapse-press flex shrink-0 items-center justify-between gap-2 rounded-[10px] border px-3.5 py-2.5 text-left text-[13px] font-medium cursor-pointer ${
                    selected
                      ? "border-line-strong bg-white/[0.07] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                      : "border-transparent text-fg-2 hover:bg-white/[0.04] hover:text-fg"
                  }`}
                >
                  <span className="whitespace-nowrap lg:whitespace-normal">{snippet.title}</span>
                  <span className="hidden font-mono text-[10px] uppercase tracking-wider text-fg-3 lg:inline">
                    {snippet.language}
                  </span>
                </button>
              );
            })}
          </div>

          <div key={current.id} role="tabpanel" className="ui-card overflow-hidden min-w-0 synapse-fade-in">
            <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
              <div className="min-w-0 max-w-prose">
                <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">{current.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-fg-2">{current.where}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(current.id, current.text)}
                className="ui-btn ui-btn-primary ui-btn-sm"
              >
                <Icon name={copiedId === current.id ? "check" : "copy"} className="h-3.5 w-3.5" />
                {copiedId === current.id ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="ui-code relative">
              <span className="absolute right-4 top-3 font-mono text-[10px] uppercase tracking-wider text-fg-3">
                {current.language}
              </span>
              <pre className="overflow-x-auto px-5 py-4 pr-16 text-[12px] sm:text-[12.5px]">
                <code>{current.text}</code>
              </pre>
            </div>
          </div>
        </div>
      </section>

      <section className="ui-card p-5 sm:p-6">
        <h2 className="ui-section-title">Eight tools, one memory</h2>
        <p className="mt-1.5 ui-hint">
          Each key is attributed separately. Revoke one on the Agents page and that client gets 401 immediately.
        </p>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {TOOLS.map((tool) => (
            <code key={tool} className="ui-kbd !px-2 !py-1 text-[12px]">
              {tool}
            </code>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function ConnectPage() {
  return (
    <AuthGuard>
      <ConnectManager />
    </AuthGuard>
  );
}
