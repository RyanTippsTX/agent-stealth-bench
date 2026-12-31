-- agent-stealth-bench schema (run-first). Replaces every earlier migration.
--
--   users ─< runs ─< run_events (raw jsonb)
--   ip_reputation_cache (standalone)
--   agent_ip_lists (standalone)
--
-- Identity is anonymous: a user is a random secret in an httpOnly cookie, stored here only as its
-- sha256. There is no Supabase Auth in the app.
--
-- Browsers never touch the database. The app server connects as agent_stealth_bench_backend
-- (a member of service_role) and checks ownership in its own queries. RLS is on for every table,
-- anon/authenticated get nothing, and the backend role gets full grants and policies on the app's tables.
-- Signal analysis lives in app code, so new signals never need a migration.

-- 1. Remove the previous schema (no-ops on an empty database).
drop trigger if exists subjects_fill_owner on public.subjects;
drop function if exists public.subjects_fill_owner();
drop function if exists public.owner_for_supabase_user(uuid);
drop function if exists public.get_run_task(text);
drop function if exists public.record_run_event(text, text, jsonb);
drop function if exists public.complete_run(text, text, jsonb);
drop function if exists public.get_ip_reputation_cache(text);
drop function if exists public.upsert_ip_reputation_cache(text, jsonb);
drop table if exists public.run_events cascade;
drop table if exists public.runs cascade;
drop table if exists public.subjects cascade;
drop table if exists public.owner_credentials cascade;
drop table if exists public.owners cascade;
drop table if exists public.users cascade;
drop table if exists public.ip_reputation_cache cascade;
drop table if exists public.agent_ip_lists cascade;

-- 2. Tables.
create table public.users (
  id uuid primary key default gen_random_uuid(),
  -- sha256 (hex) of the secret in the user's httpOnly cookie
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  -- how many runs this user has created; numbers the auto titles ("Run #3")
  runs_created integer not null default 0 check (runs_created >= 0),
  created_at timestamptz not null default now()
);

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  -- per-user sequence number, from users.runs_created
  number integer not null check (number > 0),
  -- starts as "Run #<number>", editable
  title text not null check (char_length(title) between 1 and 120),
  -- free text, e.g. the agent's report pasted back
  notes text check (notes is null or char_length(notes) <= 20000),
  -- unguessable token used in the run URL: /r/<token>
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex') check (token ~ '^[0-9a-f]{36}$'),
  -- the phrase the visitor reads from the page and types into the field, upper-case; the app makes it
  -- (src/lib/task-phrase.ts)
  task_code text not null,
  status text not null default 'pending' check (status in ('pending', 'started', 'completed')),
  -- the exact prompt this run was given, and its template version
  prompt text not null check (char_length(prompt) <= 4000),
  prompt_template text not null check (char_length(prompt_template) <= 40),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  -- dashboard organisation: the matrix shows runs by position, lowest on top (the user drags rows to
  -- reorder them; a new or unarchived run goes to the bottom); archived runs leave the matrix for the
  -- archive list. pinned_at is no longer used (pinning was replaced by position).
  position integer,
  pinned_at timestamptz,
  archived_at timestamptz,
  unique (user_id, number)
);
create index runs_user_id_created_at_idx on public.runs(user_id, created_at desc);
create index runs_user_id_position_idx on public.runs(user_id, position);

