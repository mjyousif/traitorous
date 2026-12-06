# Game Over & Turn History

Traitorous preserves a rolling log of resolved phases (`GAME_HISTORY`), lets players inspect any past turn's board, orders, and territory/ownership changes, and transitions cleanly into a read-only Game Over state with the War Ledger when a Great Power reaches 18 Supply Centers.

## Contents

- [Victory, Surrender & Game-Over Flow](#victory-surrender--game-over-flow)
- [Resolved Turn History (`GAME_HISTORY`)](#resolved-turn-history-game_history)
- [Inspecting Past Turns & Ownership Changes](#inspecting-past-turns--ownership-changes)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

---

## Victory, Surrender & Game-Over Flow

- **Solo victory (18+ SCs)**: After adjudication, if any Great Power owns 18 or more Supply Centers, `GameState.winner` is set, `GameState.timer` is cleared (`null`), `sync_summary()` marks the match `status = "completed"` with `completed_at`, and further order/finalization mutations are rejected (`409`).
- **Surrender**: A player can surrender their seat via `POST /api/games/{game_id}/surrender` (with a confirmation modal). Surrendered powers are added to `surrendered_powers`, their orders default to Hold/Disband/Waive, and they no longer block turn finalization or phase-clock votes.
- **Game Over modal**: When `gameState.winner` becomes set (or when a seated participant reopens a completed match they have not yet acknowledged via `game_over_seen_at`), `useGameOverModal` opens `GameOverModal`, displaying the victor, final SC standings, and the tabbed War Ledger fetched from `/api/history/stats`.
- **Leaving a finished game**: `POST /api/games/{game_id}/leave` on a match with a winner only hides it from that player's "My games" (`GameParticipant.hidden_at`). The seat, the board, the turn history and the press stay, so the game still counts in every player's profile and is not deleted when its last player leaves. Only the host's `DELETE /api/games/{game_id}` removes a finished game, and its stats record outlives it (`game_results.game_id` is set to null).

---

## Resolved Turn History (`GAME_HISTORY`)

Just before each phase adjudicates (`execute_adjudication`), the backend appends a lean pre-resolution snapshot (with `preview`, `issues`, `timer`, `finalized_powers`, `turn_history`, `admin_log`, and `unit_options` stripped) to `public.game_phases` (no 30-phase cap). Admin board overrides and turn edits also record a consolidated `"Admin"` snapshot with `admin_resolution` metadata and an `AdminActionLogEntry`.

History rows are persisted incrementally by `backend/storage/phases.py` when `HISTORY_UNSAVED` is dirty (adjudication, rollback, or admin edit) and lazy-loaded on demand after cold start.

```mermaid
sequenceDiagram
    participant UI as TurnHistorySelector / MacroSidebar
    participant API as FastAPI (/api/history)
    participant Hist as GAME_HISTORY[gid]

    UI->>API: GET /api/history?game_id={id}
    API-->>UI: TurnHistoryEntry[] (index, season, year, phase)
    UI->>API: GET /api/history/{index}?game_id={id}
    API->>Hist: Read snapshot[index]
    API->>API: Re-run adjudicate_turn (or read admin_resolution)
    API-->>UI: TurnRecord (snapshot + SimulationResult)
```

---

## Inspecting Past Turns & Ownership Changes

Players can switch between the live turn and any resolved turn via `TurnHistorySelector` (and the header `TurnChronicle` / mobile peek):

- **Read-only board & arrows**: Selecting a past turn renders that turn's units, ownership, and resolved order arrows (succeeded, bounced, cut, dislodged) on `GameMap`, locking live order controls in `MacroSidebar`.
- **Ownership & territory changes**: `HistoryOwnershipSection` (using `historyOwnershipChanges.ts` and `historyTurnLog.ts`) compares `turn.ownership` against `turn.resolution.new_ownership` on the selected `TurnRecord` to list Supply Center captures/losses and territory shifts, as well as admin-applied ownership changes.
- **Turn log**: Summarizes the phase's movements, retreats, builds, and disbands alongside any admin action log entries.

---

## Invariants

- **Leaving never deletes a finished game**: once a match has a winner, leaving stamps `hidden_at` on the caller's seats instead of vacating them, and the board is not changed (no Civil Disorder, no turn-history line).
- **A private sandbox's history is its owner's alone**: `/api/history` and `/api/history/{index}` serve an `sbx_*` copy's stepped turns only to the player holding the seat it was copied from (`require_own_seat`, `403` for anyone else), so a player's live-turn private branch is never exposed to rivals. `/api/history/stats` answers `404` for one.
- **Press is independent of history**: Chat messages live in normalized `press_*` tables (`GAME_PRESS`), never inside `game_phases` snapshots, so a rollback never erases diplomatic messages.

---

## Related Docs

- [Campaign Statistics & War Ledger](campaign-stats-and-awards.md)
- [Admin & Creator Controls](admin-and-creator-controls.md)
- [Consistency & Persistence](../architecture/consistency-and-persistence.md)
