-- Allow nullable sender_power on press_messages for seatless system and host events
-- (e.g. unseated host admin actions, match start, game over, clock overrides).
-- Existing CHECK (sender_power ~ '^[A-Z][A-Z0-9_]{1,31}$') continues to enforce format
-- whenever sender_power is non-null. Idempotent on full replay.

alter table public.press_messages
  alter column sender_power drop not null;
