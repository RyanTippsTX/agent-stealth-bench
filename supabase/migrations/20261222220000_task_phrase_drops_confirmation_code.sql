-- Patch for a database that already has the run-first schema: the task is now a phrase the app makes,
-- and the visitor reports nothing back, so the confirmation code goes.
-- Matches supabase/migrations/20261215230000_run_first_schema.sql. Safe to run twice. Existing grants are kept.
--
-- Apply it after the app version that stopped using these is live. The version before it reads
-- confirmation_code and relies on the task_code default, so it cannot create runs on this schema.

alter table public.runs drop column if exists confirmation_code;
alter table public.runs alter column task_code drop default;

-- No longer makes an exception for the owner's report, which nothing writes any more.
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

-- Answers only whether the phrase matched.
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
