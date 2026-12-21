-- Migration: 20261215000000_lobby_hidden_flag.sql
-- Issue #786: Exclude completed games hidden by all participants from the shared lobby read.
--
-- `lobby_hidden` is true only when `status = 'completed'`, there is at least one active
-- participant (`left_at is null`), every active participant has `hidden_at` set, and any
-- host (`host_user_id` or `creator_guest_id`) is among those active participants.
-- Re-runnable: CI applies every migration in a single transaction and deploy re-applies them all.

alter table public.multiplayer_games
  add column if not exists lobby_hidden boolean not null default false;

update public.multiplayer_games g
set lobby_hidden = true
where g.lobby_hidden = false
  and g.status = 'completed'
  and exists (
    select 1
    from public.game_participants gp
    where gp.game_id = g.id
      and gp.left_at is null
  )
  and not exists (
    select 1
    from public.game_participants gp
    where gp.game_id = g.id
      and gp.left_at is null
      and gp.hidden_at is null
  )
  and (
    (g.host_user_id is null and g.creator_guest_id is null)
    or exists (
      select 1
      from public.game_participants gp
      where gp.game_id = g.id
        and gp.left_at is null
        and (
          (g.host_user_id is not null and gp.user_id = g.host_user_id)
          or (g.creator_guest_id is not null and gp.guest_id = g.creator_guest_id)
        )
    )
  );

create index if not exists idx_multiplayer_games_lobby_visible
  on public.multiplayer_games (last_moved_at desc nulls last, created_at desc)
  where lobby_hidden = false;
