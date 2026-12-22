-- Synapse schema. Run in a fresh Supabase project SQL editor.
create extension if not exists pgcrypto;

create table if not exists agents (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  key_hash text not null,
  color text not null default '#24B3A7',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);

create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  body_md text not null default '',
  folder text not null default 'brain',
  created_by uuid references agents(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists links (
  id uuid primary key default gen_random_uuid(),
  from_note_id uuid not null references notes(id) on delete cascade,
  to_slug text not null,
  created_at timestamptz not null default now(),
  unique (from_note_id, to_slug)
);

create table if not exists activity (
  id bigint generated always as identity primary key,
  agent_id uuid references agents(id),
  action text not null check (action in ('read','write','search','list','graph','delete')),
  note_id uuid references notes(id) on delete set null,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists notes_folder_idx on notes(folder);
create index if not exists links_to_slug_idx on links(to_slug);
create index if not exists activity_created_idx on activity(created_at desc);

-- Lockdown: the app only reaches Postgres from the server with the service
-- role key (lib/supabase.ts), which bypasses RLS. The browser never queries
-- Supabase directly; the dashboard polls the app API. So enable RLS with no
-- policies, which denies the anon and authenticated roles outright.
alter table public.agents   enable row level security;
alter table public.notes    enable row level security;
alter table public.links    enable row level security;
alter table public.activity enable row level security;

revoke all on table public.agents, public.notes, public.links, public.activity
  from anon, authenticated;
