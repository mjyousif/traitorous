-- Migration: 20261219000000_drop_legacy_display_prefs.sql
-- Issue #726: drop the legacy display_prefs copy from auth.users.raw_user_meta_data
-- after the one-week carry-over window following #725.
--
-- Re-runnable: the WHERE clause only touches rows that still have the key.

update auth.users
set raw_user_meta_data = raw_user_meta_data - 'display_prefs'
where raw_user_meta_data ? 'display_prefs';
