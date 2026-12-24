# Database Setup & Row-Level Security

This document describes how **Traitorous** stores data in Supabase PostgreSQL, how the normalized tables relate to each other, and how Row-Level Security (RLS) protects secret simultaneous orders.

For how the React frontend and FastAPI backend interact with these tables at runtime, see [Service Interactions](service-interactions.md).

## Contents

- [1. Database Schema & Entity Relationships](#1-database-schema--entity-relationships)
- [2. Row-Level Security (RLS) & Trust Boundaries](#2-row-level-security-rls--trust-boundaries)

---

## 1. Database Schema & Entity Relationships

Supabase provides both **Authentication** (`auth.users`) and **PostgreSQL** (`public.*`). Traitorous normalizes the relational spine (matches, seats with soft-leave history, per-phase history snapshots, and press threads/messages) while keeping the live simultaneous turn state as a single atomic `game_state` JSONB column on `public.multiplayer_games` and variable press metadata (`orders`, per-reader `numbers`) in `press_messages.meta`.

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : "on_auth_user_created trigger"
    AUTH_USERS ||--o{ MULTIPLAYER_GAMES : "hosts (host_user_id)"
    AUTH_USERS ||--o{ GAME_PARTICIPANTS : "joins (user_id, nullable)"
    AUTH_USERS ||--o{ MAP_PACKS : "authors (author_id, nullable)"
    MULTIPLAYER_GAMES ||--o{ GAME_PARTICIPANTS : "seats (game_id)"
    MULTIPLAYER_GAMES ||--o{ GAME_PHASES : "resolved phases (game_id)"
    MULTIPLAYER_GAMES ||--o{ PRESS_THREADS : "threads (game_id)"
    MULTIPLAYER_GAMES ||--o{ PRESS_MESSAGES : "messages (game_id)"
    MULTIPLAYER_GAMES ||--o{ PRESS_READ_CURSORS : "read cursors (game_id)"
    PRESS_THREADS ||--o{ PRESS_THREAD_MEMBERS : "members (thread_id)"
    PRESS_THREADS ||--o{ PRESS_MESSAGES : "contains (thread_id, game_id)"
    MULTIPLAYER_GAMES |o--o| GAME_RESULTS : "stats record (game_id, SET NULL on delete)"
    GAME_RESULTS ||--|{ GAME_POWER_RESULTS : "one row per power (result_id)"
    AUTH_USERS ||--o| NOTIFICATION_SETTINGS : "email preference (user_id)"
    AUTH_USERS ||--o{ NOTIFICATION_LOG : "emails sent (user_id)"
    MULTIPLAYER_GAMES ||--o{ NOTIFICATION_LOG : "per turn (game_code = room_code)"
    AUTH_USERS ||--o{ NOTIFICATIONS : "in-app notices (user_id)"
    MULTIPLAYER_GAMES ||--o{ NOTIFICATIONS : "about a match (game_code = room_code)"
    MULTIPLAYER_GAMES ||--o{ GAME_BANS : "bans (game_id)"

    AUTH_USERS {
        uuid id PK
        text email
        jsonb raw_user_meta_data
    }

    PROFILES {
        uuid id PK
        text display_name
        text avatar_url
        timestamptz created_at
        timestamptz updated_at
    }

    MAP_PACKS {
        text id PK "regex ^[a-z0-9_-]{1,64}$"
        int4 schema_version
        text version
        text name
        uuid author_id FK "nullable, references auth.users(id)"
        bool is_public
        jsonb view_box
        int4 victory_centers
        text start_season "Spring | Fall"
        int4 start_year
        int4 power_count
        int4 sc_count
        jsonb art_manifest
        bool has_openings
        jsonb skins
        text default_skin
        jsonb nodes
        jsonb geometry
        jsonb style
        jsonb openings
        timestamptz created_at
        timestamptz updated_at
    }

    MULTIPLAYER_GAMES {
        uuid id PK
        text room_code UK "App game_id (e.g. mp_..., solo_...)"
        text name
        text game_type "PUBLIC | PRIVATE | SANDBOX | DRAFT"
        text status "pregame, waiting, active, completed"
        text scenario_id
        text map_id "default 'europe_1901', regex ^[a-z0-9_-]{1,64}$"
        text winner
        text_array draw_powers "default '{}'"
        uuid host_user_id FK "references auth.users"
        text creator_guest_id "non-UUID guest creator when host_user_id is null"
        text phase
        text season
        int2 year
        text passcode "nullable"
        int4 current_phase_index
        int8 state_revision
        timestamptz deadline
        timestamptz next_timer_at "nullable; drives offline tick-deadlines"
        timestamptz created_at
        timestamptz completed_at
        timestamptz last_moved_at
        timestamptz updated_at
        jsonb game_state "Lean live GameState only"
        jsonb rules "GameRules, default {}"
        bool lobby_hidden "default false; excluded from shared lobby read"
        text_array required_powers "nullable; powers that must act this phase"
    }

    GAME_PARTICIPANTS {
        uuid id PK
        uuid game_id FK "references multiplayer_games(id)"
        text power
        uuid user_id FK "nullable, references auth.users(id)"
        text guest_id "non-UUID guest id when user_id is null"
        text guest_display_name "non-UUID guest display label"
        timestamptz joined_at
        timestamptz left_at "NULL = active seat; non-NULL = former player"
        int4 joined_phase_index
        int4 left_phase_index
        bool surrendered
        timestamptz surrendered_at
        timestamptz ban_lifted_at "host lifted surrender ban, allowing rejoin"
        timestamptz game_over_seen_at
        timestamptz hidden_at "player left a finished game: off their My games, seat kept"
        bool is_finalized
    }

    GAME_PHASES {
        uuid game_id PK, FK "references multiplayer_games(id)"
        int4 phase_index PK
        int2 year
        text season
        text phase
        int8 state_revision
        timestamptz resolved_at
        jsonb snapshot "Lean per-phase snapshot (no turn_history/admin_log)"
    }

    PRESS_THREADS {
        uuid id PK
        uuid game_id FK "references multiplayer_games(id)"
        text thread_key "UK(game_id, thread_key)"
        text thread_type "public | direct | group"
        timestamptz created_at
    }

    PRESS_THREAD_MEMBERS {
        uuid thread_id PK, FK "references press_threads(id)"
        text power PK
        timestamptz joined_at
    }

    PRESS_MESSAGES {
        uuid id PK
        uuid game_id FK
        uuid thread_id FK "FK(thread_id, game_id) -> press_threads(id, game_id)"
        int4 seq "UK(game_id, seq)"
        text sender_power
        bool is_anonymous
        int2 year
        text season
        text phase
        text body
        timestamptz sent_at
        jsonb meta "orders, numbers, public_number"
    }

    PRESS_READ_CURSORS {
        uuid game_id PK, FK "references multiplayer_games(id)"
        text power PK
        text channel_key PK "public, backchannel, or POWER+POWER..."
        int4 last_read_seq "monotonic high-water mark (>= 0)"
        timestamptz updated_at
    }

    NOTIFICATION_SETTINGS {
        uuid user_id PK, FK "references auth.users(id), CASCADE"
        bool email_on_adjudication "default true"
        uuid unsubscribe_token UK
        timestamptz updated_at
    }

    NOTIFICATION_LOG {
        text game_code PK, FK "references multiplayer_games(room_code), CASCADE"
        text turn_label PK
        uuid user_id PK, FK "references auth.users(id), CASCADE"
        timestamptz sent_at "one email per turn per account"
    }

    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK "references auth.users(id), CASCADE"
        text game_code FK "references multiplayer_games(room_code), CASCADE"
        text kind "orders_due | game_over"
        text turn_label "UK(user_id, game_code, kind, turn_label)"
        jsonb payload "match name, own power, deadline, winner (max 1 KB, no PII)"
        timestamptz created_at "pruned after 30 days"
        timestamptz read_at "NULL = unread"
    }

    GAME_BANS {
        uuid id PK
        uuid game_id FK "references multiplayer_games(id), CASCADE"
        uuid user_id FK "nullable, SET NULL"
        text guest_id "nullable non-UUID guest"
        text guest_display_name
        text reason "surrender | host_ban"
        uuid banned_by FK "nullable, SET NULL"
        text banned_by_guest_id
        timestamptz banned_at
        uuid lifted_by FK "nullable, SET NULL"
        text lifted_by_guest_id
        timestamptz lifted_at "NULL = ban in force"
    }

    GAME_RESULTS {
        int8 id PK "identity"
        uuid game_id UK, FK "nullable: SET NULL when the game is deleted"
        text room_code
        text map_id
        bool is_private
        text outcome "solo | draw"
        text winner
        int2 seat_count
        int4 phase_count
        int4 movement_turns
        int2 start_year
        int2 end_year
        text end_season
        timestamptz completed_at
        timestamptz recorded_at
        int4 record_version
        jsonb province_stats "province -> [bounces, captures, dislodgements]"
        jsonb ledger "anonymous War Ledger (no names, no press)"
    }

    GAME_POWER_RESULTS {
        int8 result_id PK, FK "references game_results(id), CASCADE"
        text power PK
        text outcome "solo | survived | eliminated | surrendered"
        bool seated
        int2 eliminated_year
        int2 final_scs
        int2 peak_scs
        int4 scs_captured_and_lost "scs_captured, scs_lost"
        int4 unit_and_order_counts "units_built, units_destroyed, enemies_dislodged, supports_given, supports_received, moves_succeeded, moves_bounced, orders_total, orders_explicit"
        text opening_orders "sorted Spring orders joined with ';'"
        text fall_orders
        jsonb move_counts "explicit moves, e.g. S|A PAR - BUR -> 3"
        jsonb support_to "power -> count"
        jsonb attacks_on "power -> count"
    }
```

### Key Schema Design Choices

- **UUID Foreign Keys & Soft-Leave Seat History**: All child tables reference `multiplayer_games.id` (`uuid`) with `ON DELETE CASCADE`. `public.game_participants` uses a surrogate `id` PK plus a partial unique index `idx_game_participants_active_seat` on `(game_id, power) WHERE left_at IS NULL` and `idx_game_participants_surrendered` on `(game_id, user_id) WHERE surrendered = true`, synchronized atomically via `public.sync_game_participants` (and legacy `sync_surrendered_participants`). Surrendering stamps `surrendered = true`, `surrendered_at`, `left_at`, and `left_phase_index` rather than keeping an active seat, freeing the seat for a replacement while preserving the surrender ban (until `ban_lifted_at` is stamped by the host) and stats history. Hiding a finished game (`POST /api/games/{id}/hide`) stamps `hidden_at` instead and keeps the seat active, so the game drops out of that player's "My games" but stays in their history and career stats.
- **Zero-Byte Virtual Computed Columns**: `public.has_passcode(g)` and `public.board_preview(g)` are `IMMUTABLE` SQL functions exposed as computed PostgREST columns (`?select=...,has_passcode,board_preview`) and restricted to `service_role`. Lobby refreshes never transfer plaintext passcodes, live orders, or redundant JSONB copies.
- **Per-Phase History (`public.game_phases`)**: Resolved phases (including `"Admin"` snapshots) are stored as append-only rows keyed by `(game_id, phase_index)` with no 30-phase cap. `snapshot` strips `unit_options`, `preview`, `issues`, `timer`, `finalized_powers`, `turn_history`, and `admin_log` to eliminate $O(N^2)$ cumulative log bloat.
- **Normalized Press (`press_threads`, `press_thread_members`, `press_messages`, `press_read_cursors`)**: Each message appends one row in $O(1)$ under a deterministic `(game_id, thread_key)` thread, with a composite FK `(thread_id, game_id) -> press_threads(id, game_id)` preventing cross-game thread links. `press_read_cursors` stores one monotonic per-seat, per-channel high-water mark `(game_id, power, channel_key) -> last_read_seq` enforced by the `enforce_press_read_cursor_monotonic` `BEFORE UPDATE` trigger so unread counts sync across devices without per-message read rows.
- **Authoritative Profiles & No-PII Constraints**: SQL `CHECK` constraints forbid `@` tokens in `creator_guest_id`, `guest_id`, and `guest_display_name`, and forbid storing `guest_display_name` on registered UUID seats. Registered display names live exclusively in `public.profiles` (`handle_new_user()` replaces invalid/email metadata with a generated name, enforced by `profiles_display_name_valid`). The partial unique index `idx_profiles_display_name_unique` (`20261223190000`) keeps names unique ignoring case and spacing; `handle_new_user()` falls back to `generate_display_name()` (`'Envoy 4821'`) when the name is missing or taken.
- **Optimistic Concurrency (`state_revision` & `board_revision`)**: `state_revision` increments on every authoritative state mutation; `board_revision` (inside `game_state`) increments on board/turn changes and is checked by `POST /api/admin/board-edit`.
- **Canonical Columns Only**: Deprecated Phase 1 columns (`summary`, `history`, `press`, `is_sandbox`, `is_private`) and legacy wrapped `game_state.state` envelopes were removed in the Phase 2 contract migration (`20261129000000`).
- **Search & Profile Indexes (`20261202000000`)**: `pg_trgm` powers GIN trigram indexes on `public.multiplayer_games(name)` (`idx_multiplayer_games_name_trgm`) and `public.profiles(display_name)` (`idx_profiles_display_name_trgm`), paired with `idx_profiles_display_name_lower` for case-insensitive profile lookups and `idx_game_participants_user_game` `(user_id, game_id) WHERE user_id IS NOT NULL` for fast shared/completed match discovery.
- **Finished-Game Stats Records (`20261206000000`)**: `public.game_results` holds one row per won multiplayer match and `public.game_power_results` one row per power (issue #492). Unlike every other child table, `game_results.game_id` is `ON DELETE SET NULL`: a deleted game's numbers stay in the statistics, anonymised, and its power rows hang off the surrogate `id` (`ON DELETE CASCADE`). Neither table holds a user id, email or display name; `game_results_ledger_anonymous_check` refuses a stored ledger that names a player. The `record_game_result(p_game_id, p_result, p_powers)` RPC (`service_role` only) locks the game row, deletes its record and inserts the new one in one transaction, so re-recording a game never counts it twice; un-winning a game is a plain `DELETE game_results?game_id=eq.<uuid>`. Indexed by `(map_id, completed_at desc)` for the global aggregates.
- **Global Statistics Sums (`20261208000000`)**: `global_game_stats(p_map_id text) returns jsonb` (`stable`, `security invoker`, `service_role` only) adds up every `game_results` row on one map, detached ones included, and returns raw grouped sums: totals (games, phases, movement turns, years, orders), per power (outcomes, centre sums, eliminated years, game years), per power and opening, per power and move key (`jsonb_each_text(move_counts)`), per province (`jsonb_each(province_stats)`), and support and attack pairs. Every grouped row carries its game count. Rates, top-N lists, the 3-game floor and the 300-game openings gate are applied in Python (`engine/global_stats.shape_global_stats`), which also builds the same sums from memory (`sum_records`) when persistence is off. Read by `GET /api/stats/global` ([Global Statistics](../features/game-stats.md)).
- **Game Rules (`20261211010000`)**: `public.multiplayer_games.rules` (`jsonb not null default '{}'`, `multiplayer_games_rules_check`: a JSON object) holds a copy of `GameState.rules`, the options the host picked on the new game page, so the lobby can show them without reading `game_state`. It is in `LOBBY_COLUMNS`. A row from before the column reads as `{}`, a classic game; a value that is not valid `GameRules` withholds the game, like any unreadable row. A new option needs no migration (see [New Game Page & Game Options](../features/new-game.md#adding-an-option)).
- **Waiting Room (`20261212000000`) & Unified Game Bans (`20261217000000`)**: `multiplayer_games_status_check` adds `pregame`, the status of a match in its waiting room. `20261217000000` introduces `public.game_bans` (one row per `(game_id, user_id)` / `(game_id, guest_id)`, `service_role` only via `public.sync_game_bans`, backfilled from `game_participants where surrendered = true`), unifying surrender bans (`reason = 'surrender'`) and host bans (`reason = 'host_ban'`) and retiring `lobby_removals` (see [the waiting room](../features/new-game.md#waiting-room)).
- **Draft Retention (`20261213000000`)**: `public.reap_stale_drafts(guest_days default 30, user_days default 90, batch default 500) returns integer` (`security definer`, `search_path = ''`, `service_role` only) deletes `game_type = 'DRAFT'` rows whose `updated_at` is older than the window for their maker (a guest's `creator_guest_id`, else a signed-in player's), oldest first in `batch`-sized `for update skip locked` passes; phases and press cascade. It never touches `SANDBOX`, `PUBLIC`, `PRIVATE` or the default board. The partial index `idx_multiplayer_games_draft_updated_at` on `(updated_at) WHERE game_type = 'DRAFT'` keeps the daily scan on drafts. On Supabase a `pg_cron` job, `reap-stale-drafts`, runs it at 03:17 UTC (re-scheduled idempotently on each deploy; vanilla CI Postgres has no `pg_cron` and skips it). See [Draft Retention](consistency-and-persistence.md#draft-retention).
- **Notification Settings (`20261214000000`, `20261222000000`)**: `public.notification_settings` (`user_id` pk → `auth.users`, `email_on_adjudication` default true, `push_on_adjudication` default false for #832, unique random `unsubscribe_token`) cascades on account delete and is `service_role` only. The old `public.notification_log` sent-email ledger, unused since #831, is dropped by `20261223200000`. No email address is stored (see [Turn Emails](../features/notifications-and-sound.md#turn-emails)).
- **In-app Notifications (`20261218000000`)**: `public.notifications` (`id` uuid pk, `user_id` → `auth.users`, `game_code` → `multiplayer_games.room_code`, `kind` in `orders_due` / `game_over`, `turn_label`, a small `payload` object with the match name, the reader's own power name, the deadline and the winner, `created_at`, `read_at`), unique on `(user_id, game_code, kind, turn_label)` so a retried resolution inserts nothing and returns no accounts to email or push (#831). Cascades on account and match delete, `service_role` only, and `public.prune_notifications(days, batch)` deletes rows older than 30 days from a daily `pg_cron` job (`prune-notifications`, guarded for vanilla CI). Indexes cover the feed (`user_id, created_at desc`), the unread count (partial on `read_at is null`), retiring a match's notices (`game_code`) and the prune (`created_at`). See [In-app Notifications](../features/notifications-and-sound.md#in-app-notifications).
- **Account Deletion Scrubbing**: `public.forget_account(p_user_id)` (`service_role` only) strips a deleted account's ID from stored `admin_log` entries before Supabase Auth deletion runs (see [Account Deletion](../features/account-deletion.md)).
- **Required Powers (`20261215010000`) & Lobby Hidden Flag (`20261215000000`)**: `public.multiplayer_games.required_powers` (`text[]`, nullable) records which powers must act in the current phase (`engine.order_utils.get_required_finalizing_powers`) so `LOBBY_COLUMNS` can drive lobby `"Your move"` badges and `"N of M finalized"` counts without loading `game_state`. Leaving it nullable distinguishes legacy rows (which fall back to seated unsurrendered participants) from an explicitly saved empty `{}` array. `lobby_hidden` (`boolean`, default `false`) excludes completed matches hidden by every active participant (including any host) from the shared lobby read.
- **Map Packs & `map_id` (`20261202010000`, `20261221000000`)**: Adds `public.multiplayer_games.map_id` (default `'europe_1901'`, constrained by `multiplayer_games_map_id_check` to `^[a-z0-9_-]{1,64}$`, indexed via `idx_multiplayer_games_map_id`), creates `public.map_packs` storing the 4 JSONB layers + manifest metadata (`idx_map_packs_author_id`, partial `idx_map_packs_is_public`), and provisions the `map-assets` Storage bucket (5 MiB limit; `.svg`, `.png`, `.webp` only). Migration `20261221000000` sets `map-assets` **private** (`public = false`) and drops `"Public read map assets"` so all map art—including unpublished drafts—is served exclusively through authorized `GET /api/maps/{map_id}/art/{asset_path}`.

---

## 2. Row-Level Security (RLS) & Trust Boundaries

In Diplomacy, orders are **simultaneous and secret** until adjudication. Therefore, **the frontend never queries game, participant, phase, press, or map-pack tables in Supabase directly**. All game and map reads/writes go through the FastAPI backend using `service_role`, which sanitizes responses per viewer.

```mermaid
flowchart LR
    Client["Browser Client (React)"]
    SupaAuth["Supabase Auth (anon key)"]
    FastAPI["FastAPI Backend (service_role key)"]
    PG_Games["public.multiplayer_games / game_participants / game_phases / press_* / map_packs / game_results / game_bans / notification_settings / notifications (RLS: service_role only)"]
    PG_Profiles["public.profiles (public select on listed columns, backend writes)"]

    Client -->|"Sign in, OAuth, Session JWT"| SupaAuth
    Client -->|"REST /api/* and WS /ws/* (Bearer JWT)"| FastAPI
    FastAPI -->|"PostgREST + service_role"| PG_Games
    FastAPI -->|"PostgREST + service_role"| PG_Profiles
    Client -.->|"Blocked by grants & RLS (no anon or auth access)"| PG_Games
    SupaAuth -->|"on_auth_user_created"| PG_Profiles
```

### Policy Summary

| Table | `anon` / `authenticated` (Browser) | `service_role` (FastAPI Backend) |
| :--- | :--- | :--- |
| `public.multiplayer_games` | **No access** (RLS blocks all SELECT/INSERT/UPDATE/DELETE) | Full read/write access |
| `public.game_participants` | **No access** (RLS blocks all SELECT/INSERT/UPDATE/DELETE) | Full read/write access |
| `public.game_phases` | **No access** (RLS blocks all SELECT/INSERT/UPDATE/DELETE) | Full read/write access |
| `public.press_threads`, `press_thread_members`, `press_messages`, `press_read_cursors` | **No access** (RLS blocks all SELECT/INSERT/UPDATE/DELETE) | Full read/write access |
| `public.game_bans` | **No access** (table grants revoked + RLS `service_role` only; managed via `public.sync_game_bans`) | Full read/write access |
| `public.map_packs` | **No access** (table grants revoked + RLS `service_role` only) | Full read/write access |
| `public.game_results`, `game_power_results` | **No access** (RLS `service_role` only; `record_game_result` and `global_game_stats` revoked from `public`, `anon`, `authenticated`) | Full read/write access |
| `public.notification_settings` | **No access** (table grants revoked + RLS `service_role` only); players reach their setting through `/api/notifications/settings` | Full read/write access |
| `public.notifications` | **No access** (table grants revoked + RLS `service_role` only); players read and mark their own through `/api/notifications` | Full read/write access |
| `public.profiles` | `SELECT` on `id`, `display_name`, `avatar_url`, `created_at` and `updated_at` only (`20261224120000`; a new column stays backend-only until it is granted there or in a later migration); insert, update and delete grants revoked (`20261223180000`). Players change their profile through `/api/account/*`, and `avatar_url` is limited to bundled portraits by `profiles_avatar_url_portrait` | Full read/write access |
