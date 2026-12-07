-- Migration: 20261212000000_waiting_room.sql
-- Issue #292: the waiting room.
--
-- A new match starts in `pregame` status: players claim seats, but nobody opens the board until
-- the host presses Start, which moves it to `active`. (Not the legacy `lobby`, which
-- 20261125000000 and 20261129000000 rewrite to `waiting` every time deploy re-applies them.)
--
-- `lobby_removals` counts how often the host has removed each player (by user id) from the
-- waiting room: a player removed twice cannot rejoin until the game starts. It is read only by
-- the backend (service role), never sent to a client, and emptied at Start.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.multiplayer_games
  drop constraint if exists multiplayer_games_status_check,
  add constraint multiplayer_games_status_check
    check (status in ('pregame', 'waiting', 'active', 'completed'));

alter table public.multiplayer_games
  add column if not exists lobby_removals jsonb not null default '{}'::jsonb;

alter table public.multiplayer_games
  drop constraint if exists multiplayer_games_lobby_removals_check,
  add constraint multiplayer_games_lobby_removals_check
    check (jsonb_typeof(lobby_removals) = 'object');
