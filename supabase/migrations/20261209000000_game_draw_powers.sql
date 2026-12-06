-- Migration: 20261209000000_game_draw_powers.sql
-- Issue #526: a game can end in a draw.
--
-- Powers that together hold more than half of the supply centres may agree to share a draw.
-- `multiplayer_games.draw_powers` names them once it is agreed (empty otherwise), next to
-- `winner`, which stays null for a draw. The lobby and profiles read it from the row, so a
-- finished game shows as a draw without loading its whole state. The game's stats record
-- already stores `outcome = 'draw'`.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.multiplayer_games
  add column if not exists draw_powers text[] not null default '{}';

alter table public.multiplayer_games
  drop constraint if exists multiplayer_games_draw_powers_check,
  add constraint multiplayer_games_draw_powers_check
    check (
      cardinality(draw_powers) = 0
      or (winner is null and cardinality(draw_powers) between 2 and 64)
    );
