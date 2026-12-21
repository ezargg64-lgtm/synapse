# Synapse — Prep untuk kebut 21 Des 2026 22.52 WIB

Status persiapan (21 Des 2026 ~21.57 WIB). Jangan scaffold sebelum jam itu,
kuota Gemini 5 jam agy baru reset 22.50 WIB.

## Yang sudah siap dan terverifikasi

- Repo GitHub publik: https://github.com/ezargg64-lgtm/synapse (branch master)
- Supabase project baru khusus Synapse, akun ezargg64@gmail.com
  (Composio `supabase_malmy-hewn`, org "Vibecoder GILAK"):
  - name `synapse`, ref `rkqdrwxzzermqfbbnhdi`, region `ap-southeast-1` (Singapore)
  - status saat dibuat: ACTIVE_HEALTHY
  - URL: https://rkqdrwxzzermqfbbnhdi.supabase.co
  - `supabase/schema.sql` sudah dijalankan, terverifikasi 4 tabel:
    `activity`, `agents`, `links`, `notes`
  - `supabase/seed.sql` sudah dijalankan, terverifikasi:
    3 agents (Jarvis/Endro/Asep, key hash placeholder nonaktif),
    14 notes, 24 links, 6 activity
  - Project rohis dan museos tidak disentuh
- Kredensial Supabase (db password, anon key, service role key) hanya ada di
  `~/workspace/synapse-private/supabase.env` di VM, chmod 600, di luar repo.
  Jangan commit, jangan tempel ke chat. Saat scaffold, salin nilainya ke
  `.env.local` lokal (sudah masuk .gitignore) dan ke env Vercel lewat dashboard/connector.
- Vercel: connector connected, user `ezargg64@gmail.com` / `ezargg64-4449`,
  plan hobby, default team `team_s3kiy6ZsZzJSnW6h0MMgFBqy`
  (scope `ezargg64-4449s-projects`).

## Yang masih butuh Ahmad

1. Vercel scope re-auth. `list_projects` balas 403: "You must re-authenticate
   to this scope" untuk `ezargg64-4449s-projects`, dan tool
   `authorize_team_access` yang disarankan error-nya tidak tersedia di connector.
   Jadi project Vercel `synapse` belum dibuat dan belum terhubung ke repo.
   Ahmad: buka Vercel, login ezargg64@gmail.com, buat/import project dari
   repo `ezargg64-lgtm/synapse` (framework Next.js, root directory `.`),
   atau re-auth connector Vercel di Muse supaya scope timnya kebuka.
   Jangan deploy sebelum ada kode aplikasi, build kosong cuma bikin bingung.
2. Owner password. Tentukan `OWNER_USERNAME` dan password owner saat scaffold,
   hash-nya masuk env, password aslinya jangan ke chat/repo.
3. Kalau agy limit di tengah kebut: login ulang OAuth pakai
   ejarganteng24@gmail.com, lanjut model `gemini-4-hydrogen-high`.

## Scaffold (jalankan jam 22.52, bukan sekarang)

Repo sudah berisi PLAN/ARCHITECTURE/README/supabase, jadi scaffold di tempat,
jangan timpa file itu. Urutan:

```bash
cd ~/workspace/synapse
# Next.js + TypeScript + Tailwind, app router, tanpa src dir, alias @/*
npx create-next-app@latest . --typescript --tailwind --eslint --app \
  --no-src-dir --import-alias "@/*" --use-npm --yes
# kalau create-next-app menolak folder tidak kosong, scaffold ke /tmp/synapse-app
# lalu salin hasilnya ke repo, pertahankan PLAN.md ARCHITECTURE.md README.md supabase/
```

Dependency tambahan:

```bash
npm install @supabase/supabase-js @modelcontextprotocol/sdk zod
npm install react-markdown remark-gfm
npm install d3-force
npm install -D @types/d3-force
```

Catatan dependency:
- `@supabase/supabase-js` untuk Postgres + Realtime (server pakai service role,
  browser hanya anon untuk realtime activity).
- `@modelcontextprotocol/sdk` untuk MCP streamable HTTP di `app/api/mcp/route.ts`.
  Kalau SDK ribet di route handler, fallback: implementasi JSON-RPC MCP manual
  (initialize, tools/list, tools/call) — 8 tool saja, tetap sah sebagai MCP.
- `zod` validasi input tool dan API.
- `react-markdown` + `remark-gfm` render note, wikilink diubah jadi link internal
  sebelum render.
- `d3-force` layout graph, render canvas 2D sendiri. Tanpa library graph berat.
- Password hash: pakai `node:crypto` scrypt bawaan, tanpa dependency bcrypt.
- Session: cookie httpOnly ditandatangani HMAC pakai `SESSION_SECRET`, tanpa library auth.

## Env yang harus diisi

