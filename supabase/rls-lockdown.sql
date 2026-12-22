-- Synapse RLS lockdown. Run once in the existing Supabase project SQL editor.
-- The app only talks to Postgres from the server with the service role key
-- (lib/supabase.ts). The browser never queries Supabase directly and the
-- dashboard polls the app API, so no anon/authenticated policy is needed.
-- Enabling RLS with no policies denies anon and authenticated roles;
-- the service role bypasses RLS, so the app keeps working unchanged.

alter table public.agents   enable row level security;
alter table public.notes    enable row level security;
alter table public.links    enable row level security;
alter table public.activity enable row level security;

-- Defense in depth: drop table privileges for the public-facing roles.
revoke all on table public.agents, public.notes, public.links, public.activity
  from anon, authenticated;

-- Realtime is not used by the current dashboard (it polls /api/activity).
-- Remove the tables from the realtime publication so row changes are not
-- broadcast to anon subscribers. Safe to re-run: guarded by existence check.
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'activity'
  ) then
    alter publication supabase_realtime drop table public.activity;
  end if;
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notes'
  ) then
    alter publication supabase_realtime drop table public.notes;
  end if;
end $$;
