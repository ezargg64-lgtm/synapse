# Synapse

One shared brain for your AI agents.

If you run more than one agent, you retell the same context every time you switch.
Synapse gives them one memory: Markdown notes with wikilinks, an MCP server your
agents read and write through, a key per agent so every touch is attributed, and a
live dashboard where you watch agents enter the brain and light up the notes they use.

Built from scratch for Syntax Hacks 2026, Best Agent-Powered App track.
Deadline 18 January 2027, 05:00 WIB.

## How it works

- Notes live in Supabase Postgres. `[[wikilinks]]` become graph edges.
- Agents connect over MCP (streamable HTTP) with a per-agent API key.
- Eight tools: `search_notes`, `read_note`, `write_note`, `list_notes`,
  `get_graph`, `recent_activity`, `whoami`, `delete_note`.
- Every tool call writes an activity row. The dashboard subscribes in realtime,
  so the graph node an agent just touched glows in that agent's color.

## Stack

Next.js + TypeScript on Vercel, Supabase Postgres + Realtime. No other services.

## Setup

1. Create a Supabase project, run `supabase/schema.sql`, then `supabase/seed.sql`.
2. Copy `.env.example` to `.env.local` and fill in the values.
3. `npm install && npm run dev`
4. Log in as owner, create an agent key on the Agents page, then connect your
   MCP client using the snippets on the dashboard's Connect page (below).

## Connect an agent

Endpoint: `https://<your-domain>/api/mcp` — MCP over streamable HTTP,
stateless, JSON responses. Authenticate with a per-agent key as
`Authorization: Bearer <key>` (the legacy `x-synapse-key: <key>` header is
accepted too). A wrong or revoked key gets 401. The dashboard Connect page
generates these snippets with your real endpoint filled in.

Claude Code:

```bash
claude mcp add --transport http synapse https://<your-domain>/api/mcp \
  --header "Authorization: Bearer <your-agent-key>"
```

Cursor (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "synapse": {
      "url": "https://<your-domain>/api/mcp",
      "headers": { "Authorization": "Bearer <your-agent-key>" }
    }
  }
}
```

Antigravity CLI:

```bash
agy mcp add --type http --header "Authorization: Bearer <your-agent-key>" \
  synapse https://<your-domain>/api/mcp
```

Hermes (`~/.hermes/config.yaml`):

```yaml
mcp_servers:
  synapse:
    url: "https://<your-domain>/api/mcp"
    headers:
      Authorization: "Bearer ${SYNAPSE_KEY}"
    enabled: true
```

Any other MCP client (DeepSeek harness included): streamable HTTP transport,
the endpoint URL above, and the Bearer header. One key per agent, so every
read and write in the activity feed is attributed.

## Disclosure

Written with AI assistance (Antigravity CLI and Muse). Architecture, product
decisions, and review by Ahmad Subhi Maezar. Libraries are credited in
`package.json`. No code copied from Memora or other memory products; the
concept of a shared agent brain inspired the build, the implementation is ours.
