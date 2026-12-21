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
4. Log in as owner, create an agent key on the Agents page, point your MCP
   client at `/api/mcp` with header `x-synapse-key: <key>`.

## Disclosure

Written with AI assistance (Antigravity CLI and Muse). Architecture, product
decisions, and review by Ahmad Subhi Maezar. Libraries are credited in
`package.json`. No code copied from Memora or other memory products; the
concept of a shared agent brain inspired the build, the implementation is ours.
