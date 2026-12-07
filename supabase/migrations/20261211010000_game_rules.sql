-- Migration: 20261211010000_game_rules.sql
-- Issue #292: the new game page.
--
-- The host picks a match's rules (press, and later options such as countries in play or the
-- clock pace) when creating it, and nothing changes them afterwards. They live in
-- `game_state.rules`; `multiplayer_games.rules` holds a copy so the lobby can show a match's
-- options without loading its whole state.
--
-- Every option's default is how games played before it existed, so `{}` is a classic game and a
-- row saved before this column existed reads as one. A new option needs no migration.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.multiplayer_games
  add column if not exists rules jsonb not null default '{}'::jsonb;

alter table public.multiplayer_games
  drop constraint if exists multiplayer_games_rules_check,
  add constraint multiplayer_games_rules_check
    check (jsonb_typeof(rules) = 'object');
