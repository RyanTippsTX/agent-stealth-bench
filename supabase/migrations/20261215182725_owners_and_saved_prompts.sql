-- Owners, browser-held tests, and saved prompts.
--
-- From this change on, browsers never touch the database. The app server connects to Postgres as
-- its own role (agent_stealth_bench_backend) and checks ownership in its queries. Login is optional
-- and not tied to any auth vendor: tests belong to an `owner`, and an owner is reached through
-- credentials (a browser secret, later maybe a device id, or "<provider>:<user id>" for an account).
--
-- Backward compatible: the currently deployed app (Supabase client + RLS, writing subjects.user_id)
-- keeps working before and after this runs. Its new rows get an owner_id through a trigger, so
-- nothing it creates in the meantime goes missing for the new app.

-- 1. Owners and how a request proves it is one.
create table public.owners (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table public.owner_credentials (
  id bigint generated always as identity primary key,
  owner_id uuid not null references public.owners(id) on delete cascade,
  -- browser: sha256 (hex) of a random secret kept in an httpOnly cookie
  -- device:  reserved for a device-id option
  -- auth:    '<provider>:<user id>', e.g. 'supabase:6f1c…'
  kind text not null check (kind in ('browser', 'device', 'auth')),
  key text not null check (char_length(key) between 1 and 200),
  created_at timestamptz not null default now(),
  unique (kind, key)
);
create index owner_credentials_owner_id_idx on public.owner_credentials(owner_id);

-- 2. Tests belong to an owner. user_id stays for the currently deployed app and becomes optional.
alter table public.subjects add column if not exists owner_id uuid references public.owners(id) on delete cascade;
create index if not exists subjects_owner_id_idx on public.subjects(owner_id);
alter table public.subjects alter column user_id drop not null;
alter table public.runs alter column user_id drop not null;

-- 3. The prompt a run was given and its template version (written by the server right after insert).
alter table public.runs
  add column if not exists prompt text check (prompt is null or char_length(prompt) <= 4000),
  add column if not exists prompt_template text check (prompt_template is null or char_length(prompt_template) <= 40);

-- 4. Existing accounts become owners (owner id = their user id) with a Supabase credential.
create or replace function public.owner_for_supabase_user(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.owners (id) values (p_user_id) on conflict (id) do nothing;
  insert into public.owner_credentials (owner_id, kind, key)
  values (p_user_id, 'auth', 'supabase:' || p_user_id::text)
  on conflict (kind, key) do nothing;
  return (select owner_id from public.owner_credentials where kind = 'auth' and key = 'supabase:' || p_user_id::text);
end;
$$;
revoke execute on function public.owner_for_supabase_user(uuid) from public, anon, authenticated;

select public.owner_for_supabase_user(u.user_id) from (select distinct user_id from public.subjects where user_id is not null) u;
update public.subjects s
   set owner_id = c.owner_id
  from public.owner_credentials c
 where s.owner_id is null and s.user_id is not null and c.kind = 'auth' and c.key = 'supabase:' || s.user_id::text;

-- Rows the currently deployed app inserts (user_id set, no owner_id) get their owner too.
create or replace function public.subjects_fill_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.owner_id is null and new.user_id is not null then
    new.owner_id := public.owner_for_supabase_user(new.user_id);
  end if;
  return new;
end;
$$;
revoke execute on function public.subjects_fill_owner() from public, anon, authenticated;
create trigger subjects_fill_owner before insert on public.subjects for each row execute function public.subjects_fill_owner();

-- 5. Access. Browsers get nothing on the new tables; the backend role gets full access through
-- explicit policies (it is not the table owner, so RLS applies to it).
alter table public.owners enable row level security;
alter table public.owner_credentials enable row level security;
revoke all on public.owners, public.owner_credentials from anon, authenticated;
grant select, insert, update, delete on public.owners, public.owner_credentials to agent_stealth_bench_backend;
grant select, insert, update, delete on public.subjects, public.runs, public.run_events to agent_stealth_bench_backend;

create policy backend_all on public.owners for all to agent_stealth_bench_backend using (true) with check (true);
create policy backend_all on public.owner_credentials for all to agent_stealth_bench_backend using (true) with check (true);
create policy backend_all on public.subjects for all to agent_stealth_bench_backend using (true) with check (true);
create policy backend_all on public.runs for all to agent_stealth_bench_backend using (true) with check (true);
create policy backend_all on public.run_events for all to agent_stealth_bench_backend using (true) with check (true);

-- The server calls the token-validated run-page functions and the IP cache functions on its own
-- connection now (it already can through service_role membership; this makes it explicit).
grant execute on function public.get_run_task(text) to agent_stealth_bench_backend;
grant execute on function public.record_run_event(text, text, jsonb) to agent_stealth_bench_backend;
grant execute on function public.complete_run(text, text, jsonb) to agent_stealth_bench_backend;
grant execute on function public.get_ip_reputation_cache(text) to agent_stealth_bench_backend;
grant execute on function public.upsert_ip_reputation_cache(text, jsonb) to agent_stealth_bench_backend;
