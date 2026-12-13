-- Migration: 20261217000000_game_bans.sql
-- Issue #796: Unified per-game ban records (`public.game_bans`) shared by surrender and host bans.
--
-- Replaces `multiplayer_games.lobby_removals` and unifies surrender bans with host bans into one
-- record per `(game_id, user_id)` / `(game_id, guest_id)`.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

create table if not exists public.game_bans (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.multiplayer_games(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  guest_id text,
  guest_display_name text,
  reason text not null default 'host_ban' check (reason in ('surrender', 'host_ban')),
  banned_by uuid references auth.users(id) on delete set null,
  banned_by_guest_id text,
  banned_at timestamp with time zone not null default timezone('utc'::text, now()),
  lifted_by uuid references auth.users(id) on delete set null,
  lifted_by_guest_id text,
  lifted_at timestamp with time zone,
  constraint game_bans_target_present check (user_id is not null or guest_id is not null),
  constraint game_bans_no_email_guest_id check (guest_id is null or guest_id not like '%@%'),
  constraint game_bans_no_email_guest_name check (guest_display_name is null or guest_display_name not like '%@%'),
  constraint game_bans_no_email_banned_by_guest check (banned_by_guest_id is null or banned_by_guest_id not like '%@%'),
  constraint game_bans_no_email_lifted_by_guest check (lifted_by_guest_id is null or lifted_by_guest_id not like '%@%')
);

create unique index if not exists idx_game_bans_game_user
  on public.game_bans (game_id, user_id)
  where user_id is not null;

create unique index if not exists idx_game_bans_game_guest
  on public.game_bans (game_id, guest_id)
  where guest_id is not null;

create index if not exists idx_game_bans_active
  on public.game_bans (game_id)
  where lifted_at is null;

create index if not exists idx_game_bans_user_id
  on public.game_bans (user_id);

create index if not exists idx_game_bans_banned_by
  on public.game_bans (banned_by);

create index if not exists idx_game_bans_lifted_by
  on public.game_bans (lifted_by);

alter table public.game_bans enable row level security;
revoke all on table public.game_bans from public, anon, authenticated;
grant all on table public.game_bans to service_role;

-- Backfill surrendered registered users into `public.game_bans`.
insert into public.game_bans (
  game_id,
  user_id,
  reason,
  banned_by,
  banned_at,
  lifted_at
)
select distinct on (gp.game_id, gp.user_id)
  gp.game_id,
  gp.user_id,
  'surrender',
  gp.user_id,
  coalesce(gp.surrendered_at, gp.left_at, timezone('utc'::text, now())),
  gp.ban_lifted_at
from public.game_participants gp
where gp.surrendered = true
  and gp.user_id is not null
order by gp.game_id, gp.user_id, gp.surrendered_at desc nulls last, gp.joined_at desc
on conflict (game_id, user_id) where user_id is not null do nothing;

-- Backfill surrendered guest seats into `public.game_bans`.
insert into public.game_bans (
  game_id,
  guest_id,
  guest_display_name,
  reason,
  banned_by_guest_id,
  banned_at,
  lifted_at
)
select distinct on (gp.game_id, gp.guest_id)
  gp.game_id,
  gp.guest_id,
  gp.guest_display_name,
  'surrender',
  gp.guest_id,
  coalesce(gp.surrendered_at, gp.left_at, timezone('utc'::text, now())),
  gp.ban_lifted_at
from public.game_participants gp
where gp.surrendered = true
  and gp.user_id is null
  and gp.guest_id is not null
order by gp.game_id, gp.guest_id, gp.surrendered_at desc nulls last, gp.joined_at desc
on conflict (game_id, guest_id) where guest_id is not null do nothing;

create or replace function public.sync_game_bans(
  p_game_id uuid,
  p_bans jsonb
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_now timestamp with time zone := timezone('utc'::text, now());
begin
  -- Upsert registered-user bans.
  insert into public.game_bans (
    game_id,
    user_id,
    reason,
    banned_by,
    banned_by_guest_id,
    banned_at,
    lifted_by,
    lifted_by_guest_id,
    lifted_at
  )
  select
    p_game_id,
    d.user_id,
    coalesce(nullif(d.reason, ''), 'host_ban'),
    d.banned_by,
    d.banned_by_guest_id,
    coalesce(d.banned_at, v_now),
    d.lifted_by,
    d.lifted_by_guest_id,
    d.lifted_at
  from jsonb_to_recordset(coalesce(p_bans, '[]'::jsonb)) as d(
    user_id uuid,
    guest_id text,
    guest_display_name text,
    reason text,
    banned_by uuid,
    banned_by_guest_id text,
    banned_at timestamp with time zone,
    lifted_by uuid,
    lifted_by_guest_id text,
    lifted_at timestamp with time zone
  )
  where d.user_id is not null
  on conflict (game_id, user_id) where user_id is not null
  do update set
    reason = excluded.reason,
    banned_by = excluded.banned_by,
    banned_by_guest_id = excluded.banned_by_guest_id,
    banned_at = excluded.banned_at,
    lifted_by = excluded.lifted_by,
    lifted_by_guest_id = excluded.lifted_by_guest_id,
    lifted_at = excluded.lifted_at;

  -- Upsert guest bans.
  insert into public.game_bans (
    game_id,
    guest_id,
    guest_display_name,
    reason,
    banned_by,
    banned_by_guest_id,
    banned_at,
    lifted_by,
    lifted_by_guest_id,
    lifted_at
  )
  select
    p_game_id,
    d.guest_id,
    d.guest_display_name,
    coalesce(nullif(d.reason, ''), 'host_ban'),
    d.banned_by,
    d.banned_by_guest_id,
    coalesce(d.banned_at, v_now),
    d.lifted_by,
    d.lifted_by_guest_id,
    d.lifted_at
  from jsonb_to_recordset(coalesce(p_bans, '[]'::jsonb)) as d(
    user_id uuid,
    guest_id text,
    guest_display_name text,
    reason text,
    banned_by uuid,
    banned_by_guest_id text,
    banned_at timestamp with time zone,
    lifted_by uuid,
    lifted_by_guest_id text,
    lifted_at timestamp with time zone
  )
  where d.user_id is null
    and d.guest_id is not null
  on conflict (game_id, guest_id) where guest_id is not null
  do update set
    guest_display_name = coalesce(excluded.guest_display_name, public.game_bans.guest_display_name),
    reason = excluded.reason,
    banned_by = excluded.banned_by,
    banned_by_guest_id = excluded.banned_by_guest_id,
    banned_at = excluded.banned_at,
    lifted_by = excluded.lifted_by,
    lifted_by_guest_id = excluded.lifted_by_guest_id,
    lifted_at = excluded.lifted_at;
end;
$$;

revoke all on function public.sync_game_bans(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.sync_game_bans(uuid, jsonb) to service_role;
