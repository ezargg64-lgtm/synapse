# Synapse Architecture

## Prinsip
Satu aplikasi, satu repo, satu deploy. Mesin memory dan dashboard dalam Next.js yang sama.
Agent masuk lewat MCP, manusia masuk lewat dashboard, data sama di Supabase Postgres.

## Diagram

```
Jarvis / Endro / Asep
        |  MCP over HTTP, header x-synapse-key: <agent key>
        v
+------------------------------- Vercel -------------------------------+
| Next.js app                                                          |
|  /api/mcp          MCP endpoint, 8 tool, auth key per agent          |
|  /api/notes        REST untuk dashboard                               |
|  /api/activity     feed aktivitas                                     |
|  /api/graph        node + edge dari wikilink                          |
|  /                 Brain graph (canvas 2D)                            |
|  /activity         feed live                                          |
|  /agents           kartu agent, buat/cabut key                         |
|  /notes/[slug]     baca note, backlink                                |
|  /login            owner                                              |
+----------------------------------+-----------------------------------+
                                   | service role key, server only
                                   v
                         Supabase Postgres
                         agents / notes / links / activity / owner
                         Realtime: activity + notes
```

## Auth
- Owner: username + password hash (bcrypt/argon2), session cookie httpOnly.
- Agent: API key acak 32 byte, ditampilkan sekali saat dibuat, database simpan SHA-256 hash.
  Header `x-synapse-key`. Key salah atau dicabut = 401, tidak ada activity tercatat.
- Supabase service role key hanya di server, tidak pernah ke browser.
  Browser baca lewat API route aplikasi, realtime lewat channel publik terbatas activity.

## Alur tulis note
1. Agent panggil write_note(slug, title, body_md, folder).
2. Server validasi key, upsert notes, parse [[wikilink]] dari body.
3. links dihitung ulang untuk note itu: hapus lama, insert baru.
4. activity dicatat: agent, write, note, waktu. agents.last_seen_at diperbarui.
5. Realtime broadcast activity, dashboard menyalakan node note itu.

## Alur baca
search_notes / read_note / list_notes / get_graph / recent_activity / whoami / delete_note.
Semua kecuali whoami mencatat activity. Baca juga menyalakan node, itu inti demonya.

## Graph
Node = note, ukuran dari jumlah link masuk. Edge = wikilink. Warna node per folder,
node yang baru disentuh menyala warna agent-nya lalu memudar 2 detik.
Render canvas 2D, layout force sederhana ditulis sendiri atau d3-force.
Batas tampil 300 node, sisanya diringkas per folder.

## Realtime
Supabase Realtime subscribe tabel activity insert. Dashboard terima event,
tambah baris feed, nyalakan node, update status agent. Fallback polling 5 detik
kalau realtime putus, supaya demo tidak pernah terlihat mati.

## Seed dan fallback demo
Seed note contoh aman publik, 12-15 note saling link, 3 agent contoh dengan activity contoh.
Kalau database kosong atau agent offline, dashboard tetap hidup dari seed.
Tidak ada data pribadi Ahmad di seed, repo dan demo publik.

## Struktur repo
```
synapse/
  app/            Next.js app router, halaman dan api route
  lib/            supabase client, auth, wikilink parser, mcp tools
  supabase/       schema.sql, seed.sql
  public/
  README.md       masalah, cara kerja, setup, disclose AI
  PLAN.md         rencana hackathon
  ARCHITECTURE.md file ini
```

## Env
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY (server only)
- SUPABASE_ANON_KEY (realtime browser)
- OWNER_USERNAME, OWNER_PASSWORD_HASH
- SESSION_SECRET

## Keputusan yang sudah dikunci
- Tanpa Memora, semua kode sendiri.
- MCP transport streamable HTTP di route handler, bukan server terpisah.
- Note disimpan di Postgres, bukan file, supaya deploy Vercel tidak butuh disk.
- Wikilink format [[slug]] atau [[slug|label]].
- Satu owner, banyak agent. Tidak ada multi-user.
