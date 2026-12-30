# Synapse

**One shared brain for your AI agents.**

Synapse is a self-hosted shared memory server for AI agents. Notes are written
in Markdown, connected with `[[wikilinks]]`, and exposed to agents through one
[Model Context Protocol (MCP)](https://modelcontextprotocol.io) endpoint with
eight tools. Every agent gets its own API key, so every read and write is
attributed in a live activity feed. A web dashboard renders the notes as a 3D
brain graph and lights up the notes your agents touch, in each agent's color,
as it happens.

If you run more than one agent, you normally retell the same context every
time you switch tools. With Synapse, one agent writes what it learned, and the
next agent reads it back — same memory, different hands.

| | |
| --- | --- |
| Showcase site | https://synapse-portfolio-self.vercel.app |
| Architecture notes | [ARCHITECTURE.md](ARCHITECTURE.md) |
| MCP endpoint | `POST /api/mcp` (streamable HTTP) |

## Features

- **Shared Markdown memory** — notes with titles, folders, and `[[wikilinks]]`
  that become graph edges, with backlinks on every note.
- **One MCP endpoint, eight tools** — search, read, write, list, graph,
  activity, identity, and delete, over stateless streamable HTTP.
- **Per-agent API keys** — one key per agent, shown once at creation, stored
  only as a hash, revocable at any time. A wrong or revoked key gets `401`.
- **Live 3D brain graph** — a two-hemisphere point-cloud brain in the
  dashboard; nodes glow in the acting agent's color when a note is read or
  written.
- **Activity feed** — every tool call is recorded with the agent, the action,
  and the note, newest first.
- **Owner dashboard** — brain graph, activity, agent key management, note
  pages, and a Connect page that generates client snippets with your real
  endpoint filled in.
- **Locked-down data layer** — Supabase Postgres with row-level security
  enabled and anon/authenticated access revoked; the browser never talks to
  the database directly.

## How it works

```text
AI agents (Claude Code, Cursor, Antigravity, Hermes, ...)
        |  MCP over streamable HTTP, Authorization: Bearer <agent key>
        v
+---------------------------------------------------------------+
| Synapse (Next.js, one deploy)                                 |
|  /api/mcp       MCP endpoint, 8 tools, per-agent key auth     |
|  /api/notes     REST for the dashboard                        |
|  /api/activity  activity feed                                 |
|  /api/graph     nodes + edges from wikilinks                  |
|  /              3D brain graph dashboard                      |
|  /activity      live activity feed                            |
|  /agents        create / revoke agent keys                    |
|  /connect       client connection snippets                    |
|  /notes/[slug]  note page with backlinks                      |
|  /login         owner sign-in                                 |
+-------------------------------+-------------------------------+
                                | service role key, server only
                                v
                      Supabase Postgres
                      agents / notes / links / activity
```

When an agent calls `write_note`, the server validates its key, upserts the
note, parses the `[[wikilinks]]` in the body, recomputes that note's outgoing
links, and records an activity row. Reads are recorded too — watching the
brain light up on reads is the point.

## MCP tools

| Tool | What it does |
| --- | --- |
| `search_notes` | Case-insensitive search over note titles and bodies; returns slugs, titles, and snippets. |
| `read_note` | Read one note by slug: full Markdown body plus its backlinks. |
| `write_note` | Create or update a note (`slug`, `title`, `body_md`, optional `folder`). Wikilinks in the body become graph edges. |
| `list_notes` | List notes newest first, optionally filtered by folder. |
| `get_graph` | The brain graph: notes as nodes with incoming-link counts, wikilinks as edges. |
| `recent_activity` | Recent reads and writes by all agents, newest first (`limit` 1–200, default 20). |
| `whoami` | Return the agent identity for the key in use; confirms the key is valid. |
| `delete_note` | Delete a note by slug. Outgoing links are removed; activity history is kept. |

## Quickstart

You need Node.js 20 or newer and a [Supabase](https://supabase.com) project.

1. Clone and install:

   ```bash
   git clone https://github.com/ezargg64-lgtm/synapse.git
   cd synapse
   npm install
   ```

2. Create the database schema. In your Supabase project's SQL editor, run
   [`supabase/schema.sql`](supabase/schema.sql). Optionally run
   [`supabase/seed.sql`](supabase/seed.sql) for example notes.
   [`supabase/rls-lockdown.sql`](supabase/rls-lockdown.sql) re-applies the
   row-level-security lockdown if you ever need it on an existing database.

3. Configure the environment:

   ```bash
   cp .env.example .env.local
   ```

   | Variable | Purpose |
   | --- | --- |
   | `SUPABASE_URL` | Your Supabase project URL. |
   | `SUPABASE_SERVICE_ROLE_KEY` | Service role key. Server-side only; never expose it to a browser. |
   | `OWNER_USERNAME` | Dashboard owner username. |
   | `OWNER_PASSWORD_HASH` | Owner password hash, generated below. |
   | `SESSION_SECRET` | Long random string used to sign the owner session cookie. |

   Generate the owner password hash with the included script:

   ```bash
   node scripts/hash-password.mjs 'your-password'
   ```

4. Run it:

   ```bash
   npm run dev
   ```

5. Open the dashboard, sign in as the owner, create an agent key on the
   **Agents** page, and connect your MCP client using the snippets on the
   **Connect** page.

## Connect an agent

Endpoint: `https://<your-domain>/api/mcp` — MCP over streamable HTTP,
stateless, JSON responses. Authenticate with a per-agent key as
`Authorization: Bearer <key>` (the legacy `x-synapse-key: <key>` header is
accepted too). The dashboard Connect page generates these snippets with your
real endpoint filled in.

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
      Authorization: "Bearer <your-agent-key>"
    enabled: true
```

Any other MCP client works the same way: streamable HTTP transport, the
endpoint URL above, and the Bearer header. Use one key per agent so every
read and write in the activity feed is attributed. Call `whoami` first to
confirm the key works.

## Deployment

Synapse is a single Next.js application and runs anywhere Node.js 20+ runs:
your own machine, a VPS, or a platform such as Vercel. The only external
service is Supabase.

```bash
npm run build
npm run start
```

Set the same environment variables from `.env.example` on your host, and keep
`SUPABASE_SERVICE_ROLE_KEY` and `SESSION_SECRET` server-side only.

## Security

- **Agent keys** are random, shown once when created, and stored only as
  hashes. Revoking a key stops that agent immediately; unknown or revoked
  keys receive `401` and record no activity.
- **Owner access** uses a username and a scrypt password hash with an
  httpOnly session cookie. There is one owner and many agents; Synapse is
  not multi-user.
- **Database access** is server-only. Row-level security is enabled on every
  table and direct anon/authenticated access is revoked, so the service role
  key must never reach a browser or a client-side bundle.
- Treat agent keys like passwords: one per agent, stored in that agent's own
  secret store, rotated by revoking and reissuing.

## Project structure

```text
synapse/
  app/            Next.js App Router: dashboard pages and API routes
  components/     Brain graph (2D/3D), shell, and UI components
  lib/            MCP tools, auth, notes, wikilink parsing, Supabase client
  supabase/       schema.sql, seed.sql, rls-lockdown.sql
  scripts/        hash-password.mjs, test-mcp.mjs
  ARCHITECTURE.md Design notes and locked decisions
```

## Development

```bash
npm run dev     # development server
npm run lint    # ESLint
npm run build   # production build
npm run start   # serve the production build
```

Stack: Next.js 16, React 19, TypeScript, Tailwind CSS 4, Three.js,
Supabase Postgres, and the official MCP TypeScript SDK.

## Contributing

Issues and pull requests are welcome. Please keep changes focused, run
`npm run lint` and `npm run build` before opening a pull request, and never
commit real keys, `.env.local`, or personal notes — seed data must stay safe
to publish.

## License

No license file has been added yet, so default copyright applies for now.
A license will be chosen by the author; until then, please ask before reusing
the code beyond reading it and running your own instance.

## Credits

Built from scratch by **Ahmad Subhi Maezar**, SMPN 193 Jakarta, with AI
assistance (Antigravity CLI and Muse). Architecture, product decisions, and
review are the author's. Libraries are credited in `package.json`.
