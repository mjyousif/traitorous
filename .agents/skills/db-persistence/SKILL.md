---
name: db-persistence
description: Use when modifying Supabase persistence (backend/storage/supabase.py, backend/storage/phases.py, backend/storage/press.py), database migrations (supabase/migrations/), profile resolution, or lobby/game serialization in Traitorous. Enforces normalization, PII stripping, TTL caching, and migration safety.
---

# Traitorous Database & Persistence Guide

Use this alongside `supabase-postgres-best-practices` whenever changing DB payloads, migrations, or `backend/storage/*`.

## Normalization & No-PII-in-Blobs
- **Canonical user identity**: `public.profiles` (`id` UUID -> `display_name`) is the single source of truth for registered users.
- **Relational tables**:
  - `public.multiplayer_games`: top-level match metadata (`game_type`, `status`, `scenario_id`, `host_user_id`, `creator_guest_id`, `passcode`, `current_phase_index`, `deadline`, `last_moved_at`) + lean unwrapped live `game_state` JSONB + virtual computed functions `has_passcode(g)` and `board_preview(g)`.
  - `public.game_participants`: seat rows keyed by `id` with partial unique index `(game_id, power) WHERE left_at IS NULL` (soft-leave preserves former players with `left_at` and `left_phase_index`), synchronized atomically via `public.sync_game_participants`.
  - `public.game_phases`: append-only resolved phase rows keyed by `(game_id, phase_index)` (`0..N-1`), no 30-phase cap (`#342`).
  - `public.press_threads`, `public.press_thread_members`, `public.press_messages`: normalized press with composite `(thread_id, game_id)` FK.
- **Never denormalize or fall back to emails**: Do not store `created_by`, participant `email`, UUID participant `display_name`/`guest_display_name`, UUID `admin_log.actor`, or `@` tokens in any persisted column or JSONB (`game_state`, `game_phases.snapshot`, `game_participants.guest_display_name`). SQL `CHECK` constraints enforce this at the database layer.
- **Centralized read-time resolution**: Resolve display names from `PROFILE_NAMES[user_id]` via `backend/storage/profiles.py` (`resolve_display_name`, `resolve_participant_name`, `resolve_host_name`, `resolve_actor_name`, `ensure_profile_loaded`). Registered UUIDs missing from `PROFILE_NAMES` default strictly to `"Envoy"` (`resolve_host_name` falls back to `"Unknown host"` only when no `creator_id` exists).
- **Keep `created_by` decoupled**: Account profile updates (`PATCH /api/account/profile`) update `public.profiles`, `PROFILE_NAMES`, and participant `display_name` in memory, never `summary.created_by`.

## Read Efficiency & In-Memory Authority
- **Lobby TTL cache**: `sync_lobby_with_db` (`backend/api/games.py`) serves warm lobby reads from `GAME_SUMMARIES` in memory and refreshes from Supabase at most once every 20 s (`_LOBBY_TTL_SECONDS`), coalescing concurrent refreshes.
- **Paginated PostgREST reads**: Use `fetch_all_pages` (`backend/storage/supabase_http.py`) for unbounded list reads such as lobby summaries and press messages so PostgREST's 1,000-row cap never truncates data silently.
- **Private `map-assets` bucket**: `storage.buckets` keeps `map-assets` private (`public = false`, no public read policy); serve all art through authorized `GET /api/maps/{map_id}/art/{asset_path}`.
- **Delete & overwrite safety**: Guard concurrent saves and deletions with `DELETING_GAMES` (`supabase.py`) / `_DELETING_DEPTH` + `_SAVE_DONE_EVENTS` (`store.py`) so an in-flight upsert never resurrects a deleted game, and never overwrite loaded `GAMES`/`GAME_SUMMARIES` entries with stale read-through queries. Profile and search DB errors raise `SupabaseUnavailable` (`503`) rather than returning empty results or false `404`s.
- **On-demand profile TTL cache**: `ensure_profiles_loaded` batch-fetches missing or TTL-expired (300 s `PROFILE_TTL_SECONDS`) `public.profiles` names via `id=in.(...)` instead of reading the whole table.
- **Narrowed lobby projection**: `load_all_summaries_from_db()` selects `LOBBY_COLUMNS` (never `game_state`, `passcode`, or `board_preview`) with `lobby_hidden=eq.false` and embedded active `game_participants`. `GET /api/games/mine` hydrates `board_preview` on demand via `load_board_previews_from_db()`.
- **Lazy phase history**: `load_game_from_db()` returns `LoadedGame(..., history=None, phase_count=...)` without downloading `game_phases` or `press_messages`. Callers use `list_phase_entries` (index-only), `get_phase_snapshot` ($O(1)$), or `ensure_history_loaded`.
- **Memory wins**: Loaded `GAMES` / `GAME_SUMMARIES` entries are authoritative; never overwrite them with stale DB reads, and treat `SupabaseUnavailable` as a transient error rather than a deleted game.

## Migrations (`supabase/migrations/`)
- **Full-replay idempotency**: CI and production deploy re-run all `supabase/migrations/*.sql` files in `--single-transaction`. Every migration must be 100% idempotent and safe when re-run against populated data.
- **Timestamp prefix**: Name files `YYYYMMDDHHMMSS_<short_snake_case>.sql` (avoid duplicate timestamps).
- **Never edit an applied migration**: add a new timestamped file instead.
- **Fail loudly**: no `|| true` or swallowed errors in migrations, CI or deploys.
- **RLS stays closed on `multiplayer_games`**: the backend uses the service role, and browsers never read the table.
