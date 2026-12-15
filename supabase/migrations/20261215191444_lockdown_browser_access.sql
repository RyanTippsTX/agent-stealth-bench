-- Lock down browser/API access after PR #10 (server-only database access).
-- Browsers use Supabase only for auth. All data access is the server role agent_stealth_bench_backend.

drop policy if exists "subjects_select_own" on public.subjects;
drop policy if exists "subjects_insert_own" on public.subjects;
drop policy if exists "subjects_update_own" on public.subjects;
drop policy if exists "subjects_delete_own" on public.subjects;
drop policy if exists "runs_select_own" on public.runs;
drop policy if exists "runs_insert_own" on public.runs;
drop policy if exists "runs_delete_own" on public.runs;
drop policy if exists "run_events_select_own" on public.run_events;

revoke all on table public.subjects, public.runs, public.run_events,
  public.owners, public.owner_credentials, public.ip_reputation_cache
  from anon, authenticated;
revoke insert (subject_id) on table public.runs from anon, authenticated;

revoke all on sequence public.run_events_id_seq, public.owner_credentials_id_seq
  from anon, authenticated;

revoke execute on function public.get_run_task(text) from public, anon, authenticated;
revoke execute on function public.record_run_event(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.complete_run(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.get_ip_reputation_cache(text) from public, anon, authenticated;
revoke execute on function public.upsert_ip_reputation_cache(text, jsonb) from public, anon, authenticated;

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
