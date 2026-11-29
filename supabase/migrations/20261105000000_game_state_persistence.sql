-- Migration: 20261105000000_game_state_persistence.sql
-- Enables seamless game state persistence between Cloud Run containers and Supabase PostgreSQL.

-- 1. Legacy Phase-1 status constraint & auxiliary columns (skipped once Phase 2 columns are active).
do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'multiplayer_games'
      and column_name = 'game_type'
  ) then
    alter table public.multiplayer_games drop constraint if exists multiplayer_games_status_check;
    alter table public.multiplayer_games add constraint multiplayer_games_status_check
      check (status in ('waiting', 'active', 'completed', 'lobby', 'in_progress'));

    alter table public.multiplayer_games add column if not exists summary jsonb default '{}'::jsonb;
    alter table public.multiplayer_games add column if not exists history jsonb default '[]'::jsonb;
    alter table public.multiplayer_games add column if not exists is_sandbox boolean not null default false;
    alter table public.multiplayer_games add column if not exists is_private boolean not null default false;
  end if;
end
$$;

alter table public.multiplayer_games add column if not exists passcode text;

-- 3. Ensure indexing on room_code for fast O(1) game lookups
create index if not exists idx_multiplayer_games_room_code on public.multiplayer_games(room_code);

-- 4. Row-Level Security.
--    This step used to recreate "Backend and service role game management" (for all, using true),
--    which let the public anon key write every row. Every deploy re-runs all migrations, so it gave
--    anon full write between this file and the lock-down that follows. It now only drops that
--    policy. The service_role policies are in 20261106023059 and 20261106030000.
drop policy if exists "Backend and service role game management" on public.multiplayer_games;
