-- Migration: 20261202000000_search_trgm_and_profile_indexes.sql
-- Issue #495 (Search + Profiles):
--   1. Enable pg_trgm for fast partial/fuzzy matching on game names and profile display names.
--   2. Add GIN trigram indexes on public.multiplayer_games(name) and public.profiles(display_name)
--      resolving the schema where pg_trgm's operator class lives (works on both hosted Supabase
--      `extensions` schema and vanilla postgres:15 `public` schema).
--   3. Add case-insensitive exact-lookup index on public.profiles(lower(display_name)) and
--      composite user/game index on public.game_participants(user_id, game_id).

create extension if not exists pg_trgm;

do $$
declare
  v_trgm_schema text;
begin
  select n.nspname
  into v_trgm_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';

  if v_trgm_schema is null then
    raise exception 'pg_trgm extension must be installed before creating trigram indexes';
  end if;

  execute format(
    'create index if not exists idx_multiplayer_games_name_trgm on public.multiplayer_games using gin (name %I.gin_trgm_ops)',
    v_trgm_schema
  );

  execute format(
    'create index if not exists idx_profiles_display_name_trgm on public.profiles using gin (display_name %I.gin_trgm_ops)',
    v_trgm_schema
  );
end
$$;

create index if not exists idx_profiles_display_name_lower
  on public.profiles (lower(display_name));

create index if not exists idx_game_participants_user_game
  on public.game_participants (user_id, game_id)
  where user_id is not null;
