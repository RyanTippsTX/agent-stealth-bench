create table public.ip_reputation_cache (
  ip text primary key check (char_length(ip) between 1 and 64),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ip_reputation_cache_updated_at_idx on public.ip_reputation_cache(updated_at);

alter table public.ip_reputation_cache enable row level security;
revoke all on public.ip_reputation_cache from anon, authenticated;

create or replace function public.get_ip_reputation_cache(p_ip text)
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

create or replace function public.upsert_ip_reputation_cache(p_ip text, p_payload jsonb)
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

revoke execute on function public.get_ip_reputation_cache(text) from public;
revoke execute on function public.upsert_ip_reputation_cache(text, jsonb) from public;
grant execute on function public.get_ip_reputation_cache(text) to anon, authenticated;
grant execute on function public.upsert_ip_reputation_cache(text, jsonb) to anon, authenticated;
