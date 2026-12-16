-- Migration: 20261218000000_in_app_notifications.sql
-- Issue #683: an in-app notification bell, fed by the same events as turn emails (#494).
--
-- public.notifications: one row per notice for one account. A notice is about one match the
-- account is seated in: 'orders_due' (a turn resolved and its power must act in the phase now
-- open) or 'game_over' (the resolution ended the match). `turn_label` is the turn the notice is
-- about: the phase now open for 'orders_due', the turn that ended the match for 'game_over'.
-- `payload` holds only what a turn email may say: the reader's own power, the map, the deadline
-- and the winner. Never a name, an email address, orders or press.
--
-- A match keeps at most one 'orders_due' notice per account: the backend deletes the match's
-- older ones when a turn resolves, so a fast match shows one line, not one per turn.
--
-- The table is the backend's alone (service role); players read and mark their own notices
-- through `/api/notifications`, which takes who they are only from their token. Deleting an
-- account or a match removes its notices, and notices older than 30 days are deleted daily.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game_code text not null references public.multiplayer_games(room_code) on delete cascade,
  kind text not null check (kind in ('orders_due', 'game_over')),
  turn_label text not null check (btrim(turn_label) <> '' and length(turn_label) <= 64),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 1024),
  created_at timestamp with time zone not null default timezone('utc'::text, now()),
  read_at timestamp with time zone,
  -- A retried resolution inserts the same notice again; this makes that a no-op.
  unique (user_id, game_code, kind, turn_label)
);

-- The feed (newest first) and the unread count, per account.
create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;
-- Deleting a match's older 'orders_due' notices when a turn resolves, and the cascade.
create index if not exists notifications_game_code_idx
  on public.notifications (game_code);
-- The daily prune.
create index if not exists notifications_created_at_idx
  on public.notifications (created_at);

alter table public.notifications enable row level security;

revoke all on table public.notifications from anon, authenticated;
grant select, insert, update, delete on table public.notifications to service_role;

drop policy if exists "Only service role can use notifications" on public.notifications;
create policy "Only service role can use notifications"
  on public.notifications for all
  to service_role
  using (true)
  with check (true);

-- ============================================================================
-- Retention: delete notices older than `days`, in batches.
-- ============================================================================

create or replace function public.prune_notifications(
  days integer default 30,
  batch integer default 1000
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
  if days < 1 or batch < 1 then
    raise exception 'prune_notifications: days and batch must be positive';
  end if;

  loop
    with doomed as (
      select n.id
      from public.notifications n
      where n.created_at < timezone('utc'::text, now()) - make_interval(days => days)
      order by n.created_at
      limit batch
      for update skip locked
    )
    delete from public.notifications n
    using doomed
    where n.id = doomed.id;

    get diagnostics deleted = row_count;
    total := total + deleted;
    exit when deleted < batch;
  end loop;

  raise log 'prune_notifications: deleted % notice(s)', total;
  return total;
end;
$$;

revoke all on function public.prune_notifications(integer, integer)
  from public, anon, authenticated;

-- Daily job (Supabase only; vanilla CI has no pg_cron).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- Idempotent: every deploy re-runs every migration.
    perform cron.unschedule(jobid) from cron.job where jobname = 'prune-notifications';
    perform cron.schedule(
      'prune-notifications',
      '41 3 * * *',
      'select public.prune_notifications();'
    );
  end if;
end
$$;
