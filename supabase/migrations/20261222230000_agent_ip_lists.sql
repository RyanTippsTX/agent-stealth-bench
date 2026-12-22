-- Patch for a database that already has the run-first schema: a place to keep the address lists AI
-- vendors publish for their own agents (src/server/agent-ranges.server.ts downloads them and reads
-- them back). One row per source, holding the file as it was served.
-- Matches supabase/migrations/20261215230000_run_first_schema.sql. Safe to run twice.
--
-- Can be applied before or after the app version that uses it: without the table the app keeps the
-- lists in memory only and downloads them again on every cold start.

create table if not exists public.agent_ip_lists (
  source text primary key check (char_length(source) between 1 and 64),
  -- null until the first successful download
  body text check (body is null or char_length(body) <= 300000),
  fetched_at timestamptz,
  -- the last download attempt, successful or not; a failed source is retried at most hourly
  attempted_at timestamptz not null default now()
);

alter table public.agent_ip_lists enable row level security;
revoke all on table public.agent_ip_lists from public, anon, authenticated;
grant all on table public.agent_ip_lists to agent_stealth_bench_backend;
drop policy if exists backend_all on public.agent_ip_lists;
create policy backend_all on public.agent_ip_lists for all to agent_stealth_bench_backend using (true) with check (true);
