-- Migration: 20261129000001_offline_deadline_tick.sql
-- Offline turn deadline adjudication (#433):
--   1. Add public.multiplayer_games.next_timer_at (populated for active PUBLIC/PRIVATE games in
--      either 'running' or 'voting' timer stage) and backfill existing rows idempotently.
--   2. Index active overdue timers via a partial btree index (idx_multiplayer_games_active_timer).
--   3. On Supabase (guarded for vanilla postgres:15 CI), enable pg_cron + pg_net, define
--      private.dispatch_overdue_deadlines(), and schedule 1-minute DB-gated HTTP ticks plus
--      weekly cron.job_run_details pruning.

-- ============================================================================
-- 1. Promote next_timer_at + Partial Index on public.multiplayer_games
-- ============================================================================

alter table public.multiplayer_games
  add column if not exists next_timer_at timestamp with time zone;

with timer_src as (
  select
    g.id,
    case
      when g.game_state ? 'state' and jsonb_typeof(g.game_state -> 'state') = 'object'
      then g.game_state -> 'state'
      else g.game_state
    end as st_obj,
    g.deadline as col_deadline
  from public.multiplayer_games g
  where g.status = 'active'
    and g.game_type in ('PUBLIC', 'PRIVATE')
    and g.next_timer_at is null
)
update public.multiplayer_games g
set next_timer_at = coalesce(
  case
    when (ts.st_obj -> 'timer' ->> 'stage') in ('running', 'voting')
      and coalesce(ts.st_obj -> 'timer' ->> 'deadline', '') ~ '^[0-9]+(\.[0-9]+)?$'
    then to_timestamp((ts.st_obj -> 'timer' ->> 'deadline')::double precision)
    else null
  end,
  ts.col_deadline
)
from timer_src ts
where g.id = ts.id
  and (
    (
      (ts.st_obj -> 'timer' ->> 'stage') in ('running', 'voting')
      and coalesce(ts.st_obj -> 'timer' ->> 'deadline', '') ~ '^[0-9]+(\.[0-9]+)?$'
    )
    or ts.col_deadline is not null
  );

create index if not exists idx_multiplayer_games_active_timer
  on public.multiplayer_games (next_timer_at)
  where status = 'active'
    and game_type in ('PUBLIC', 'PRIVATE')
    and next_timer_at is not null;

-- ============================================================================
-- 2. Supabase pg_cron + pg_net + Vault Dispatcher (Guarded for Vanilla CI)
-- ============================================================================

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_extension where extname = 'supabase_vault')
  then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute 'create extension if not exists pg_net';

    execute 'create schema if not exists private';
    execute 'revoke all on schema private from public, anon, authenticated';

    execute $fn$
      create or replace function private.dispatch_overdue_deadlines()
      returns void
      language plpgsql
      security invoker
      set search_path = ''
      as $body$
      declare
        v_url text;
        v_secret text;
      begin
        if not exists (
          select 1
          from public.multiplayer_games
          where status = 'active'
            and game_type in ('PUBLIC', 'PRIVATE')
            and next_timer_at is not null
            and next_timer_at <= now()
        ) then
          return;
        end if;

        select decrypted_secret
        into v_url
        from vault.decrypted_secrets
        where name = 'tick_endpoint_url'
        limit 1;

        select decrypted_secret
        into v_secret
        from vault.decrypted_secrets
        where name = 'internal_tick_secret'
        limit 1;

        if coalesce(btrim(v_url), '') = '' or coalesce(btrim(v_secret), '') = '' then
          return;
        end if;

        perform net.http_post(
          url := btrim(v_url),
          body := '{}'::jsonb,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || btrim(v_secret)
          ),
          timeout_milliseconds := 30000
        );
      end;
      $body$;
    $fn$;

    execute 'revoke all on function private.dispatch_overdue_deadlines() from public, anon, authenticated';

    execute $cron$
      select cron.schedule(
        'tick-overdue-deadlines',
        '* * * * *',
        'select private.dispatch_overdue_deadlines();'
      )
    $cron$;

    execute $prune$
      select cron.schedule(
        'prune-cron-job-run-details',
        '0 3 * * 0',
        'delete from cron.job_run_details where end_time < now() - interval ''7 days'';'
      )
    $prune$;
  end if;
end
$$;