Di `.env.local` (lokal) dan Vercel Project Settings > Environment Variables:

```
SUPABASE_URL=https://rkqdrwxzzermqfbbnhdi.supabase.co
SUPABASE_SERVICE_ROLE_KEY=   # dari ~/workspace/synapse-private/supabase.env, server only
SUPABASE_ANON_KEY=           # dari file yang sama, untuk realtime browser
NEXT_PUBLIC_SUPABASE_URL=    # sama dengan SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=
OWNER_USERNAME=              # pilihan Ahmad
OWNER_PASSWORD_HASH=         # scrypt hash, generate lokal, jangan commit password
SESSION_SECRET=              # acak 32+ byte, generate lokal
```

Cek `.gitignore` menutup `.env*` kecuali `.env.example` sebelum commit pertama scaffold.

## Urutan kebut jam 22.52 (agy gemini-helium-high)

1. Cek kuota: `PATH=$HOME/.local/bin:$PATH agy usage`, pastikan limit 5 jam reset.
2. Scaffold + dependency di atas, `.env.local` dari env privat.
3. `lib/`: supabase server client, wikilink parser, auth owner, agent key
   (generate 32 byte, simpan SHA-256), activity logger.
4. API routes: `/api/notes`, `/api/notes/[slug]`, `/api/activity`,
   `/api/graph`, `/api/agents`, `/api/auth/login|logout`.
5. MCP `/api/mcp`: 8 tool sesuai PLAN.md, auth header `x-synapse-key`,
   tiap tool catat activity + update `last_seen_at` (kecuali whoami).
6. Dashboard: `/` Brain graph canvas + glow realtime, `/activity`,
   `/agents` (buat/cabut key), `/notes/[slug]`, `/login`.
   Palet teal #24B3A7, accent #F2AA31, light #7CB3AE, dark #0E4440, ink #0A0A0B.
   Motion: ease-out, stagger 50ms, press scale 0.96, 200-300ms.
7. Tes MCP pakai curl: initialize, tools/list, whoami key salah = 401,
   write_note lalu read_note, cek activity bertambah dan links terhitung ulang.
8. Commit kecil-kecil, push. Jangan commit `.env.local`.
9. Vercel: import repo / hubungkan project, isi env, deploy preview dulu,
   cek link dari browser bersih sebelum klaim live.
10. Kalau agy limit: berhenti, kabari Ahmad login ulang ejarganteng24@gmail.com,
    lanjut `gemini-4-hydrogen-high` dari commit terakhir.

## Checklist QA dan bug sweep (sesudah build selesai)

Fungsi:
- [ ] Login owner benar/salah, logout, halaman dashboard tertutup tanpa session
- [ ] Buat agent key, key tampil sekali, hash saja di database, cabut key lalu
      MCP balas 401 dan tidak ada activity baru
- [ ] MCP 8 tool satu-satu lewat curl dan satu client beneran
- [ ] write_note buat baru dan update, wikilink lama hilang dari links,
      wikilink ke slug belum ada tidak bikin error
- [ ] search_notes ketemu judul dan isi, hasil kosong tidak error
- [ ] delete_note hapus note + links, activity tetap ada (note_id null)
- [ ] Graph: node seed 14 tampil, klik node buka note, backlink benar
- [ ] Realtime: tulis note lewat MCP, feed activity dan glow muncul tanpa refresh;
      matikan realtime, fallback polling 5 detik jalan
- [ ] Status agent aktif/idle berubah sesuai last_seen_at

Keamanan:
- [ ] Service role key tidak ada di bundle browser, repo, atau network response publik
- [ ] API dashboard tanpa session balas 401, MCP tanpa key balas 401
- [ ] Input slug/title/body divalidasi, Markdown tidak bisa inject script (XSS)
- [ ] `git log` dan repo publik tidak mengandung secret, cek sebelum submit

Tampilan:
- [ ] Mobile 360px: graph, feed, kartu agent tidak overflow
- [ ] Dark/light terbaca, teks ink di warna terang, putih hanya di dark
- [ ] Motion ease-out, tidak ada animasi linear, tidak ada layout shift besar
- [ ] Database kosong / agent offline: dashboard tetap hidup dari seed,
      tidak ada halaman kosong atau error mentah

Rilis:
- [ ] `npm run build` bersih, tidak ada warning yang menyembunyikan error
- [ ] Deploy Vercel preview, buka link demo dari browser bersih / HP
- [ ] README setup bisa diikuti orang lain: schema.sql, seed.sql, env, MCP header
- [ ] Video demo 2-3 menit, sebut masalah, agent masuk brain live, graph menyala
- [ ] Devpost: deskripsi, repo publik, link live, disclose AI + library,
      target submit 16 Jan 2027, deadline keras 18 Jan 2027 05.00 WIB
