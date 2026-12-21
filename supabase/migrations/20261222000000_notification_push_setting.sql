-- Migration: 20261222000000_notification_push_setting.sql
-- Issues #830 / #831: add the per-account push switch beside email_on_adjudication.
--
-- Nothing reads push_on_adjudication yet; Web Push (#832) will turn it on when a player subscribes
-- a device. Default false keeps every existing account's behavior unchanged (email on, push off).
--
-- public.notification_log is intentionally left intact and readable for rollback safety; #831
-- stops writing new rows to it, and a later migration will drop it.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.notification_settings
  add column if not exists push_on_adjudication boolean not null default false;
