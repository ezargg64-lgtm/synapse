# Synapse — Full Plan

Syntax Hacks 2026 entry. Deadline submit 18 Januari 2027 05.00 WIB (17 Januari 17.00 ET). Target selesai 16 Januari 2027.
Kategori target: Best Agent-Powered App (Agentboxd), plus grand prize.

## Konsep
Satu aplikasi utuh, ditulis dari nol, tanpa Memora.
Masalah: orang yang menjalankan banyak AI agent harus menceritakan ulang konteks tiap pindah agent.
Synapse: satu brain bersama. Agent baca dan tulis note Markdown lewat MCP, tiap agent punya key sendiri,
semua aktivitas tercatat, dan dashboard menampilkan agent masuk/keluar brain secara live.

Agent demo: Jarvis, Endro (Hermes), Asep.

## Stack
- Next.js + TypeScript, deploy Vercel
- Supabase Postgres (project baru khusus Synapse, jangan campur MuseOS/Rohis)
- MCP server: endpoint HTTP di aplikasi yang sama (route handler), transport streamable HTTP
- Auth: owner login sederhana + API key per agent (hash di database, key asli ditampilkan sekali)
- Realtime: Supabase Realtime untuk activity feed dan node menyala
- Graph: render 2D canvas/SVG sendiri atau library ringan, node = note, edge = wikilink
- Palet Ahmad: teal #24B3A7, accent #F2AA31, light #7CB3AE, dark #0E4440, ink #0A0A0B
- Motion rule: ease-out, stagger 50ms, press scale 0.96, durasi 200-300ms

## Skema database
- agents: id, name, key_hash, color, created_at, last_seen_at
- notes: id, slug, title, body_md, folder, created_by (agent id / owner), created_at, updated_at
- links: id, from_note_id, to_slug, created_at (dihitung ulang tiap note disimpan, parse [[wikilink]])
- activity: id, agent_id, action (read/write/search/list/graph), note_id nullable, detail, created_at
- owner: satu baris, username + password hash

## MCP tools (inti, 8)
1. search_notes(query) — cari judul dan isi
2. read_note(slug)
3. write_note(slug, title, body_md, folder) — buat atau update, parse wikilink
4. list_notes(folder?)
5. get_graph() — node dan edge
6. recent_activity(limit)
7. whoami() — agent ini siapa, key valid
8. delete_note(slug)

Setiap panggilan tool menulis baris activity dan update agents.last_seen_at.

## Halaman dashboard
1. Brain (utama): graph note, node menyala saat disentuh agent (realtime), klik node buka note
2. Activity: feed live, agent, aksi, note, waktu
3. Agents: kartu Jarvis/Endro/Asep, status aktif/idle dari last_seen_at, aktivitas terakhir, buat/cabut key
4. Note: baca Markdown ter-render, backlink, riwayat sentuhan agent
5. Login owner

## Yang dipotong (jangan dikerjakan)
Editor note lengkap, canvas, 3D, multi-user, billing, mobile app, 89 tool, import/export,
version history penuh, permission per folder. Semua tidak menambah skor.

## Jadwal
### Minggu 1 (22-28 Des 2026) fondasi
- Repo GitHub publik baru `synapse`, commit pertama
- Project Supabase baru, skema, RLS mati untuk service role saja, key agent dicek di server
- API note + parse wikilink + activity logging
- MCP endpoint + 8 tool, tes dengan curl dan satu agent beneran
- Seed note dari memory Ahmad (yang aman dipublikasikan saja, tanpa data pribadi)

### Minggu 2 (29 Des - 4 Jan) dashboard
- Login owner, halaman Brain graph, Activity realtime, Agents, Note
- Palet dan motion rule diterapkan
- Deploy Vercel, domain vercel.app dulu

### Minggu 3 (5-11 Jan) agent hidup
- Sambungkan Endro/Hermes ke MCP Synapse, Jarvis pakai key sendiri
- Demo scenario: satu agent tulis note, agent lain baca dan lanjutkan, graph menyala live
- Data contoh fallback kalau database kosong saat judging
- README: masalah, cara kerja, setup, disclose AI

### Minggu 4 (12-16 Jan) poles dan submit
- Perbaiki bug, cek mobile, cek link demo dari browser bersih
- Video demo 2-3 menit: masalah, agent masuk brain live, graph menyala, tutup
- Deskripsi Devpost, disclose AI dan library
- Submit target 16 Januari, deadline keras 18 Januari 05.00 WIB

## Risiko dan mitigasi
- Scope melebar: potong daftar di atas, tidak ditambah tanpa menghapus yang lain
- Graph berat di HP: batasi node tampil, render canvas, bukan DOM per node
- Key bocor: hash di database, key asli sekali tampil, bisa dicabut dari halaman Agents
- Demo kosong saat judging: seed data contoh + activity contoh, dashboard tetap hidup tanpa agent online
- Laptop 4GB: build dan deploy lewat Vercel, kerja berat di VM

## Pembagian kerja
- Ahmad: keputusan produk, nama, akun, video demo, submit Devpost
- Jarvis: bangun aplikasi, MCP, dashboard, deploy, README, siapkan submission
- Agent demo (Endro/Asep): baca tulis brain saat demo dan video

## Aturan hackathon yang dijaga
- Semua kode ditulis sesudah 14 Desember 2026, commit history bersih
- Repo publik, link live, README dengan langkah setup
- Disclose AI dan library yang bukan tulisan sendiri
- Satu proyek, satu tim, solo atau sampai 4 orang

## Catatan akun agy (21 Des 2026)
- agy 1.5.25 di VM, OAuth sudah login dan jalan, kuota terbaca.
- Pakai akun ezargg64@gmail.com dulu. Kalau limit, ganti ke ejarganteng24@gmail.com.
- Ganti akun = login ulang OAuth, Ahmad yang lakukan, Jarvis tidak memegang password.
- Kuota 21 Des 21.38 WIB: Gemini weekly 50% (reset 27 Des 10.05 WIB), Gemini 5 jam 1% (reset 21 Des 22.50 WIB),
  Claude/GPT weekly 50% (reset 27 Des 13.57 WIB), Claude/GPT 5 jam 100%.
- Rencana ngebut Ahmad (21 Des 21.52 WIB): tunggu limit 5 jam Gemini reset 22.50 WIB, lalu mulai bangun Synapse
  pakai agy model gemini-helium-high. Kalau limit lagi, ganti akun ke ejarganteng24@gmail.com,
  lanjut pakai gemini-4-hydrogen-high, ngebut non stop.
- Strategi rotasi limit (Ahmad, 21 Des 21.57 WIB): gonta-ganti akun tiap limit 5 jam habis.
  ezargg64 habis, ganti ejarganteng24. ejarganteng24 plan biasa, limitnya weekly, jadi sekali
  kena limit weekly dia istirahat lama, ganti balik ke ezargg64 sambil nunggu limit 5 jam-nya
  reset, lalu pakai model Opus sekalian di ezargg64. Ganti akun tetap login ulang OAuth oleh Ahmad.