create table public.run_events (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.runs(id) on delete cascade,
  -- e.g. server_request, pixel, js_beacon, fingerprint, behavior, task_complete
  kind text not null check (kind ~ '^[a-z0-9_:-]{1,40}$'),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index run_events_run_id_idx on public.run_events(run_id, created_at);

create table public.ip_reputation_cache (
  ip text primary key check (char_length(ip) between 1 and 64),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ip_reputation_cache_updated_at_idx on public.ip_reputation_cache(updated_at);

-- The address lists AI vendors publish for their own agents, one row per source, holding the file as
-- it was served. The app downloads them and reads them back (src/server/agent-ranges.server.ts).
create table public.agent_ip_lists (
  source text primary key check (char_length(source) between 1 and 64),
  -- null until the first successful download
  body text check (body is null or char_length(body) <= 300000),
  fetched_at timestamptz,
  -- the last download attempt, successful or not; a failed source is retried at most hourly
  attempted_at timestamptz not null default now()
);

-- 3. Functions. The run page writes only through these; the run token is the credential.
-- Whether a started run has gone quiet: five minutes without an event from its visitor. Such a run is
-- over. Nothing more is recorded for it and its task page is closed, so a later visit (its owner opening
-- the link to see what the agent was asked to do) cannot become the visit the run is assessed from. A run
-- nobody has visited yet never times out. The app shows a run in this state as "Not completed", by the
-- same five minutes (STALE_AFTER_MS in src/lib/run-progress.ts): keep the two in step.
create function public.run_timed_out(p_run_id uuid, p_status text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_status = 'started'
     and coalesce((select max(e.created_at) from public.run_events e where e.run_id = p_run_id) < now() - interval '5 minutes', false);
$$;

create function public.get_run_task(p_token text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object('task_code', r.task_code, 'status', case when public.run_timed_out(r.id, r.status) then 'timed_out' else r.status end)
  from public.runs r where r.token = p_token;
$$;

create function public.record_run_event(p_token text, p_kind text, p_data jsonb default '{}'::jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id uuid;
  v_status text;
  v_completed_at timestamptz;
  v_count int;
begin
  select id, status, completed_at into v_run_id, v_status, v_completed_at from public.runs where token = p_token;
  if v_run_id is null then return false; end if;
  -- A completed run's results are frozen. New visits (page loads, pixels) are ignored; the page that
  -- completed it gets 10 minutes to send what's left (scrolling to the footer, last behavior flush).
  if v_status = 'completed'
     and (p_kind in ('server_request', 'pixel') or now() > v_completed_at + interval '10 minutes') then
    return false;
  end if;
  if public.run_timed_out(v_run_id, v_status) then return false; end if;
  if p_kind is null or p_kind !~ '^[a-z0-9_:-]{1,40}$' then return false; end if;
  if pg_column_size(coalesce(p_data, '{}'::jsonb)) > 262144 then return false; end if;
  select count(*) into v_count from public.run_events where run_id = v_run_id;
  if v_count >= 3000 then return false; end if;
  insert into public.run_events (run_id, kind, data) values (v_run_id, p_kind, coalesce(p_data, '{}'::jsonb));
  update public.runs
     set status = case when status = 'pending' then 'started' else status end,
         started_at = coalesce(started_at, now())
   where id = v_run_id;
  return true;
end;
$$;

-- Checks what the visitor typed against the run's phrase; on a match marks the run completed.
create function public.complete_run(p_token text, p_typed_code text, p_data jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.runs%rowtype;
begin
  select * into v_run from public.runs where token = p_token;
  if not found then return jsonb_build_object('ok', false, 'error', 'unknown_run'); end if;
  -- Already completed: answer the same way, but record nothing (the results are frozen).
  if v_run.status = 'completed' then
    if upper(btrim(coalesce(p_typed_code, ''))) <> v_run.task_code then
      return jsonb_build_object('ok', false, 'error', 'wrong_code');
    end if;
    return jsonb_build_object('ok', true);
  end if;
  if public.run_timed_out(v_run.id, v_run.status) then return jsonb_build_object('ok', false, 'error', 'timed_out'); end if;
  if upper(btrim(coalesce(p_typed_code, ''))) <> v_run.task_code then
    insert into public.run_events (run_id, kind, data)
    values (v_run.id, 'task_wrong_code', jsonb_build_object('typed', left(coalesce(p_typed_code, ''), 40)) || coalesce(p_data, '{}'::jsonb));
    return jsonb_build_object('ok', false, 'error', 'wrong_code');
  end if;
  update public.runs
     set status = 'completed',
         started_at = coalesce(started_at, now()),
         completed_at = coalesce(completed_at, now())
   where id = v_run.id;
  insert into public.run_events (run_id, kind, data) values (v_run.id, 'task_complete', coalesce(p_data, '{}'::jsonb));
  return jsonb_build_object('ok', true);
end;
$$;

create function public.get_ip_reputation_cache(p_ip text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select c.payload
  from public.ip_reputation_cache c
  where c.ip = p_ip
    and c.updated_at >= now() - interval '7 days';
$$;

create function public.upsert_ip_reputation_cache(p_ip text, p_payload jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_ip is null or char_length(btrim(p_ip)) = 0 or char_length(p_ip) > 64 then
    return false;
  end if;
  if p_payload is null or pg_column_size(p_payload) > 16384 then
    return false;
  end if;
  insert into public.ip_reputation_cache (ip, payload, created_at, updated_at)
  values (p_ip, p_payload, now(), now())
  on conflict (ip) do update
    set payload = excluded.payload,
        updated_at = now();
  return true;
end;
$$;

-- 4. Access. RLS everywhere; browsers (anon, authenticated) get nothing.
alter table public.users enable row level security;
alter table public.runs enable row level security;
alter table public.run_events enable row level security;
alter table public.ip_reputation_cache enable row level security;
alter table public.agent_ip_lists enable row level security;

revoke all on table public.users, public.runs, public.run_events, public.ip_reputation_cache, public.agent_ip_lists from public, anon, authenticated;
revoke all on sequence public.run_events_id_seq from public, anon, authenticated;

revoke execute on function public.run_timed_out(uuid, text) from public, anon, authenticated;
revoke execute on function public.get_run_task(text) from public, anon, authenticated;
revoke execute on function public.record_run_event(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.complete_run(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.get_ip_reputation_cache(text) from public, anon, authenticated;
revoke execute on function public.upsert_ip_reputation_cache(text, jsonb) from public, anon, authenticated;

-- The backend role has full control of the app's data (it is not the table owner, so RLS applies
-- to it and it gets explicit policies). It gets nothing outside public: Supabase's auth, storage
-- and other platform schemas are untouched.
grant all on table public.users, public.runs, public.run_events, public.ip_reputation_cache, public.agent_ip_lists to agent_stealth_bench_backend;
grant all on sequence public.run_events_id_seq to agent_stealth_bench_backend;

create policy backend_all on public.users for all to agent_stealth_bench_backend using (true) with check (true);
create policy backend_all on public.runs for all to agent_stealth_bench_backend using (true) with check (true);
create policy backend_all on public.run_events for all to agent_stealth_bench_backend using (true) with check (true);
create policy backend_all on public.ip_reputation_cache for all to agent_stealth_bench_backend using (true) with check (true);
create policy backend_all on public.agent_ip_lists for all to agent_stealth_bench_backend using (true) with check (true);

grant execute on function public.run_timed_out(uuid, text) to agent_stealth_bench_backend;
grant execute on function public.get_run_task(text) to agent_stealth_bench_backend;
grant execute on function public.record_run_event(text, text, jsonb) to agent_stealth_bench_backend;
grant execute on function public.complete_run(text, text, jsonb) to agent_stealth_bench_backend;
grant execute on function public.get_ip_reputation_cache(text) to agent_stealth_bench_backend;
grant execute on function public.upsert_ip_reputation_cache(text, jsonb) to agent_stealth_bench_backend;

-- New objects created by postgres in public stay closed to browsers and open to the backend role
-- (new tables still need RLS enabled and a backend policy in their migration).
alter default privileges for role postgres in schema public grant all on tables to agent_stealth_bench_backend;
alter default privileges for role postgres in schema public grant all on sequences to agent_stealth_bench_backend;
alter default privileges for role postgres in schema public grant execute on functions to agent_stealth_bench_backend;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
