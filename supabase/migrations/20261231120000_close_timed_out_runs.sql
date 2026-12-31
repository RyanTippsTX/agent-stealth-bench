-- Patch for a database that already has the run-first schema: a started run that goes quiet for five
-- minutes is over, in the database and not only on the dashboard.
-- Matches supabase/migrations/20261215230000_run_first_schema.sql. Safe to run twice. Existing grants are kept.
--
-- Works with the app version before it and after it, so it can be applied at any point. Until it is
-- applied, a run that timed out still takes later visits, as before.

-- Whether a started run has gone quiet: five minutes without an event from its visitor. Such a run is
-- over. Nothing more is recorded for it and its task page is closed, so a later visit (its owner opening
-- the link to see what the agent was asked to do) cannot become the visit the run is assessed from. A run
-- nobody has visited yet never times out. The app shows a run in this state as "Not completed", by the
-- same five minutes (STALE_AFTER_MS in src/lib/run-progress.ts): keep the two in step.
create or replace function public.run_timed_out(p_run_id uuid, p_status text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_status = 'started'
     and coalesce((select max(e.created_at) from public.run_events e where e.run_id = p_run_id) < now() - interval '5 minutes', false);
$$;

revoke execute on function public.run_timed_out(uuid, text) from public, anon, authenticated;
grant execute on function public.run_timed_out(uuid, text) to agent_stealth_bench_backend;

-- Reports a timed-out run as 'timed_out', so its task page can say so.
create or replace function public.get_run_task(p_token text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object('task_code', r.task_code, 'status', case when public.run_timed_out(r.id, r.status) then 'timed_out' else r.status end)
  from public.runs r where r.token = p_token;
$$;

-- Records nothing for a run that has timed out.
create or replace function public.record_run_event(p_token text, p_kind text, p_data jsonb default '{}'::jsonb)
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

-- Refuses to finish a run that has timed out.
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
