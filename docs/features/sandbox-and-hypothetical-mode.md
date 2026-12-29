# Sandbox & Hypothetical Mode

Traitorous supports both **sandboxes** (freeform tactical boards where one player orders every power, with scenario presets and copies of live games) and **Multiplayer Hypothetical Mode** (an ephemeral private "what-if" copy of a live match where a player can test multi-power moves and step turns forward without affecting the real game).

## Contents

- [Opening a Sandbox](#opening-a-sandbox)
- [Sandbox vs. Multiplayer Hypothetical Mode](#sandbox-vs-multiplayer-hypothetical-mode)
- [Multiplayer Private Branch Lifecycle (`sbx_*`)](#multiplayer-private-branch-lifecycle-sbx_)
- [Sandbox Checkpoints & Saving](#sandbox-checkpoints--saving)
- [Sandbox Tools & Step-Forward Simulation](#sandbox-tools--step-forward-simulation)
- [The Hypothetical Sidebar](#the-hypothetical-sidebar)
- [Board-State Export](#board-state-export)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

---

## Opening a Sandbox

A sandbox belongs to the account that saved it, so making one needs a sign-in. There are three ways onto a sandbox board:

- **New Sandbox** in the lobby (`btn-new-sandbox` on the Sandboxes tab, or the Sandbox pane a player with no games sees on My Games) opens `SaveSandboxModal`. Saving calls `POST /api/games/new-sandbox`, which builds a fresh `standard_1901` board on the server (Spring 1901, France active, default orders, no history) and saves it as a `saved_<8-hex>` sandbox owned by the caller, then the app opens it. The suggested name is always a Spring 1901 one, whatever game was open last. A guest gets the sign-up prompt instead.
- **Save Sandbox** in the top bar's Game Settings menu, from any board, calls `POST /api/games/save-sandbox`, which copies that board into a new `saved_` sandbox (or promotes a draft in place): a live match as the player may see it (their own orders, everyone else holding, no clock) with its resolved history, and from Hypothetical Mode optionally the hypothetical moves and turns too. The suggested name carries the board's turn and the player's country, and a turn resolving while the page is open leaves what the player has typed alone.
- **Studio playtest** (`POST /api/studio/maps/{map_id}/playtest`) opens a draft `solo_<8-hex>` sandbox on a custom map pack.

`POST /api/games/solo-sandbox`, which mints, resumes or exports into a draft `solo_` sandbox, remains on the server and backs Studio playtest, but no frontend control calls it and the frontend keeps no draft id in `localStorage`. A draft nobody saves is deleted after 30 days without a save when a guest made it, or 90 days for a signed-in player ([Draft Retention](../architecture/consistency-and-persistence.md#draft-retention)); saving it as a sandbox keeps it.

**No shared board.** There is no default board every visitor opens, and a sandbox has no address of its own: it opens from the player's games in the lobby. The E2E scenarios make a sandbox of their own for each spec (`createSandbox` and `openSandbox` in `frontend/e2e/sandbox.ts`), and `POST /api/test/seed` on a new id gives a local developer a throwaway one.

---

## Sandbox vs. Multiplayer Hypothetical Mode

| Aspect | Sandbox (saved or draft) | Multiplayer Hypothetical Mode |
| :--- | :--- | :--- |
| **Game ID** | Own ID: saved `saved_<8-hex>`, a Studio playtest draft `solo_<8-hex>` (saved in place keeps its id) | Ephemeral `sbx_<8-hex>` in `PRIVATE_SANDBOXES` |
| **Ordering powers** | Every power's units are listed at once in `HypotheticalSidebar`, and every power's pieces and build slots can be picked up on the map (`commandAllPowers`) | Every power's units inside the private branch, from the sidebar and the map; back to the player's own seat on exit |
| **History** | Its own resolved phases | Stepped turns are kept on the `sbx_` copy and readable by the seat holder only; the turn selector shows them under "Hypothetical" above the real match's |
| **Persisted to DB?** | Yes, if saved to an account (`POST /api/games/save-sandbox`) | Never persisted to Supabase; lives only in memory |
| **Real match impact** | Standalone | Zero impact; live match continues independently (including clock & WS updates) |

---

## Multiplayer Private Branch Lifecycle (`sbx_*`)

When a seated player enters Hypothetical Mode from a live multiplayer match ([`backend/api/sandbox.py`](../../backend/api/sandbox.py)):

1. **Enter (`POST /api/sandbox/enter?game_id={match}`)**: `open_private_sandbox()` creates (or resumes, if still on the same live turn) a private copy in `PRIVATE_SANDBOXES` with `PRIVATE_SANDBOX_TURNS` tracking `(season, year, phase)`. All **other** powers are reset to default orders (`create_default_orders`) so the branch never reveals opponents' hidden orders.
2. **Explore**: The player plots moves for any power, or steps turns forward via `POST /api/adjudicate` (**Resolve Phase**) using the `sbx_` game ID. Each step records a history snapshot on the copy, which `GET /api/history?game_id={sbx_id}` serves to the seat holder only (`require_own_seat`). The live match's `PhaseTimer` continues to be tracked via `hypotheticalMatchTimer` in the frontend.
3. **Rewind (`POST /api/sandbox/rewind?game_id={sbx_id}`)**: Selecting an earlier hypothetical turn in `TurnChronicle` shows **Edit from here** in `HistoryLockBar` (`HistoryTurnPanel`, desktop and phone). Clicking it restores that hypothetical turn's board and plotted orders, immediately truncates later hypothetical turns (`truncate_phases_from`), and returns to live hypothetical editing. Earlier real `Match History` turns stay read-only.
4. **Reset (`POST /api/sandbox/reset?game_id={sbx_id}`)**: Clicking **Reset** in `HypotheticalSidebar`'s header discards all hypothetical turns and moves on the `sbx_` copy and resets it to a fresh copy of the live match's current turn (caller's live orders preserved, foreign orders reset to defaults).
5. **Exit (`POST /api/sandbox/exit?game_id={sbx_id}`)**: Returns the untouched live match `GameState`. The `sbx_` branch remains resumable for the duration of that live turn and is automatically erased by `clear_ephemeral_sandboxes_for()` as soon as the real match adjudicates or rolls back (and evicted on exit or game eviction if the player leaves their seat).

```mermaid
sequenceDiagram
    participant Player
    participant UI as App / useSandboxSession
    participant API as FastAPI (/api/sandbox)
    participant Live as GAMES[match_id]
    participant Priv as PRIVATE_SANDBOXES[sbx_id]

    Player->>UI: Enter Hypothetical Mode
    UI->>API: POST /api/sandbox/enter?game_id={match_id}
    API->>Live: Copy board + viewer's orders only (others = default)
    API->>Priv: Store under sbx_id
    API-->>UI: sbx_id GameState
    Player->>UI: Plot multi-power moves & step turns
    UI->>API: POST /api/adjudicate?game_id={sbx_id}
    API->>Priv: Resolve phase, snapshot into the copy's history
    UI->>API: GET /api/history?game_id={sbx_id} (seat holder only)
    Player->>UI: Exit Hypothetical Mode
    UI->>API: POST /api/sandbox/exit?game_id={sbx_id}
    API-->>UI: Untouched Live GameState
```

---

## Sandbox Checkpoints & Saving

- **Checkpoints**: In a sandbox, `POST /api/sandbox/enter` checkpoints `GAMES[id]` and `GAME_HISTORY[id]` in `SANDBOX_CHECKPOINTS` / `SANDBOX_HISTORY_CHECKPOINTS`. Exiting restores the pre-sandbox state and stashes the hypothetical branch in `SANDBOX_BRANCHES[id]` so it can be resumed on the same real turn, and clears when a real turn resolves or a scenario resets.
- **Saving to an account**: Authenticated users save a board to their account via `POST /api/games/save-sandbox` (a draft is promoted in place, anything else is copied), persisting it to Supabase with `is_sandbox = true` so it appears in "My Games" (never in the public lobby). Saving from Multiplayer Hypothetical Mode (the Save icon in the sidebar header) makes a `saved_` copy of the branch whose history is the real match's resolved phases followed by the hypothetical ones (`collect_export_history`).

---

## Sandbox Tools & Step-Forward Simulation

Inside a sandbox or hypothetical branch, players can use these tools:

- **`POST /api/adjudicate`** (on the `sbx_` or sandbox id): Adjudicates the current phase and steps the turn forward.
- **`POST /api/sandbox/rewind`** (on a `sbx_` branch or a solo/saved sandbox): Rewinds to a stepped turn (**Edit from here** in `HistoryLockBar`), restoring its board and orders while truncating later turns.
- **`POST /api/sandbox/clear-foreign`**: Resets all non-selected powers' orders back to defaults. The endpoint and `useSandboxSession.handleClearForeignPreMoves` remain, but no control calls them since the Hypothetical tools moved into the right sidebar.
- **`POST /api/scenario`**: Resets a sandbox (or a live match, creator-only) to a named preset (`standard_1901`, `tactical_blunders_demo`, `spring_retreats_demo`, `winter_adjustments_demo`, `one_turn_from_win`). The new board keeps the match's rules, clock lengths and surrenders: a power that surrendered stays in Civil Disorder.
- **Surrendering a seat**: Ephemeral Hypothetical Mode branches (`sbx_*`) are deleted when the player surrenders, and spectators cannot enter Hypothetical Mode. Saved sandboxes (`saved_*`) belong to the player's account and are kept.

---

## The Hypothetical Sidebar

Every sandbox board (solo, draft or saved) and Multiplayer Hypothetical Mode uses one right sidebar, `components/macro/HypotheticalSidebar.tsx`, laid out like the press suggestion draft (`SuggestionDraftSidebar`):

- **Header**: `Testing <Turn>`. In Hypothetical Mode it adds icon-only **Reset** (`RotateCcw`, resets the `sbx_` branch back to the live match's current turn), **Save** (opens `SaveSandboxModal`), and **Exit** (`LogOut`, restores the real match); a solo or saved sandbox has none of those (Save and Reset live in the top bar's Game Settings).
- **Filters** (`SuggestionDraftFilters`): a full-width unit search, `Nations` chips, and `Units` chips (`Army` / `Fleet`; picking both clears to neither).
- **Units**: every power's unit cards, grouped by nation, with the usual order controls, so no power switching is needed. The map draws every power's orders.
- **Footer**: **Resolve Phase** (`POST /api/adjudicate` on the sandbox or `sbx_` id).
- **Elsewhere**: the left sidebar shows the plain `Diplomatic Standing` list, the top bar shows no turn clock on a sandbox board, and in Hypothetical Mode `TurnChronicle` is tinted green. On a phone the same component fills the pull-up sheet (`variant="sheet"`).

The Hypothetical Mode toggle itself (`btn-toggle-sandbox`, `Eye`) sits in the normal order panel's header beside **Openings**, shown to a seated player of a live match. See [Right sidebar modes](../frontend/sidebar-and-controls.md#right-sidebar-modes).

---

## Board-State Export

From an active multiplayer match, a player copies the board into a sandbox of their own with **Save Sandbox** (`POST /api/games/save-sandbox?game_id=<id>`), which makes a `saved_<8-hex>` sandbox seeded with the match's visible board state and resolved history. From Hypothetical Mode, with the hypothetical moves included, the source is the private `sbx_` copy and the history is the real match's phases followed by the hypothetical ones (`collect_export_history` in [`backend/api/solo_sandbox_helpers.py`](../../backend/api/solo_sandbox_helpers.py)). The server copies the viewer-sanitized `GameState`, so a copy never includes other powers' hidden current-turn orders.

`POST /api/games/solo-sandbox?source_game_id=<id>` exports the same way into a draft `solo_` sandbox, but no control calls it since #569.

---

## Invariants

- **Strict owner isolation**: `saved_sandbox_guard` and `require_saved_sandbox_owner` reject unauthenticated (`401`) or non-owner (`403`) callers trying to read or mutate a `sbx_*` branch or saved sandbox. The history routes check an `sbx_*` id themselves with `require_own_seat`.
- **No order leakage**: Private branches copy only the caller's own orders; foreign orders are always reset to defaults.
- **A new sandbox starts clean**: New Sandbox builds its Spring 1901 board on the server.

---

## Related Docs

- [Secrecy & Authorization](../architecture/secrecy-and-authorization.md)
- [System Overview](../architecture/system-overview.md)
- [State Management & API Sync](../frontend/state-management.md)
