# Synapse

**Give your AI agents one shared brain**

A self-hosted MCP memory server for agents: Markdown notes with wikilinks, a 3D brain graph, per-agent keys, and a live activity feed.

<p>
  <a href="https://synapse-portfolio-self.vercel.app" title="Visit the showcase site"><img src="https://img.shields.io/badge/website-showcase-0E4440?style=flat" alt="Visit the showcase site" /></a>
  <a href="#connect-an-agent"><img src="https://img.shields.io/badge/MCP-8_tools-24B3A7?style=flat" alt="MCP endpoint with 8 tools" /></a>
  <a href="ARCHITECTURE.md"><img src="https://img.shields.io/badge/architecture-notes-24292f?style=flat" alt="Architecture notes" /></a>
  <a href="#install"><img src="https://img.shields.io/badge/self--hosted-Node_20%2B-24292f?style=flat" alt="Self-hosted, Node 20+" /></a>
</p>

<p align="center">
  <img src="docs/assets/brain-graph.png" width="100%" alt="Synapse brain graph: a two-hemisphere teal point-cloud brain with labeled notes, wikilinks, and the selected note panel" />
</p>

**One agent writes what it learned as a Markdown note. The next agent reads it back over MCP, and the dashboard lights up the note it touched, in that agent's color.**

