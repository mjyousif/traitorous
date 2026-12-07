-- Migration: 20261129000000_drop_legacy_multiplayer_games_columns.sql
-- Issue #439 (Phase 2 of #222 & #342): Contract migration after Phase 1 soak.
--   1. Unwrap any remaining legacy packed game_state wrapper ('state' / 'summary' / 'history' / 'passcode').
--   2. Narrow public.multiplayer_games.status CHECK constraint to ('waiting', 'active', 'completed').
--   3. Simplify public.board_preview(g) to read unwrapped g.game_state directly.
--   4. Drop deprecated columns summary, history, press, is_sandbox, is_private from multiplayer_games.

-- 1. Unwrap any older packed game_state rows before simplifying board_preview(g).
update public.multiplayer_games
set game_state = game_state -> 'state'
where game_state ? 'state'
  and jsonb_typeof(game_state -> 'state') = 'object';

update public.multiplayer_games
set game_state = game_state - 'summary' - 'history' - 'passcode' - 'state'
where game_state ?| array['summary', 'history', 'passcode', 'state'];

-- 2. Ensure all status values are canonical and tighten the status CHECK constraint.
update public.multiplayer_games
set status = case status
  when 'lobby' then 'waiting'
  when 'in_progress' then 'active'
  else status
end
where status in ('lobby', 'in_progress');

alter table public.multiplayer_games
  drop constraint if exists multiplayer_games_status_check;

-- `pregame` (the waiting room, 20261212000000_waiting_room.sql) is listed here too: deploy re-applies
-- every migration, and a narrower check would fail on a game waiting for its host's Start.
alter table public.multiplayer_games
  add constraint multiplayer_games_status_check
    check (status in ('pregame', 'waiting', 'active', 'completed'));

-- 3. Simplify public.board_preview(g) to read unwrapped game_state directly.
create or replace function public.board_preview(g public.multiplayer_games)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select case
    when (g.game_state -> 'ownership') is null
      and (g.game_state -> 'units') is null
    then null
    else jsonb_build_object(
      'ownership', coalesce(g.game_state -> 'ownership', '{}'::jsonb),
      'units', coalesce(g.game_state -> 'units', '[]'::jsonb)
    )
  end;
$$;

revoke all on function public.board_preview(public.multiplayer_games) from public, anon, authenticated;
grant execute on function public.board_preview(public.multiplayer_games) to service_role;

-- 4. Drop deprecated Phase 1 columns from public.multiplayer_games.
alter table public.multiplayer_games
  drop column if exists summary,
  drop column if exists history,
  drop column if exists press,
  drop column if exists is_sandbox,
  drop column if exists is_private;

notify pgrst, 'reload schema';
