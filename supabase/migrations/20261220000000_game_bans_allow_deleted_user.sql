-- Migration: 20261220000000_game_bans_allow_deleted_user.sql
-- Issue #852: Allow `public.game_bans.user_id` to be set NULL when an account is deleted.
--
-- `game_bans.user_id` uses `on delete set null` (matching `game_participants`). For registered
-- users, `guest_id` is already NULL, so `game_bans_target_present` aborted `DELETE FROM auth.users`
-- with a check violation and caused `DELETE /api/account` to return HTTP 502.
-- `decode_game_bans` already maps `(user_id IS NULL AND guest_id IS NULL)` to `DELETED_ACCOUNT_ID`.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.game_bans
  drop constraint if exists game_bans_target_present;
