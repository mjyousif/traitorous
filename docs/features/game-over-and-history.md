# Game Over & Turn History

Traitorous preserves a rolling log of resolved phases (`GAME_HISTORY`), lets players inspect any past turn's board, orders, and territory/ownership changes, and transitions cleanly into a read-only Game Over state with the War Ledger when a Great Power reaches 18 Supply Centers.

## Contents

- [Victory, Surrender & Game-Over Flow](#victory-surrender--game-over-flow)
- [Draws](#draws)
- [Resolved Turn History (`GAME_HISTORY`)](#resolved-turn-history-game_history)
- [Inspecting Past Turns & Ownership Changes](#inspecting-past-turns--ownership-changes)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

---

## Victory, Surrender & Game-Over Flow

- **Solo victory (18+ SCs)**: After adjudication, if any Great Power owns 18 or more Supply Centers, `GameState.winner` is set, `GameState.timer` is cleared (`null`), `sync_summary()` marks the match `status = "completed"` with `completed_at`, and further order/finalization mutations are rejected (`409`).
- **End year**: a game whose host set `GameRules.end_year` ends once that year's Fall turn and retreats have resolved. The most centers win and a tie is a shared draw, with `GameState.end_year_reached` set. See [End year](new-game.md#end-year).
- **Surrender**: A player can surrender their seat via `POST /api/games/{game_id}/surrender` (with a confirmation modal). Surrendered powers are added to `surrendered_powers`, their orders default to Hold/Disband/Waive, and they no longer block turn finalization or phase-clock votes.
- **Game over means a win or a draw**: a game is over once it has a `winner` or `draw_powers`, agreed or tied at the end year (see [Draws](#draws)). Every "is the game finished" check goes through `engine/game_over.is_game_over` (backend) or `utils/gameOver.isGameOver` (frontend); only "who won" reads `winner` and `draw_powers` themselves.
- **Game Over modal**: When the game ends (`gameState.winner` or `draw_powers` becomes set) (or when a seated participant reopens a completed match they have not yet acknowledged via `game_over_seen_at`), `useGameOverModal` opens `GameOverModal`, displaying the victor, final SC standings, and the tabbed War Ledger fetched from `/api/history/stats`.
- **Hiding a finished game**: `POST /api/games/{game_id}/hide` on a finished match only hides it from that player's "My games" (`GameParticipant.hidden_at`). The seat, the board, the turn history and the press stay, so the game still counts in every player's profile and is not deleted when its last player hides it. Only the host's `DELETE /api/games/{game_id}` removes a finished game, and its stats record outlives it (`game_results.game_id` is set to null).

---

## Draws

Every power still in the game may agree to end it as a draw they all share (#613). A draw is unanimous: it ends the game only once each of them has accepted, and any one of them can decline, so the other players can never hand a would-be winner a draw they did not agree to. A power still in the game is seated, has not surrendered, and holds a supply center or a unit; a surrendered, eliminated or unseated power has no vote and loses. The rules live in `backend/engine/draws.py` and the endpoints in `backend/api/draws.py`.

```mermaid
sequenceDiagram
    participant F as France (proposer)
    participant S as Server
    participant E as England
    participant T as Turkey
    F->>S: POST /draw/propose {power: FRANCE}
    S->>S: members = every power still in the game (≥ 2)
    S-->>F: draw_proposal (accepted: [FRANCE])
    S-->>E: broadcast (public)
    S-->>T: broadcast (public)
    E->>S: POST /draw/accept {power: ENGLAND}
    S-->>T: broadcast (waiting on Turkey)
    T->>S: POST /draw/accept {power: TURKEY}
    S->>S: members still exactly the powers in the game?
    S->>S: draw_powers set, clock stopped, completed, record_completion
    S-->>F: game over (Draw)
    S-->>E: game over (Draw)
    S-->>T: game over (Draw)
```

- **Proposing**: a seated player opens the **Draw** view from the order panel's header (the right sidebar, or the phone's order sheet). It explains that every remaining power has to agree and lists them with their centers; there is nothing to pick. There must be at least two powers still in the game. One proposal is on the table at a time; it is public, so every player and spectator sees who offered it, who has accepted and who the draw is still waiting on. The proposer has accepted by proposing.
- **Answering**: each member accepts or declines. One decline (or the proposer withdrawing) takes it off the table; until the last member accepts, the game goes on.
- **Lapsing**: a proposal holds for the turn it was made in (`season`, `year`, `phase`). It is cleared when that phase resolves, when a member leaves or surrenders, and it is ignored after a rollback to another turn. When the last member accepts, the server checks again that the members are exactly the powers still in the game; if not (say a new player took an empty seat), the proposal is withdrawn with `409`.
- **Ending**: the server sets `GameState.draw_powers` (and the summary's, saved in `multiplayer_games.draw_powers`), clears the clock and the proposal, marks the match `completed`, and records it like a solo win: the stats record has `outcome = 'draw'` and no winner, and each member's line says `survived`. Profiles count a draw for its members (`CareerStats.draws`, result `Draw`); the top bar shows a **DRAW** pill and the Game Over modal names the powers sharing it.
- **Where draws are offered**: live multiplayer matches only. Sandboxes, drafts, Hypothetical Mode copies and lobbies still waiting for players refuse with `409`.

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
- **Readable outcomes**: failed orders fade so the successful ones stand out, and each outcome gets a label drawn over the pieces: a bounce shows both sides' strength ("✕ 1 vs 2"), a cut support shows CUT, and a move that failed without bouncing keeps its `+N`. Labels step clear of pieces and of each other, and hovering or tapping one brings it to the front. See [Past Turns](../frontend/map-renderer.md#past-turns-historyview).
- **Ownership & territory changes**: `HistoryOwnershipSection` (using `historyOwnershipChanges.ts` and `historyTurnLog.ts`) compares `turn.ownership` against `turn.resolution.new_ownership` on the selected `TurnRecord` to list Supply Center captures/losses and territory shifts, as well as admin-applied ownership changes.
- **Turn log**: Summarizes the phase's movements, retreats, builds, and disbands alongside any admin action log entries.

---

## Invariants

- **Game over = winner or draw**: anything that means "the game is finished" asks `is_game_over` / `isGameOver`, never `winner` alone, so a drawn game is treated exactly like a won one (no orders, no clock, no preview, no lobby listing, a recorded result).
- **A draw is unanimous at the last accept**: `accept_draw` re-checks that the members are exactly the powers still in the game before ending it, and a proposal from an earlier turn has lapsed.
- **Leaving never deletes a finished game**: once a match has a winner, leaving stamps `hidden_at` on the caller's seats instead of vacating them, and the board is not changed (no Civil Disorder, no turn-history line).
- **A private sandbox's history is its owner's alone**: `/api/history` and `/api/history/{index}` serve an `sbx_*` copy's stepped turns only to the player holding the seat it was copied from (`require_own_seat`, `403` for anyone else), so a player's live-turn private branch is never exposed to rivals. `/api/history/stats` answers `404` for one.
- **Press is independent of history**: Chat messages live in normalized `press_*` tables (`GAME_PRESS`), never inside `game_phases` snapshots, so a rollback never erases diplomatic messages.

---

## Related Docs

- [Campaign Statistics & War Ledger](campaign-stats-and-awards.md)
- [Admin & Creator Controls](admin-and-creator-controls.md)
- [Consistency & Persistence](../architecture/consistency-and-persistence.md)
