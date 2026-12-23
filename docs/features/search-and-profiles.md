# Global Search & User Profiles

Traitorous provides a unified global search command palette (`Cmd+K` / `Ctrl+K` or navbar search trigger) for discovering **Games** and **Players** (with an extensible slot for custom **Maps**), paired with dedicated **User Profile** pages (`/profile` and `/users/:username`) displaying career statistics, shared matches, and paginated historical campaigns.

## Contents

- [1. Global Search (`Cmd+K` / Navbar)](#1-global-search-cmdk--navbar)
- [2. Privacy & Visibility Rules](#2-privacy--visibility-rules)
- [3. User Profile Page (`/profile` & `/users/:username`)](#3-user-profile-page-profile--usersusername)
- [4. Architecture & Data Flow](#4-architecture--data-flow)

---

## 1. Global Search (`Cmd+K` / Navbar)

- **Triggers**: Pressing `Cmd+K` (macOS) or `Ctrl+K` (Windows/Linux), or clicking the search trigger button in the desktop (`TopHeader`) or compact phone (`CompactTopBar`) navbar. Search is offered only off the board (the lobby, profiles, settings): in a game or sandbox the button is hidden and the shortcut does nothing. The button shows no shortcut hint.
- **Scoped Filter Chips**: `[ All ]`, `[ Games ]`, and `[ Users ]` (plus an extensible `[ Maps ]` slot gated behind `ENABLE_MAPS_SEARCH` until custom map packs launch).
- **Debounced Instant Results & Cancellation**: `useGlobalSearch` debounces queries by 250ms and cancels superseded in-flight requests with `AbortController`.
- **Keyboard Navigation**: `ArrowUp` / `ArrowDown` step across grouped results, `Enter` in the search box opens the highlighted item (buttons and focused rows keep their own Enter), and `Escape` closes the dialog.
- **Ranking**: Exact matches rank ahead of prefix matches (`ILIKE 'q%'`), which rank ahead of substring matches and trigram similarity (`pg_trgm`). User hits include a `shared_games_count` badge relative to the signed-in viewer.
- **Contextual Actions**: Game cards surface `Open` (when the viewer holds a seat), `Join` (when public or invite-unlocked with open seats), or `Spectate` (when full or finished). User cards navigate to `/profile` when `is_self` is true, or `/users/:username` otherwise.

---

## 2. Privacy & Visibility Rules

- **Private / Unlisted Campaigns**: A private game never appears in `GET /api/search` results unless the authenticated caller is a participant or host, or the caller enters the exact `game_id` / invite code (`mp_...`). Passcodes and emails are never returned.
- **Sandboxes & Drafts**: Sandboxes (draft `solo_*` and saved `saved_*`), private Hypothetical Mode copies (`sbx_*`), and drafts are excluded from global search and profile aggregations.
- **Historical Games Isolation**: Aggregate career counters (`games_played`, `win_rate`, etc.) count all completed multiplayer games a user participated in, while the `historical_games` list omits private games unless the viewer is viewing their own profile or also participated in that game.
- **No Emails / PII**: Profile slugs, search hits, and profile payloads resolve exclusively through sanitized public display names (`public.profiles`).

---

## 3. User Profile Page (`/profile` & `/users/:username`)

- **Self-Profile Navigation**: Signed-in users can open **My Profile** from `AccountDropdownMenu`, routing to `/profile`.
- **Profile Header**: Shows avatar/monogram, display name, `@username` handle, join date, and a contextual CTA: **Edit Profile** (routes to `/settings`, `AccountSettingsPage.tsx`) when `is_self` is true, or **Invite to Game** (copying an invite link for an open room or hosting a new campaign) otherwise.
- **Career Statistics Grid**: Aggregated across completed multiplayer campaigns (`services/profile_service.py`). The numbers come from each game's stored statistics record ([Finished-Game Stats Records](../architecture/consistency-and-persistence.md#finished-game-stats-records)): `_career_lines` (`backend/api/users.py`) reads the per-power rows of every finished game the player was in with one batched query (`stored_power_lines` / `load_power_lines`), so a profile never loads or re-adjudicates a game. Only a game with no usable record (a bot game, or one won before records existed and not yet backfilled) has its ledger rebuilt from history (`storage/completed_stats.py`, cached in a small `COMPLETED_STATS_CACHE`). If profile, search, or stats records cannot be read from Supabase, the query raises `SupabaseUnavailable` and `GET /api/search` / `GET /api/users/*` answer `503` rather than returning false `404`s or zeroed/empty results (and failed lookups are never cached as fresh):
  - **Games Played** & **Win Rate** (Solos & Draws)
  - **Survival Rate** (completed with $\ge 1$ supply center)
  - **Favorite Nation** (most played Great Power)
  - **Units Created**, **Units Destroyed**, **Foreign Supports Given**, and **Foreign Support Received**
- **Game History Tabs**:
  - **Historical Games**: Paginated list of completed campaigns showing nation played, final SC count, result (`Solo`, `Draw`, `Survived`, `Eliminated`, `Surrendered`), and a **Stats & Replay** action opening the match and its War Ledger. `useUserProfile` resets `page`, `games`, and `gamesError` when `username` or `authUserId` changes (clearing the prior account's `shared_games`), and `UserProfilePage` surfaces `gamesError` (`role="alert"` + Retry) above `ProfileGameHistory` even when earlier pages are already loaded.
  - **Shared Games** *(omitted on self-profile)*: Lobby, active, and finished matches where both viewer and target user hold seats, showing each player's nation and outcome.

---

## 4. Architecture & Data Flow

```mermaid
flowchart LR
    UI["SearchCommandModal / UserProfilePage"]
    SearchAPI["GET /api/search"]
    ProfileAPI["GET /api/users/me|username/profile"]
    GamesAPI["GET /api/users/me|username/games"]
    StatsAPI["GET /api/users/me|username/stats"]
    Services["services/search_service.py / profile_service.py"]
    Cache["GAME_SUMMARIES + PROFILE_NAMES"]
    Records["game_results + game_power_results (one batched read)"]
    DB["Supabase Postgres (pg_trgm + composite indexes)"]

    UI -->|"250ms debounce + AbortController"| SearchAPI
    UI -->|"header (immediate)"| ProfileAPI
    UI -->|"history + shared (paginated)"| GamesAPI
    UI -->|"career stats (skeleton while loading)"| StatsAPI
    SearchAPI --> Services
    GamesAPI --> Services
    StatsAPI --> Services
    Services --> Cache
    SearchAPI -->|"trigram/exact lookup when DB enabled"| DB
    ProfileAPI -->|"profiles table"| DB
    GamesAPI -->|"batch LOBBY_COLUMNS summaries"| DB
    StatsAPI -->|"career stats"| Records
```
