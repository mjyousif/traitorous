-- Migration: 20261214000000_turn_emails.sql
-- Issue #494: email the players of a long match when a turn resolves.
--
-- public.notification_settings: one row per account, made the first time the account is emailed
-- or opens its settings. No row reads as "emails on". `unsubscribe_token` is the only secret in an
-- email's one-click unsubscribe link, and it can do nothing but turn these emails off.
--
-- public.notification_log: one row per (match, resolved turn, account) that was emailed. The
-- backend inserts the rows before it sends and emails only the rows it inserted, so a retried
-- tick or a second server never sends the same turn twice (at most once, not at least once).
--
-- Email addresses are not stored here or anywhere else in public: the backend reads them from
-- Supabase Auth with the service role key when it sends.
--
-- Both tables are the backend's alone (service role); players reach their setting through
-- `GET/PUT /api/notifications/settings`. Deleting an account or a match removes its rows.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email_on_adjudication boolean not null default true,
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  updated_at timestamp with time zone not null default timezone('utc'::text, now())
);

create table if not exists public.notification_log (
  game_code text not null references public.multiplayer_games(room_code) on delete cascade,
  turn_label text not null check (btrim(turn_label) <> '' and length(turn_label) <= 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  sent_at timestamp with time zone not null default timezone('utc'::text, now()),
  primary key (game_code, turn_label, user_id)
);

create index if not exists notification_log_user_id_idx on public.notification_log (user_id);

alter table public.notification_settings enable row level security;
alter table public.notification_log enable row level security;

revoke all on table public.notification_settings from anon, authenticated;
revoke all on table public.notification_log from anon, authenticated;
grant select, insert, update, delete on table public.notification_settings to service_role;
grant select, insert, update, delete on table public.notification_log to service_role;

drop policy if exists "Only service role can use notification_settings" on public.notification_settings;
create policy "Only service role can use notification_settings"
  on public.notification_settings for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "Only service role can use notification_log" on public.notification_log;
create policy "Only service role can use notification_log"
  on public.notification_log for all
  to service_role
  using (true)
  with check (true);
