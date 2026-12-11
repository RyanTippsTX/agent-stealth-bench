-- agent-stealth-bench initial schema
-- Model: subjects (agent + tool combo) -> runs (one unguessable URL each) -> run_events (append-only signal records, raw jsonb).
-- Signal analysis (pass/warn/fail + explanations) lives in app code, so new signals never need a migration.
-- Anonymous agent visits write ONLY through the SECURITY DEFINER functions below, which validate the run token.

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  agent text,
  tool text,
  notes text,
  created_at timestamptz not null default now()
);
create index subjects_user_id_idx on public.subjects(user_id);

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- unguessable token used in the run URL: /r/<token>
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  -- the code the agent must read from the page and type into the field
  task_code text not null default upper(encode(extensions.gen_random_bytes(3), 'hex')),
  -- shown to the agent only after a correct task_code is submitted; the human compares it with the agent's report
  confirmation_code text not null default ('CONF-' || upper(encode(extensions.gen_random_bytes(4), 'hex'))),
  status text not null default 'pending' check (status in ('pending', 'started', 'completed')),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);
create index runs_subject_id_idx on public.runs(subject_id);
create index runs_user_id_idx on public.runs(user_id);

create table public.run_events (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.runs(id) on delete cascade,
  -- e.g. server_request, nojs_pixel, js_beacon, fingerprint, behavior, task_complete (free-form, lowercase)
  kind text not null check (kind ~ '^[a-z0-9_:-]{1,40}$'),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index run_events_run_id_idx on public.run_events(run_id, created_at);

alter table public.subjects enable row level security;
alter table public.runs enable row level security;
alter table public.run_events enable row level security;

-- Signed-in users: own rows only.
create policy "subjects_select_own" on public.subjects for select to authenticated using ((select auth.uid()) = user_id);
create policy "subjects_insert_own" on public.subjects for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "subjects_update_own" on public.subjects for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "subjects_delete_own" on public.subjects for delete to authenticated using ((select auth.uid()) = user_id);

create policy "runs_select_own" on public.runs for select to authenticated using ((select auth.uid()) = user_id);
create policy "runs_insert_own" on public.runs for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (select 1 from public.subjects s where s.id = subject_id and s.user_id = (select auth.uid())));
create policy "runs_delete_own" on public.runs for delete to authenticated using ((select auth.uid()) = user_id);

create policy "run_events_select_own" on public.run_events for select to authenticated
  using (exists (select 1 from public.runs r where r.id = run_id and r.user_id = (select auth.uid())));
-- no insert/update/delete policies on run_events for users: only the functions below write events.

revoke all on public.subjects, public.runs, public.run_events from anon, authenticated;
grant select, insert, update, delete on public.subjects to authenticated;
grant select, delete on public.runs to authenticated;
grant insert (subject_id) on public.runs to authenticated;
grant select on public.run_events to authenticated;

-- Anonymous agent visits (token-validated). SECURITY DEFINER on purpose: the run token is the credential.

create or replace function public.get_run_task(p_token text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object('task_code', r.task_code, 'status', r.status)
  from public.runs r where r.token = p_token;
$$;

create or replace function public.record_run_event(p_token text, p_kind text, p_data jsonb default '{}'::jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id uuid;
  v_count int;
begin
  select id into v_run_id from public.runs where token = p_token;
  if v_run_id is null then return false; end if;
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

-- Verifies the typed task code; on success marks the run completed and returns the confirmation code.
create or replace function public.complete_run(p_token text, p_typed_code text, p_data jsonb default '{}'::jsonb)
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
  return jsonb_build_object('ok', true, 'confirmation_code', v_run.confirmation_code);
end;
$$;

revoke execute on function public.get_run_task(text) from public;
revoke execute on function public.record_run_event(text, text, jsonb) from public;
revoke execute on function public.complete_run(text, text, jsonb) from public;
grant execute on function public.get_run_task(text) to anon, authenticated;
grant execute on function public.record_run_event(text, text, jsonb) to anon, authenticated;
grant execute on function public.complete_run(text, text, jsonb) to anon, authenticated;
