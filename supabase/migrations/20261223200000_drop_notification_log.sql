-- Migration: 20261223200000_drop_notification_log.sql
-- Issue #928: drop the sent-email ledger from 20261214000000_turn_emails.sql.
--
-- Nothing has read or written it since #831: public.notifications is the single record that stops
-- a turn being emailed twice. Its indexes, policy and grants go with it.
--
-- Re-runnable: each deploy replays every migration, so 20261214000000 makes the table again, empty,
-- and this file drops it again in the same transaction.

drop table if exists public.notification_log;
