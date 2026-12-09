-- Migration: 20261213000000_reap_stale_drafts.sql
-- Retention for unpromoted draft sandboxes (#437).
--   1. public.reap_stale_drafts(guest_days, user_days, batch): deletes game_type = 'DRAFT' rows not
--      saved for guest_days (a guest's draft) or user_days (a signed-in player's), in batches.
--      Phases and press cascade with the row. Saved sandboxes (SANDBOX), matches (PUBLIC, PRIVATE)
--      and the shared default board are never touched.
--   2. A partial index so the daily run reads only drafts.
--   3. On Supabase (guarded for vanilla postgres:15 CI), a daily pg_cron job at 03:17 UTC.
--
-- Safe against the running server: memory is authoritative for a loaded game, and every save
-- (persist_game) bumps updated_at, so a draft anyone has touched in the window is never reaped. A
-- draft deleted here is evicted by the next lobby sync only after a successful read, and never
-- while it has unsaved work (AGENTS.md section 4.3).

-- ============================================================================
-- 1. The reaper
-- ============================================================================

create or replace function public.reap_stale_drafts(
  guest_days integer default 30,
  user_days integer default 90,
  batch integer default 500
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  total integer := 0;
  deleted integer;
begin
  if guest_days < 1 or user_days < 1 or batch < 1 then
    raise exception 'reap_stale_drafts: guest_days, user_days and batch must be positive';
  end if;

  loop
    with doomed as (
      select g.id
      from public.multiplayer_games g
      where g.game_type = 'DRAFT'
        and g.room_code <> 'proto_1901'
        and g.updated_at < timezone('utc'::text, now()) - make_interval(
          days => case when g.creator_guest_id is not null then guest_days else user_days end
        )
      order by g.updated_at
      limit batch
      for update skip locked
    )
    delete from public.multiplayer_games g
    using doomed
    where g.id = doomed.id;

    get diagnostics deleted = row_count;
    total := total + deleted;
    exit when deleted < batch;
  end loop;

  raise log 'reap_stale_drafts: deleted % draft sandbox(es)', total;
  return total;
end;
$$;

revoke all on function public.reap_stale_drafts(integer, integer, integer)
  from public, anon, authenticated;

-- ============================================================================
-- 2. Index
-- ============================================================================

create index if not exists idx_multiplayer_games_draft_updated_at
  on public.multiplayer_games (updated_at)
  where game_type = 'DRAFT';

-- ============================================================================
-- 3. Daily job (Supabase only; vanilla CI has no pg_cron)
-- ============================================================================

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- Idempotent: every deploy re-runs every migration.
    perform cron.unschedule(jobid) from cron.job where jobname = 'reap-stale-drafts';
    perform cron.schedule(
      'reap-stale-drafts',
      '17 3 * * *',
      'select public.reap_stale_drafts();'
    );
  end if;
end
$$;