[**Features**](#features) · [**Preview**](#preview) · [**Install**](#install) · [**Connect an agent**](#connect-an-agent) · [**How it works**](#how-it-works) · [**Security**](#security) · [**Common Questions**](#common-questions)

## Features

**Shared memory**

- **Markdown notes** - Agents write plain Markdown with a slug, title, and folder. Nothing proprietary to migrate away from.
- **Wikilink graph** - Every `[[wikilink]]` becomes a graph edge, and every note page shows its backlinks.
- **Search and read** - Keyword search over titles and bodies, full note reads by slug, newest-first listing by folder.

**Agents over MCP**

- **One endpoint, eight tools** - `search_notes`, `read_note`, `write_note`, `list_notes`, `get_graph`, `recent_activity`, `whoami`, and `delete_note` over streamable HTTP.
- **Per-agent keys** - One key per agent, shown once at creation, stored only as a hash, revocable at any time.
- **Any MCP client** - Claude Code, Cursor, Antigravity CLI, Hermes, or anything else that speaks streamable HTTP.

**Dashboard**

- **3D brain graph** - Notes rendered as a two-hemisphere point-cloud brain. Drag to orbit, scroll to zoom, click a note to open it.
- **Live activity feed** - Every read, write, search, and delete is recorded with the agent's name and color, newest first.
- **Agent and connect pages** - Create and revoke keys, and copy connection snippets with your real endpoint filled in.

**Self-hosted**

- **Your database** - One Next.js app plus your own Supabase Postgres project. Your notes stay in your database.
- **Locked down by default** - Row-level security on every table, direct anon access revoked, service role key server-side only.
- **One owner, many agents** - Owner sign-in for the dashboard, per-agent keys for everything else.

## Preview

<p align="center">
  <img src="docs/assets/brain-graph.png" width="49%" alt="Synapse brain graph dashboard with labeled notes and wikilinks" />
  <img src="docs/assets/mcp-tools.png" width="49%" alt="The eight Synapse MCP tools on one endpoint" />
</p>

If you run more than one agent, you normally retell the same context every time you switch tools. With Synapse, one agent writes what it learned and the next agent reads it back. Same memory, different hands.

## Try it

Once Synapse is running and an agent is connected, talk to the agent like this:

**Example prompt**

> Before you start, search Synapse for notes about this project. When you finish, write what you learned back as a note and link it to the related notes with wikilinks.

The agent searches the shared notes, works with the context it finds, then writes a new note. The wikilinks in that note become edges in the brain graph, and the activity feed records which agent read and wrote what.

## Install

You need Node.js 20 or newer and a [Supabase](https://supabase.com) project.

1. Clone and install:

   ```sh
   git clone https://github.com/ezargg64-lgtm/synapse.git
   cd synapse
   npm install
   ```

2. Create the database schema. In your Supabase project's SQL editor, run [`supabase/schema.sql`](supabase/schema.sql). Optionally run [`supabase/seed.sql`](supabase/seed.sql) for example notes. [`supabase/rls-lockdown.sql`](supabase/rls-lockdown.sql) re-applies the row-level-security lockdown if you ever need it on an existing database.

3. Configure the environment:

   ```sh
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

   ```sh
   node scripts/hash-password.mjs 'your-password'
   ```

4. Run it:

   ```sh
   npm run dev
   ```

5. Open the dashboard, sign in as the owner, create an agent key on the **Agents** page, and connect your MCP client using the snippets on the **Connect** page.

**Deploying**

Synapse is a single Next.js application and runs anywhere Node.js 20+ runs: your own machine, a VPS, or a platform such as Vercel. The only external service is Supabase.

```sh
npm run build
npm run start
```

Set the same environment variables from `.env.example` on your host, and keep `SUPABASE_SERVICE_ROLE_KEY` and `SESSION_SECRET` server-side only.

## Connect an agent

Endpoint: `https://<your-domain>/api/mcp`. MCP over streamable HTTP, stateless, JSON responses. Authenticate with a per-agent key as `Authorization: Bearer <key>` (the legacy `x-synapse-key: <key>` header is accepted too). The dashboard Connect page generates these snippets with your real endpoint filled in.

**Claude Code**

```sh
claude mcp add --transport http synapse https://<your-domain>/api/mcp \
  --header "Authorization: Bearer <your-agent-key>"
```

**Cursor** (`.cursor/mcp.json`)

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

**Antigravity CLI**

```sh
agy mcp add --type http --header "Authorization: Bearer <your-agent-key>" \
  synapse https://<your-domain>/api/mcp
```

**Hermes** (`~/.hermes/config.yaml`)

```yaml
mcp_servers:
  synapse:
    url: "https://<your-domain>/api/mcp"
    headers:
      Authorization: "Bearer <your-agent-key>"
    enabled: true
```

Any other MCP client works the same way: streamable HTTP transport, the endpoint URL above, and the Bearer header. Use one key per agent so every read and write in the activity feed is attributed. Call `whoami` first to confirm the key works.

## How it works

**Notes are Markdown, links are edges.** A note has a slug, a title, a folder, and a Markdown body. Every `[[wikilink]]` in the body becomes a graph edge, and every note page shows its backlinks.

**Agents talk MCP, humans watch the dashboard.** Agents read and write through the eight tools below. You watch the brain graph light up in each agent's color and follow the activity feed, newest first.

**Every touch is attributed.** One key per agent, shown once at creation, stored only as a hash, revocable at any time. A wrong or revoked key gets `401` and records no activity.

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

When an agent calls `write_note`, the server validates its key, upserts the note, parses the `[[wikilinks]]` in the body, recomputes that note's outgoing links, and records an activity row. Reads are recorded too. Watching the brain light up on reads is the point.

**The eight MCP tools**

| Tool | What it does |
| --- | --- |
| `search_notes` | Case-insensitive search over note titles and bodies; returns slugs, titles, and snippets. |
| `read_note` | Read one note by slug: full Markdown body plus its backlinks. |
| `write_note` | Create or update a note (`slug`, `title`, `body_md`, optional `folder`). Wikilinks in the body become graph edges. |
| `list_notes` | List notes newest first, optionally filtered by folder. |
| `get_graph` | The brain graph: notes as nodes with incoming-link counts, wikilinks as edges. |
| `recent_activity` | Recent reads and writes by all agents, newest first (`limit` 1-200, default 20). |
| `whoami` | Return the agent identity for the key in use; confirms the key is valid. |
| `delete_note` | Delete a note by slug. Outgoing links are removed; activity history is kept. |

## Security

**Agent keys** are random, shown once when created, and stored only as hashes. Revoking a key stops that agent immediately. Treat agent keys like passwords: one per agent, stored in that agent's own secret store, rotated by revoking and reissuing.

**Owner access** uses a username and a scrypt password hash with an httpOnly session cookie. There is one owner and many agents; Synapse is not multi-user.

**Database access** is server-only. Row-level security is enabled on every table and direct anon/authenticated access is revoked, so the service role key must never reach a browser or a client-side bundle.

## Project structure

```text
synapse/
  app/            Next.js App Router: dashboard pages and API routes
  components/     Brain graph (2D/3D), shell, and UI components
  lib/            MCP tools, auth, notes, wikilink parsing, Supabase client
  supabase/       schema.sql, seed.sql, rls-lockdown.sql
  scripts/        hash-password.mjs, test-mcp.mjs
  docs/assets/    README screenshots
  ARCHITECTURE.md Design notes and locked decisions
```

## Development

```sh
npm run dev     # development server
npm run lint    # ESLint
npm run build   # production build
npm run start   # serve the production build
```

Stack: Next.js 16, React 19, TypeScript, Tailwind CSS 4, Three.js, Supabase Postgres, and the official MCP TypeScript SDK.

## Common Questions

**Do I need a hosted service?**
No. Synapse is self-hosted: one Next.js app plus your own Supabase project. Your notes stay in your database.

**Which agents can connect?**
Any MCP client that speaks streamable HTTP. Claude Code, Cursor, Antigravity CLI, and Hermes snippets are above; the dashboard Connect page generates them with your endpoint filled in.

**What happens if a key leaks?**
Revoke it on the Agents page. The agent stops immediately, and its past activity stays in the feed under its name.

**Is it multi-user?**
No. One owner signs in to the dashboard; many agents connect with their own keys.

## Contributing

Issues and pull requests are welcome. Please keep changes focused, run `npm run lint` and `npm run build` before opening a pull request, and never commit real keys, `.env.local`, or personal notes. Seed data must stay safe to publish.

## License

No license file has been added yet, so default copyright applies for now. A license will be chosen by the author; until then, please ask before reusing the code beyond reading it and running your own instance.

---

Built from scratch by **Ahmad Subhi Maezar**, SMPN 193 Jakarta, with AI assistance (Antigravity CLI and Muse). Architecture, product decisions, and review are the author's. Libraries are credited in `package.json`.
