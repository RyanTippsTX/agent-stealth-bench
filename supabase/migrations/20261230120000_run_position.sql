-- The matrix's row order, chosen by the user (drag to reorder) and kept per run, so every browser signed in
-- as the same user sees the same order. Lowest position at the top; a new or unarchived run takes the next
-- one, so it lands at the bottom.
-- Replaces pinning. pinned_at stays until the code that stopped using it is live; a later patch drops it.
-- Safe to run twice: only runs without a position are numbered.

alter table public.runs add column if not exists position integer;

-- Number each user's runs in the order the matrix showed them: pinned first (latest pin on top), then
-- oldest first. Runs that already have a position keep it; any without one go after them.
with ordered as (
  select id,
         coalesce(max(position) over (partition by user_id), 0)
           + row_number() over (
               partition by user_id
               order by (position is not null) desc, (pinned_at is null), pinned_at desc, created_at, id
             ) as n,
         position
    from public.runs
)
update public.runs r
   set position = o.n
  from ordered o
 where r.id = o.id and r.position is null;

create index if not exists runs_user_id_position_idx on public.runs(user_id, position);
