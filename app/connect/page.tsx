"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import AuthGuard from "@/components/AuthGuard";

// Connect page: copy-ready MCP setup snippets per client. The endpoint is
// derived from the current origin, so the snippets are correct on localhost
// and on the deployed domain. A pasted key only lives in this tab's memory
// and is never sent anywhere by this page.

const KEY_PLACEHOLDER = "<your-agent-key>";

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

  return (
    <div className="space-y-5 synapse-enter min-w-0">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">Connect an agent</h1>
        <p className="text-xs sm:text-sm text-ink/70">
          Synapse speaks MCP over streamable HTTP. Any MCP client can connect with a per-agent key,
          sent as <code className="font-mono">Authorization: Bearer &lt;key&gt;</code> or the legacy{" "}
          <code className="font-mono">x-synapse-key</code> header.
        </p>
      </div>

      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ink">MCP endpoint</label>
            <code className="block break-all rounded-lg bg-dark px-3 py-2 font-mono text-xs text-teal select-all">
              {endpoint}
            </code>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="connect-key" className="block text-xs font-medium text-ink">
              Agent key (optional, fills the snippets below)
            </label>
            <input
              id="connect-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="syn_… (create one on the Agents page)"
              className="min-h-[42px] w-full rounded-[8px] border border-border bg-canvas-bg px-3 font-mono text-sm text-ink outline-none focus:border-teal focus:ring-2 focus:ring-teal/25"
            />
            <p className="text-[11px] text-ink/65">
              The key stays in this tab and is never sent by this page. Leave it empty to copy
              snippets with a placeholder.
            </p>
          </div>
        </div>
      </section>

      {copyError && (
        <div role="alert" className="rounded-[12px] bg-accent px-4 py-3 text-sm font-medium text-ink synapse-fade-in">
          {copyError}
        </div>
      )}

      <div className="space-y-4">
        {snippets.map((snippet, idx) => (
          <section
            key={snippet.id}
            style={{ "--stagger-index": Math.min(idx, 12) } as CSSProperties}
            className="synapse-stagger overflow-hidden rounded-[16px] border border-border bg-surface min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-ink">{snippet.title}</h2>
                <p className="mt-0.5 text-xs text-ink/70">{snippet.where}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(snippet.id, snippet.text)}
                className="synapse-press min-h-[40px] shrink-0 rounded-[8px] bg-teal px-4 text-xs font-semibold text-ink hover:opacity-90 cursor-pointer"
              >
                {copiedId === snippet.id ? "Copied!" : "Copy"}
              </button>
            </div>
            <pre className="overflow-x-auto bg-dark px-4 py-3 font-mono text-[11px] leading-relaxed text-white sm:px-5 sm:text-xs">
              <code>{snippet.text}</code>
            </pre>
          </section>
        ))}
      </div>

      <p className="text-xs text-ink/65">
        Eight tools: search_notes, read_note, write_note, list_notes, get_graph, recent_activity,
        whoami, delete_note. One key per agent, so activity is attributed per agent. Revoke a key on
        the Agents page and that client gets 401 immediately.
      </p>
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
