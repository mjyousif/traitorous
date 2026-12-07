# Sandbox & Hypothetical Mode

Traitorous supports both **Solo Sandboxes** (freeform tactical boards, scenario presets, and board-state exports from live games) and **Multiplayer Hypothetical Mode** (an ephemeral private "what-if" copy of a live match where a player can test multi-power moves and step turns forward without affecting the real game).

## Contents

- [Solo Sandbox vs. Multiplayer Hypothetical Mode](#solo-sandbox-vs-multiplayer-hypothetical-mode)
- [Opening a Sandbox](#opening-a-sandbox)
- [Multiplayer Private Branch Lifecycle (`sbx_*`)](#multiplayer-private-branch-lifecycle-sbx_)
- [Solo Sandbox Checkpoints & Saving](#solo-sandbox-checkpoints--saving)
- [Sandbox Tools & Step-Forward Simulation](#sandbox-tools--step-forward-simulation)
- [The Hypothetical Sidebar](#the-hypothetical-sidebar)
- [Board-State Export](#board-state-export)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

---

## Solo Sandbox vs. Multiplayer Hypothetical Mode

| Aspect | Solo / Saved Sandbox | Multiplayer Hypothetical Mode |
| :--- | :--- | :--- |
| **Game ID** | Own ID (e.g. `proto_1901`, draft `solo_<8-hex>`, or saved `saved_<8-hex>` / `solo_<8-hex>`) | Ephemeral `sbx_<8-hex>` in `PRIVATE_SANDBOXES` |
| **Ordering powers** | Every power's units are listed at once in `HypotheticalSidebar`, and every power's pieces and build slots can be picked up on the map (`commandAllPowers`) | Every power's units inside the private branch, from the sidebar and the map; back to the player's own seat on exit |
| **History** | Its own resolved phases | Stepped turns are kept on the `sbx_` copy and readable by the seat holder only; the turn selector shows them under "Hypothetical" above the real match's |
| **Persisted to DB?** | Yes, if saved to an account (`POST /api/games/save-sandbox`) | Never persisted to Supabase; lives only in memory |
| **Real match impact** | Standalone | Zero impact; live match continues independently (including clock & WS updates) |

---

## Opening a Sandbox

- **New Sandbox (lobby)**: signed-in players only. `POST /api/games/new-sandbox` builds a fresh `standard_1901` board on the server (Spring 1901, France active, default orders, no history) and saves it as a `saved_<8-hex>` sandbox owned by the caller, then the app opens it. It never copies the shared default board (`proto_1901`), whose state anyone may have changed on a local server. A guest is asked to sign in first.
- **Open in Local Sandbox (from a game)**: `POST /api/games/solo-sandbox?source_game_id=<id>` makes a draft `solo_<8-hex>` copy of the board as the caller may see it (see [Board-State Export](#board-state-export)).
- **The shared default board (`/?view=sandbox`)**: `proto_1901` has no seats or owner, so anyone may drive it, but only on a developer's machine (`runtime_mode.is_local_dev()`), where the dev sandbox and the E2E scenarios use it. Anywhere else `shared_board_guard` refuses every write naming it with `403`, and it stays a read-only Spring 1901 board.

---

## Multiplayer Private Branch Lifecycle (`sbx_*`)

When a seated player enters Hypothetical Mode from a live multiplayer match ([`backend/api/sandbox.py`](../../backend/api/sandbox.py)):

1. **Enter (`POST /api/sandbox/enter?game_id={match}`)**: `open_private_sandbox()` creates (or resumes, if still on the same live turn) a private copy in `PRIVATE_SANDBOXES` with `PRIVATE_SANDBOX_TURNS` tracking `(season, year, phase)`. All **other** powers are reset to default orders (`create_default_orders`) so the branch never reveals opponents' hidden orders.
2. **Explore**: The player plots moves for any power, or steps turns forward via `POST /api/adjudicate` (**Resolve Phase**) using the `sbx_` game ID. Each step records a history snapshot on the copy, which `GET /api/history?game_id={sbx_id}` serves to the seat holder only (`require_own_seat`). The live match's `PhaseTimer` continues to be tracked via `hypotheticalMatchTimer` in the frontend.
3. **Exit (`POST /api/sandbox/exit?game_id={sbx_id}`)**: Returns the untouched live match `GameState`. The `sbx_` branch remains resumable for the duration of that live turn and is automatically erased by `clear_ephemeral_sandboxes_for()` as soon as the real match adjudicates or rolls back (and evicted on exit or game eviction if the player leaves their seat).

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

## Solo Sandbox Checkpoints & Saving

- **Checkpoints**: In a solo or saved sandbox, `POST /api/sandbox/enter` checkpoints `GAMES[id]` and `GAME_HISTORY[id]` in `SANDBOX_CHECKPOINTS` / `SANDBOX_HISTORY_CHECKPOINTS`. Exiting restores the pre-sandbox state and stashes the hypothetical branch in `SANDBOX_BRANCHES[id]` so it can be resumed on the same real turn, and clears when a real turn resolves or a scenario resets.
- **Saving to an account**: Authenticated users can save a solo sandbox to their account via `POST /api/games/save-sandbox`, persisting it to Supabase with `is_sandbox = true` so it appears in "My Games" (never in the public lobby). Saving from Multiplayer Hypothetical Mode (the Save icon in the sidebar header) makes a `saved_` copy of the branch whose history is the real match's resolved phases followed by the hypothetical ones (`collect_export_history`).

---

## Sandbox Tools & Step-Forward Simulation

Inside a sandbox or hypothetical branch, players can use these tools:

- **`POST /api/adjudicate`** (on the `sbx_` or solo sandbox id): Adjudicates the current phase and steps the turn forward.
- **`POST /api/sandbox/clear-foreign`**: Resets all non-selected powers' orders back to defaults. The endpoint and `useSandboxSession.handleClearForeignPreMoves` remain, but no control calls them since the Hypothetical tools moved into the right sidebar.
- **`POST /api/scenario`**: Resets a sandbox (or a live match, creator-only) to a named preset (`standard_1901`, `tactical_blunders_demo`, `spring_retreats_demo`, `winter_adjustments_demo`, `one_turn_from_win`).

---

## The Hypothetical Sidebar

Every sandbox board (solo, draft or saved) and Multiplayer Hypothetical Mode uses one right sidebar, `components/macro/HypotheticalSidebar.tsx`, laid out like the press suggestion draft (`SuggestionDraftSidebar`):

- **Header**: `Testing <Turn>`. In Hypothetical Mode it adds icon-only **Save** (opens `SaveSandboxModal`) and **Exit** (`LogOut`, restores the real match); a solo or saved sandbox has neither (Save and Reset live in the top bar's Game Settings).
- **Filters** (`SuggestionDraftFilters`): a full-width unit search, `Nations` chips, and `Units` chips (`Army` / `Fleet`; picking both clears to neither).
- **Units**: every power's unit cards, grouped by nation, with the usual order controls, so no power switching is needed. The map draws every power's orders.
- **Footer**: **Resolve Phase** (`POST /api/adjudicate` on the sandbox or `sbx_` id).
- **Elsewhere**: the left sidebar shows the plain `Diplomatic Standing` list, the top bar shows no turn clock on a sandbox board, and in Hypothetical Mode `TurnChronicle` is tinted green. On a phone the same component fills the pull-up sheet (`variant="sheet"`).

The Hypothetical Mode toggle itself (`btn-toggle-sandbox`, `Eye`) sits in the normal order panel's header beside **Openings**, shown to a seated player of a live match. See [Right sidebar modes](../frontend/sidebar-and-controls.md#right-sidebar-modes).

---

## Board-State Export

From an active multiplayer match, a player can launch a standalone **Solo Sandbox** (`solo_<8-hex>`) seeded with the current match's visible board state and history (from a private `sbx_` copy: the real match's phases followed by the hypothetical ones) via `POST /api/games/solo-sandbox?source_game_id=<id>` ([`backend/api/solo_sandbox_helpers.py`](../../backend/api/solo_sandbox_helpers.py)). The server copies the viewer-sanitized `GameState`, so exported boards never include other powers' hidden current-turn orders.

---

## Invariants

- **Strict owner isolation**: `saved_sandbox_guard` and `require_saved_sandbox_owner` reject unauthenticated (`401`) or non-owner (`403`) callers trying to read or mutate a `sbx_*` branch or saved sandbox. The history routes check an `sbx_*` id themselves with `require_own_seat`.
- **No order leakage**: Private branches copy only the caller's own orders; foreign orders are always reset to defaults.
- **A new sandbox starts clean**: New Sandbox builds its board on the server and never copies `proto_1901`, which is read-only outside local development.

---

## Related Docs

- [Secrecy & Authorization](../architecture/secrecy-and-authorization.md)
- [System Overview](../architecture/system-overview.md)
- [State Management & API Sync](../frontend/state-management.md)
