# Consistency & Persistence

Traitorous combines a sub-millisecond in-memory L1 store with write-through JSONB persistence in Supabase PostgreSQL. This page explains what is persisted versus ephemeral, how optimistic concurrency (`state_revision`) prevents lost updates, and how the server reconciles memory with the database across restarts and rollbacks.

## Contents

- [In-Memory L1 Store vs. Durable Database](#in-memory-l1-store-vs-durable-database)
- [Write-Through Persistence & Coalesced Saves](#write-through-persistence--coalesced-saves)
- [Optimistic Concurrency (`state_revision` & `board_revision`)](#optimistic-concurrency-state_revision--board_revision)
- [One Resolver per Turn](#one-resolver-per-turn)
- [Atomic Admin Board Edits](#atomic-admin-board-edits)
- [Finished-Game Stats Records](#finished-game-stats-records)
- [Lobby Sync & Eviction](#lobby-sync--eviction)
- [Draft Retention](#draft-retention)
- [Failure Modes & Restart Behavior](#failure-modes--restart-behavior)
- [Related Docs](#related-docs)

---

## In-Memory L1 Store vs. Durable Database

Not everything in process memory is saved to Supabase:

| Data | In-Memory Store (`storage/store.py`) | Persisted in Supabase? | Notes |
| :--- | :--- | :--- | :--- |
| **Live match & solo/saved sandbox state** | `GAMES[gid]` | Yes (`multiplayer_games.game_state` JSONB) | Derived `unit_options` and `preview` are stripped before saving and rebuilt on load. |
| **Match metadata, seats & board preview** | `GAME_SUMMARIES[gid]` | Yes (`multiplayer_games` columns, `game_participants`, virtual `board_preview(g)`) | Loaded on startup for visible matches (`lobby_hidden = false`) via a single embedded join without downloading `game_state`, `board_preview`, `game_phases`, or `press_messages`; `board_preview` is fetched on demand for `/api/games/mine`. |
| **Resolved turn history** | `GAME_HISTORY[gid]` (lazy) | Yes (`public.game_phases`, full campaign — no 30-turn cap) | Appended incrementally ($O(1)$ per turn) via `PENDING_PHASE_UPSERTS`; lazy-loaded on demand after cold start. |
| **Private match passcodes** | `GAME_PASSCODES[gid]` | Yes (`multiplayer_games.passcode`, virtual `has_passcode(g)`) | Never included in `MultiplayerGameSummary` or `GameState` responses. |
| **Press messages (chat)** | `GAME_PRESS[gid]` | Yes (`press_threads`, `press_thread_members`, `press_messages`) | Stored in normalized tables and appended incrementally so board saves and rollbacks never touch press. |
| **Press read cursors** | `GAME_PRESS_CURSORS[gid]` | Yes (`public.press_read_cursors`) | Per-seat, per-channel monotonic `last_read_seq` watermarks persisted independently of board and message writes. |
| **Finished game's stats record** | `PENDING_RESULTS[gid]` (queued write), `RESULTS_BY_GAME[gid]` (persistence off) | Yes (`game_results`, `game_power_results`) | Written once when a match is won or a draw is agreed (`outcome = 'draw'`, no winner), removed when it is no longer over, and kept after the game is deleted. See [Finished-Game Stats Records](#finished-game-stats-records). |
| **Profile display names** | `PROFILE_NAMES[uid]` | Yes (`public.profiles`) | Batch-hydrated on demand via `id=in.(...)` with a 300 s per-user TTL (`PROFILE_FETCHED_AT`) and updated when users sign in or rename. |
| **Unread notification summary** | `_UNREAD_CACHE[uid]` (`storage/notification_feed.py`) | Yes (`public.notifications`) | Cached per account with a 3600 s TTL and invalidated on `record_notices`, `mark_read`, and account deletion; errors (`None`) are never cached. |
| **Hypothetical branches (`sbx_*`, `SANDBOX_BRANCHES`)** | `PRIVATE_SANDBOXES`, `SANDBOX_CHECKPOINTS` | No | Ephemeral "what-if" branches; cleared when the real turn resolves or resets. |

---

## Write-Through Persistence & Coalesced Saves

Every authoritative mutation (order updates, seat changes, adjudication, timer changes, admin edits) mutates the in-memory `GameState` first, then calls `persist_game(game_id)` ([`backend/storage/store.py`](../../backend/storage/store.py)):

1. **Summary sync & seat diffing**: `sync_summary()` updates `GAME_SUMMARIES[gid]`, and `persist_game()` invokes `sync_game_participants` RPC only when active seats or finalization flags changed (keeping routine order clicks to a single PostgREST upsert).
2. **Coalesced async writes (`SAVES_RUNNING` + `UNSAVED_GAMES`)**: If a Supabase save is already in flight for `game_id`, a second concurrent `persist_game()` call marks `SAVES_RUNNING[game_id] = True` and returns immediately. When the active save finishes, it loops and writes the latest snapshot, preventing overlapping out-of-order HTTP PostgREST upserts. Concurrent deletes are coordinated via `DELETING_GAMES` (`supabase.py`), ref-counted `_DELETING_DEPTH`, and `_SAVE_DONE_EVENTS` (`store.py`): `delete_game_everywhere` awaits any in-flight save loop before deleting, and `save_game_to_db` skips sending or recording `GAME_DB_IDS` / syncing participants if deletion started, preventing delete resurrection.
3. **Incremental phase persistence**: Resolved phases and rollbacks are queued in `PENDING_PHASE_UPSERTS` / `PENDING_PHASE_TRUNCATE_FROM` (`backend/storage/phases.py`) and flushed incrementally to `public.game_phases` after the parent `multiplayer_games` row saves.
4. **Stats record after the phases**: A won match's record (or its removal) is queued in `PENDING_RESULTS` (`backend/storage/game_results.py`) and flushed by `flush_result_mutation` after the game row and phases, so its foreign key always finds the game. A failed flush keeps the game in `UNSAVED_GAMES`.
5. **Separate incremental press persistence**: Press writes append only new messages (`seq > _PERSISTED_PRESS_SEQ`) via [`backend/storage/press.py`](../../backend/storage/press.py) and incremental read-cursor advances via [`backend/storage/press_cursors.py`](../../backend/storage/press_cursors.py) so chat traffic never contends with board saves.

```mermaid
flowchart TD
    M["Mutation (Order / Turn / Seat / Admin)"] --> Mem["Mutate GAMES[gid] & bump state_revision"]
    Mem --> Sync["sync_summary(gid)"]
    Sync --> Dirty["Add gid to UNSAVED_GAMES"]
    Dirty --> InFlight{"Save already running?"}
    InFlight -->|"Yes"| Flag["Set SAVES_RUNNING[gid] = True & return"]
    InFlight -->|"No"| DB["Upsert to Supabase PostgREST"]
    DB --> Check{"More edits arrived during save?"}
    Check -->|"Yes"| DB
    Check -->|"No"| Clean["Remove gid from UNSAVED_GAMES"]
```

```mermaid
sequenceDiagram
    participant Save as persist_game(gid)
    participant Store as store.py / supabase.py
    participant Del as delete_game_everywhere(gid)
    participant DB as Supabase Postgres

    Save->>DB: In-flight upsert (SAVES_RUNNING[gid] = True)
    Del->>Store: Mark _DELETING_DEPTH++ & DELETING_GAMES.add(gid)
    Del->>Store: await _SAVE_DONE_EVENTS[gid]
    Save->>Store: Checks DELETING_GAMES before GAME_DB_IDS / participant sync
    Save-->>Store: Signals _SAVE_DONE_EVENTS[gid] & exits
    Del->>DB: Flush pending results, evict memory & DELETE row
    Del->>Store: Clear DELETING_GAMES once _DELETING_DEPTH hits 0
    Note over Del,DB: Deleted row is never resurrected by a late upsert
```

---

## Optimistic Concurrency (`state_revision` & `board_revision`)

`GameState` tracks two monotonically increasing revision counters (both starting at `1`):

- **`state_revision`**: Incremented on every authoritative state change—order submissions, finalizations, adjudications, seat leaves/surrenders, rollbacks, admin edits, and sandbox transitions. Used by the client's `isStaleServerState` guard to ignore out-of-order responses/polls.
- **`board_revision`**: Incremented **only** on meaningful board or turn mutations—turn adjudication, admin `board-edit`, `set-turn`, rollback, scenario load/seed, and solo sandbox branch transitions. Order submissions, finalizations, and seat changes do **not** increment `board_revision`.
- **Conflict detection**: `POST /api/admin/board-edit` checks `expected_revision` against `game.board_revision` along with `expected_season`, `expected_year`, and `expected_phase`. If any of those do not match the live `GameState`, the server rejects the request with `409 Conflict` instead of silently overwriting concurrent board changes, while letting concurrent player order submissions proceed without blocking the admin.
- **Turn-scoped staleness**: Order and finalization requests can also carry the expected turn string; `reject_stale_turn()` returns `409 Conflict` if the game has already adjudicated into a new phase.
- **Database load reconciliation**: When `load_game_from_db()` reads a row from Supabase, it ensures `state.state_revision = max(state.state_revision, row["state_revision"])` so the revision never regresses.

---

## One Resolver per Turn

Resolving a phase persists and broadcasts, so it awaits, and a second caller (a last finalize, a clock deadline seen by a poll, an admin force-resolve) can arrive meanwhile. `execute_adjudication` ([`backend/services/turn_service.py`](../../backend/services/turn_service.py)) guards against that explicitly rather than relying on it mutating before its first `await`:

- **Per-game lock** (`adjudication_lock(game_id)` in `storage/store.py`): one resolver at a time. A phase nobody is left to wait for plays out in a loop *inside* the held lock, so chained phases never re-enter it and cannot deadlock.
- **Expected turn**: the caller names the turn label it decided to resolve (default: the one on the board when it called). A caller that waited for the lock while another resolved that turn finds the board has moved on and returns without resolving the next turn too. A caller that awaits anything between deciding and calling passes the label it decided on.

Eviction forgets a game's lock. Rollback (`POST /api/admin/rollback`), set-turn (`POST /api/admin/set-turn`), board edits (`POST /api/admin/board-edit`), and admin clock overrides (`backend/api/admin_timer.py`) all do their work inside `host.locked()`, which holds `adjudication_lock` and re-verifies host authority on entry (likewise `orders`, `draws`, `turns`, `sandbox`, and `delete_game` serialize under `adjudication_lock`). The lock is not re-entrant: do not acquire it again or call `execute_adjudication` from inside a locked block, and keep `publish_game_state` and press-event broadcasts outside it.

```mermaid
sequenceDiagram
    participant A as Resolver A
    participant L as Game lock
    participant B as Resolver B
    A->>L: acquire (turn T)
    B->>L: acquire (turn T), waits
    A->>A: resolve T, persist, broadcast
    A->>L: release (board is on T+1)
    L->>B: acquired
    B->>B: board is not on T, so return
```

---

## Atomic Admin Board Edits

Because board editing in the UI lets a creator move, spawn, destroy units, and reassign province ownership together, applying those changes one HTTP request at a time would risk partial edits or mid-edit WebSocket broadcasts.

Instead, the frontend stages edits locally and submits a single `POST /api/admin/board-edit` batch with `expected_revision`:

1. Verify creator/admin access and check `expected_revision` (against `board_revision`), `expected_season`, `expected_year`, and `expected_phase` against the live `GameState` (`409` on mismatch).
2. Validate every staged change against province topology and unit rules before mutating state.
3. Apply all ownership changes, unit removals, teleports, and spawns in one pass (preserving existing orders on unimpacted units), recomputing validation diagnostics, simulation preview, `state_revision`, and `board_revision`.
4. Record a single consolidated `"Admin"` snapshot in `GAME_HISTORY` and an `AdminActionLogEntry`, persist once, and broadcast once.

---

## Finished-Game Stats Records

A won multiplayer match gets one anonymous statistics record (`GameRecord`, issue #492): what the global statistics add up and what the War Ledger is read from once a game is over. It is the only thing in the database that outlives its game.

- **Written once, at completion.** `_resolve_phase` calls `record_completion` when a phase produces a winner. It builds the record with `build_game_record` in the same adjudication pass that fills the War Ledger, queues it with `mark_result`, and seeds `STATS_CACHE` with the named ledger, so the Game Over modal costs no second pass. It is best effort: a failure is logged and the next ledger read records the game.
- **Removed whenever the winner is.** `sync_summary` moves a `completed` summary back to `active`/`waiting` when the board has no winner (admin rollback, `POST /api/scenario`, anything else), and calls `mark_result_removed`. A later win queues a fresh record; `record_game_result` deletes and inserts in one transaction, so a game never counts twice.
- **Read back instead of re-adjudicated.** `GET /api/history/stats` serves `STATS_CACHE`, then the stored ledger for a won match (`stored_ledger`: the queued record, else the database row), adding player names and press counts on read. A stored ledger is used only while `(phase_count, winner, record_version)` matches the game; otherwise it is rebuilt from history, queued again and persisted. That also covers a game won before records existed and a board edit after the win.
- **Profiles read the power rows.** A profile's career stats come from `game_power_results` (`PowerLine`: outcome, final and peak centers, units built and destroyed, supports given and received, enemies dislodged, centers captured), read for all of a player's finished games in one request (`stored_power_lines`: the queued record, else `RESULTS_BY_GAME` with persistence off, else `load_power_lines` by game row id, chunked). A game with no record, or whose record names a different winner than its summary, falls back to rebuilding its ledger. A draw's members count it as a draw from the summary's `draw_powers` (`multiplayer_games.draw_powers`); their power lines say `survived`. A failed read raises `SupabaseUnavailable` and the profile answers `503`; it is never read as "no stats".
- **Outlives its game.** `delete_game_everywhere` first flushes a queued write (so a won game is not lost and an un-won one does not linger), then drops anything left queued and bumps `RESULTS_GENERATION`. In Postgres `game_results.game_id` is `ON DELETE SET NULL`; with persistence off the record moves to `DETACHED_RESULTS`. Eviction leaves records alone, and `has_unsaved_work` counts a queued record so a game is not evicted before it is written.
- **Persistence off.** `RESULTS_BY_GAME` is the store and nothing is queued; the same hooks run, because `sync_summary` also runs on every game and lobby broadcast.
- **Backfill.** `scripts/backfill_game_results.py` records every won match with no record or a stale one (other `record_version`, phase count or winner). It is idempotent.

---

## Lobby Sync & Eviction

Lobby reads (`GET /api/games`, `/api/games/browse`, `/api/games/mine`, and profile lookups) serve from `GAME_SUMMARIES` in memory and refresh from Supabase at most once every 20 s (`_LOBBY_TTL_SECONDS`) via `sync_lobby_with_db`. Memory stays authoritative for a loaded game; the periodic refresh only picks up rows added or deleted out of band.

- **Narrowed shared query, pagination & deferred board previews.** `load_all_summaries_from_db()` selects `LOBBY_COLUMNS` (without `board_preview`), paginates via `fetch_all_pages` (`backend/storage/supabase_http.py`, 1,000-row PostgREST pages), and filters `lobby_hidden=eq.false` (excluding completed matches hidden by every active participant, including any host). `GET /api/games/mine` hydrates `board_preview` on demand via `load_board_previews_from_db()` only for the caller's uncached games. `_ensure_user_games_loaded` (`backend/api/users.py`) batch-loads profile names first and skips any game already in `GAMES` or `GAME_SUMMARIES` so read-through queries never overwrite live memory.
- **On-demand profile resolution.** `sync_lobby_with_db` and startup resolve only the registered UUIDs referenced by loaded summaries via `ensure_profiles_loaded()` (`id=in.(...)` with a 300 s per-UUID TTL in `PROFILE_FETCHED_AT`), rather than re-reading the entire `public.profiles` table.
- **Only what was known at the start of the read can be called deleted.** A game created and saved while the read was in flight is missing from its rows through no fault of its own. The sync snapshots the known games before the read and never evicts one outside that snapshot.
- **Unsaved work blocks eviction.** `has_unsaved_work(gid)` is true while the game (`UNSAVED_GAMES`), its phases (`HISTORY_UNSAVED`), its press (`PRESS_UNSAVED`), its read cursors (`PRESS_CURSORS_UNSAVED`), or its stats record (`PENDING_RESULTS`) have a change Supabase has not stored. The lobby sync, `GET /api/games/{id}` and the capacity sweep all skip such a game.
- **One read for many callers.** Requests arriving while a table read is in flight wait for that read instead of starting their own; requests arriving within the 20 s TTL window are served directly from memory without querying Supabase.
- **An unreadable stored summary is withheld, never replaced.** Game metadata and seats are normalized across `multiplayer_games` and `game_participants`, so `build_summary_from_row` returns `None` for a row missing a valid `game_type` or `status` (logged at `WARNING`). `load_game_from_db` then raises `SupabaseUnavailable` (`503`), and the lobby read maps the row to `None`: not listed, not loaded, and not taken for a deleted game, so a loaded game stays in memory.

---

## Draft Retention

Unsaved draft sandboxes (`game_type = 'DRAFT'`, the `solo_` boards behind Studio playtest) are not kept forever (#437). `public.reap_stale_drafts(guest_days, user_days, batch)` deletes a draft not saved for **30 days** when a guest made it (`creator_guest_id`) and **90 days** when a signed-in player did, in batches, with its phases and press (they cascade). A Supabase `pg_cron` job, `reap-stale-drafts`, runs it daily at 03:17 UTC. Only the service role can call it.

- **Never** a saved sandbox (`SANDBOX`: a draft the player saves changes type on its next save), a match (`PUBLIC`, `PRIVATE`) or the shared default board.
- **Safe against the running server.** Every save (`persist_game`) bumps `updated_at`, so a draft anyone has touched in the window is never due. A reaped draft is evicted by the next lobby sync the same way as any deleted game (only after a successful read, never with unsaved work), and resuming its id mints a fresh draft. No backend code depends on the job.

---

## Failure Modes & Restart Behavior

- **Supabase read failure (`503`)**: If a game is not in `GAMES` and Supabase is unreachable (or its stored summary is unreadable), `load_saved_game()` raises `503 Service Unavailable` rather than returning `404` so clients do not mistake a transient outage for a deleted game. Profile and search DB queries likewise raise `SupabaseUnavailable` (`503`) instead of returning false `404`s or empty results.
- **Supabase write failure**: If `save_game_to_db()` or the stats record write fails, `game_id` remains in `UNSAVED_GAMES` (and `HISTORY_UNSAVED` or `PENDING_RESULTS` if applicable). The next mutation retries, and the server's lifespan shutdown hook attempts a final flush of `UNSAVED_GAMES`.
- **Single-instance guarantee**: Because `GAMES` is authoritative while a container is running, Cloud Run's `max_instance_count = 1` ensures two containers never diverge on `state_revision` or overwrite each other's rows.

---

## Related Docs

- [Runtime & Infrastructure Model](runtime-and-infrastructure.md)
- [Database Setup & Row-Level Security](database.md)
- [Admin & Creator Controls](../features/admin-and-creator-controls.md)
- [Data Models & Schemas](data-models.md)
