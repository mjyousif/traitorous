-- Migration: 20261215010000_summary_required_powers.sql
-- Issue #782: store which powers must act in the current phase so the lobby does not show
-- "Your move" when a player has nothing to order (equilibrium Winter, empty Retreats).
--
-- Nullable `text[]` distinguishes legacy rows saved before this column existed (which fall back
-- to seated, unsurrendered participants on read) from an explicitly saved empty `{}` array.
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.multiplayer_games
  add column if not exists required_powers text[];

notify pgrst, 'reload schema';
