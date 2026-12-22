-- Migration: 20261223000000_notification_timezone.sql
-- Add an optional IANA timezone per account on public.notification_settings so turn emails
-- (#494) can format deadlines in the reader's chosen timezone.
--
-- NULL means unset (emails fall back to UTC), preserving existing behavior for every account.
-- Kept private on public.notification_settings (service role only) and deleted with the account.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.notification_settings
  add column if not exists timezone text;

alter table public.notification_settings
  drop constraint if exists notification_settings_timezone_check;
alter table public.notification_settings
  add constraint notification_settings_timezone_check
  check (timezone is null or (btrim(timezone) <> '' and length(timezone) <= 64));
