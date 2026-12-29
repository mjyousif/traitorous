# Data Models & Schemas

Traitorous keeps synchronized data contracts between the Python FastAPI backend (Pydantic v2 models in `backend/domain/`) and the TypeScript frontend (`frontend/src/types/`). Each backend module has a TypeScript mirror:

| Backend (`backend/domain/`) | Frontend (`frontend/src/types/`) | Holds |
| :--- | :--- | :--- |
| `board.py`, `orders.py`, `issues.py`, `game_state.py`, `requests.py`, `press.py` | `diplomacy.ts` | The board, orders, validation, game state, lobby, press, admin and request/response DTOs |
| `map_pack.py`, `studio.py` | `mapPack.ts` | The 4-layer Map Pack and the Map Creator Studio |
| `stats.py` | `stats.ts` | One match's Campaign Statistics & War Ledger |
| `global_stats.py` | `globalStats.ts` | The public Statistics page |
| `profile.py`, `search.py` | `diplomacy.ts` | User profiles and global search |
| `game_record.py` | *(none, backend only)* | A finished game's stored stats record |

```mermaid
classDiagram
    direction LR
    class GameState {
      game_id
      season / year / phase
      map_id
      active_power
      state_revision
      board_revision
    }
    class Unit {
      id
      power
      unit_type
      province / coast
      is_dislodged
    }
    class Order {
      unit_id
      order_type
      origin / target
      aux_unit_origin
      is_explicit
      picked_seq
    }
    class ValidationIssue
    class SimulationResult {
      resolutions
      new_units / new_ownership
      next_season / year / phase
      winner
    }
    class OrderResolution
    class UnitMoveOptions
    class PhaseTimer
    class TimerSettings
    class GameRules
    class AdminActionLogEntry
    class MultiplayerGameSummary {
      game_id
      status
      creator_id
      required_powers
      is_private / is_sandbox / is_draft
    }
    class GameParticipant
    class BoardPreview
    class PressMessage {
      sender (real)
      numbers / public_number
    }
    class PressMessageView {
      sender (or null)
      seq (per reader)
    }
    GameState "1" *-- "*" Unit : units
    GameState "1" *-- "*" Order : orders
    GameState "1" *-- "*" ValidationIssue : issues
    GameState "1" o-- "0..1" SimulationResult : preview / admin_resolution
    SimulationResult "1" *-- "*" OrderResolution
    GameState "1" *-- "*" UnitMoveOptions : unit_options (derived)
    GameState "1" o-- "0..1" PhaseTimer : timer
    GameState "1" *-- "1" TimerSettings
    GameState "1" *-- "1" GameRules : rules
    GameState "1" *-- "*" AdminActionLogEntry : admin_log
    MultiplayerGameSummary "1" *-- "*" GameParticipant : participants
    MultiplayerGameSummary "1" o-- "0..1" BoardPreview : board
    PressMessage ..> PressMessageView : security.press.view_of(viewer)
    PressMessage "1" *-- "*" Order : suggested orders
```

`GameState` and `MultiplayerGameSummary` are stored side by side (the game row and its summary); press, statistics records, and map packs live in their own tables and streams (see [Press](#8-press-pressmessage-pressfeed-presspostrequest)):

```mermaid
flowchart LR
    subgraph Live["Live Match (per-viewer masked)"]
        GS["GameState<br/>(orders, units, issues, preview)"]
        SUM["MultiplayerGameSummary<br/>(seats, rules, status, board?)"]
    end
    subgraph Separate["Isolated Streams"]
        PR["PressMessage & Read Cursors<br/>(press_* tables)"]
        REC["GameRecord & GlobalStats<br/>(game_results / game_power_results)"]
        MAP["MapManifest & 4 Layers<br/>(map_packs + private map-assets)"]
    end
    GS -.->|"sync_summary"| SUM
    GS -->|"on game over"| REC
    MAP -.->|"map_id"| GS
    PR -.->|"never in GameState"| GS
```

## Contents

- [Core Identifiers & Enumerations](#core-identifiers--enumerations)
- [Primary Schemas](#primary-schemas)
- [Lobby & Multiplayer Schemas](#lobby--multiplayer-schemas)
- [Map Pack Schemas (`backend/domain/map_pack.py` & `frontend/src/types/mapPack.ts`)](#map-pack-schemas-backenddomainmap_packpy--frontendsrctypesmappackts)
- [Authentication & Identity Schemas](#authentication--identity-schemas)
- [Administrator Schemas](#administrator-schemas)
- [Real-Time WebSocket Synchronization Schemas](#real-time-websocket-synchronization-schemas)
- [Profile & Search Schemas (`backend/domain/profile.py`, `backend/domain/search.py`)](#profile--search-schemas-backenddomainprofilepy-backenddomainsearchpy)
- [Campaign Statistics & War Ledger Schemas (`backend/domain/stats.py`)](#campaign-statistics--war-ledger-schemas-backenddomainstatspy)
- [Global Statistics Schemas (`backend/domain/global_stats.py`)](#global-statistics-schemas-backenddomainglobal_statspy)

---

## Core Identifiers & Enumerations

### `PowerId` (TS: `Power` / `PowerId`)
Open string nation identifier validated in `backend/domain/board.py` (`^[A-Z][A-Z0-9_]{1,31}$`) and aliased as `PowerId` / `Power` (`string`) in `frontend/src/types/diplomacy.ts`. Playable powers, display names, and palettes are declared per Map Pack in `nodes.json` and `style.json` rather than fixed to a closed enum. The default `europe_1901` pack defines the seven classic Great Powers:
- `AUSTRIA`, `ENGLAND`, `FRANCE`, `GERMANY`, `ITALY`, `RUSSIA`, `TURKEY`

### `UnitType`
- `A`: Army (moves strictly via adjacent land/coastal provinces or maritime convoy chains).
- `F`: Fleet (moves along sea zones and designated coastal shorelines).

### `ProvinceType`
- `LAND`: Inaccessible to Fleets (e.g. `PAR`, `BUR`, `MOS`).
- `COAST`: Accessible to both Armies and Fleets. Some coastal provinces have split coasts.
- `SEA`: Accessible only to Fleets (e.g. `NTH`, `MAO`, `ION`).
- `IMPASSABLE`: Neutral un-traversable territory (`SWI` — Switzerland).

### `OrderType`
Supported order commands across all 3 game phases:
- `HOLD`: Unit remains stationary and defends its province (defense strength = 1).
- `MOVE`: Unit attempts to relocate into an adjacent province or via sea convoy.
- `SUPPORT`: Unit bolsters another unit's move or hold action.
- `CONVOY`: Fleet in a sea zone forms a transport bridge for an Army.
- `RETREAT`: Dislodged unit retreats to an adjacent unoccupied, uncontested province.
- `DISBAND`: Disbands a unit (required on retreat failure or SC deficit).
- `BUILD`: Recruits a new Army or Fleet in a vacant home supply center during Winter Adjustments.
- `WAIVE`: Concedes an available build quota during Winter Adjustments.

### `IssueSeverity`
- `error`: An illegal move under official Diplomacy rules. Reverts to `HOLD` on adjudication.
- `warning`: A legal order that causes tactical conflict (e.g., self-bounce, unmatched support, attacking own piece, unassigned unit).
- `info`: Non-blocking advisory notice.

---

## Primary Schemas

### 1. `Unit`
Represents a military piece on the game board.

| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | `string` | Unique identifier (e.g. `"ENG_F_LON"`, `"FRA_A_PAR"`). Format: `{POWER}_{TYPE}_{PROV}`. |
| `power` | `Power` | Owning Great Power. |
| `unit_type` | `UnitType` | `'A'` or `'F'`. |
| `province` | `string` | 3-letter province abbreviation (e.g. `"LON"`, `"STP"`). |
| `coast` | `string?` | Optional coast identifier (`"NC"`, `"SC"`, `"EC"`). |
| `is_dislodged` | `boolean` | Flag set if the unit was defeated in combat and must retreat or disband. Where it may retreat to is in `GameState.retreats`, and who dislodged it is in the phase's `OrderResolution.dislodged_by`. |

---

### 2. `Order`
Represents an instruction issued to a unit.

| Field | Type | Description |
| :--- | :--- | :--- |
| `unit_id` | `string` | ID of the unit receiving this command (or build ID e.g. `"BUILD_FRANCE_PAR"`). |
| `power` | `Power` | Owning Great Power. |
| `unit_type` | `UnitType` | Army or Fleet. |
| `origin` | `string` | Current province of the unit. |
| `origin_coast` | `string?` | Current coast (if fleet on split coast). |
| `order_type` | `OrderType` | `'HOLD'`, `'MOVE'`, `'SUPPORT'`, `'CONVOY'`, `'RETREAT'`, `'DISBAND'`, `'BUILD'`, `'WAIVE'`. |
| `target` | `string?` | Destination province for `MOVE` / `RETREAT` / `BUILD`, or target of supported unit. |
| `target_coast` | `string?` | Specific destination coast for fleet moves (e.g., `"NC"` when moving to `STP`). |
| `aux_unit_origin` | `string?` | Origin province of the external unit being supported or convoyed. |
| `via_convoy` | `boolean` | Flag set when an Army move explicitly requests convoy routing across water. |
| `is_explicit` | `boolean` | True if the player manually assigned or confirmed the order. |

---

### 3. `ValidationIssue`
Diagnostic feedback generated by `engine/validator/`.

| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | `string` | Deterministic issue key (e.g., `"self_bounce_BUR"`). |
| `severity` | `IssueSeverity` | `'error'`, `'warning'`, or `'info'`. |
| `code` | `IssueCode` | Diagnostic enum (e.g., `SELF_BOUNCE`, `UNMATCHED_SUPPORT`, `ILLEGAL_MOVE`, `EXCESS_ADJUSTMENTS`). |
| `title` | `string` | Short human-readable headline. |
| `message` | `string` | Detailed strategic explanation and suggested correction. |
| `unit_ids` | `string[]` | List of unit IDs implicated in this issue. |
| `provinces` | `string[]` | Provinces to highlight on the tactical board. |
| `power` | `Power` | Great Power to whom this issue belongs. |

---

### 4. `OrderResolution`
Tactical outcome computed by `engine/adjudicator/` for each unit.

| Field | Type | Description |
| :--- | :--- | :--- |
| `unit_id` | `string` | ID of the evaluated unit. |
| `origin` | `string` | Origin province. |
| `order_type` | `OrderType` | Evaluated order type. |
| `target` | `string?` | Intended destination. |
| `succeeded` | `boolean` | True if the unit executed its order without bounce, cut, or dislodgement. |
| `bounced` | `boolean` | True if move failed due to standoff or superior resistance. |
| `cut` | `boolean` | True if support was broken by an enemy attack. |
| `dislodged` | `boolean` | True if forced to retreat by a superior attack force. |
| `dislodged_by` | `string?` | Origin province of the unit that dislodged this unit. |
| `attack_strength` | `number` | Calculated attack force (base 1 + valid supports). |
| `defense_strength` | `number` | Calculated hold or defense force (base 1 + valid supports). |
| `reason` | `string` | Explanatory narrative text detailing resolution. |

---

### 5. `GameState`
Complete server snapshot of a game session.

| Field | Type | Description |
| :--- | :--- | :--- |
| `game_id` | `string` | Unique session or match ID (e.g., `"mp_a1b2c3"` or `"saved_3f9a1c2e"`). |
| `season` | `string` | `'Spring'`, `'Fall'`, or `'Winter'`. |
| `year` | `number` | Game year (e.g., `1901`). |
| `phase` | `string` | `'Movement'`, `'Retreats'`, or `'Adjustments'` (`'Admin'` only on a history snapshot that records a board edit). |
| `scenario_id` | `string` | Scenario loaded (`'standard_1901'`, etc.). |
| `map_id` | `string` | Map Pack ID (`DEFAULT_MAP_ID = 'europe_1901'`). Controls topology lookups, adjudication map compilation, and frontend renderer hydration. |
| `active_power` | `Power` | Selected power in a sandbox game. A multiplayer game is shared by all its players, so this does not identify any of them: each client uses its own claimed seat. |
| `units` | `Unit[]` | All military units on the board. |
| `orders` | `Record<string, Order>` | Map of `unit_id` to `Order`. |
| `ownership` | `Record<string, Power>` | Map of province code to owning Power: supply centers, plus land provinces that are not supply centers, claimed by the last power whose unit ended a movement or retreat phase there (map color only, never counted as centers). |
| `finalized_powers` | `Power[]` | Nations that have locked in their orders for the turn. |
| `surrendered_powers`| `Power[]` | Nations operating under Civil Disorder due to concession. |
| `issues` | `ValidationIssue[]` | Active diagnostic errors and warnings. |
| `preview` | `SimulationResult?` | The phase being played, resolved from the viewer's own orders with everyone else holding. Rebuilt per viewer by `sanitize_game_state_for_viewer`, never saved, `null` once there is a winner. A guess, never a resolved phase. |
| `admin_resolution` | `SimulationResult?` | Only on an `"Admin"` history snapshot: the board edit it records. Saved games from before the rename have `last_resolution`, which is read into this on an Admin snapshot and dropped elsewhere. |
| `turn_history` | `string[]` | Historical log of turn outcomes. |
| `builds` | `Record<string, Any>?`| Build quotas and available home SCs during Winter Adjustments. |
| `retreats` | `Record<string, Any>?`| Valid retreat provinces per dislodged unit during Retreats. |
| `timer` | `PhaseTimer?` | The match clock. `null` until the host starts it, in sandboxes, and once the game is over (a win or an agreed draw). |
| `rules` | `GameRules` | The game options the host picked when creating the match (see [`GameRules`](#gamerules)). Fixed for the whole game; a rollback or scenario reset keeps them. |
| `timer_settings` | `TimerSettings` | The match's pace and clock lengths, picked on the new game page and changed by the host: `mode` (`'off'`, `'live'` or `'long'`; default `'live'`), `vote_minutes` (1 to 3 distinct, default `[15, 20, 30]`), `movement_minutes` (a long-term game's Orders, default 3 days), `retreat_minutes` and `adjustment_minutes` (default 5 each) and `vote_window_seconds` (default 60). A save from before #436 with `fixed_phase_minutes` loads it into both phase lengths. They apply from the next vote or phase and survive a rollback and a scenario reset. In TypeScript they live in `types/turnClock.ts`, re-exported from `diplomacy.ts`. |
| `winner` | `Power?` | Set once a power has won. The clock stays on the deciding phase and no further turns resolve. |
| `admin_log` | `AdminActionLogEntry[]` | Host actions players must acknowledge (see [Administrator Schemas](#administrator-schemas)). Sent through `sanitize_admin_log`, which strips other players' ids from `acknowledged_by` and clears `actor_id`. |
| `state_revision` | `number` | Bumped on every authoritative change; the client ignores a response older than what it has (`isStaleServerState`). See [Optimistic Concurrency](consistency-and-persistence.md#optimistic-concurrency-state_revision--board_revision). |
| `board_revision` | `number` | Bumped only when the board or turn changes (adjudication, board edit, set-turn, rollback, scenario load). `POST /api/admin/board-edit` sends it back as `expected_revision`. |
| `end_year_reached` | `boolean` | The game ended because `rules.end_year` ran out, not by an outright win or an agreed draw. |
| `draw_powers` | `Power[]` | Set once the game ends in a draw, agreed or tied at the end year: the powers sharing it (`winner` stays `null`). Like a win, the game is then over (`is_game_over`). Empty otherwise. |
| `draw_proposal` | `DrawProposal?` | The draw on the table: `{ proposer, powers, accepted, season, year, phase }`. Public. It holds for the turn it names and is cleared when that phase resolves, a member declines, leaves or surrenders, or the draw is agreed. |
| `unit_losses` | `UnitLoss[]` | Units lost without their player ordering a disband when the last phase resolved: `{ power, unit_type, province, season, year, phase, reason }`, with `reason` one of `no_retreat`, `retreat_failed`, `no_order`, `winter`. Public, since the resolved turn already shows it. Replaced when the next phase resolves and cleared by set-turn. |
| `unit_options` | `Record<string, UnitMoveOptions>` | Server-computed move, convoy and support options per unit ID (`direct_moves`, `active_convoys`, `potential_convoys`, `own_fleet_convoys`, `convoyable_armies`, `convoy_targets`, `valid_supports`). Rebuilt on every refresh, on load, and from masked orders in `sanitize_game_state_for_viewer`; excluded from Supabase persistence (`DERIVED_STATE_FIELDS`). |

### 5a. `SimulationResult` and `UnitMoveOptions`

`SimulationResult` (`backend/domain/orders.py`) is one phase resolved: `GameState.preview`, an Admin snapshot's `admin_resolution`, and a `TurnRecord`'s `resolution` all use it.

| Field | Type | Description |
| :--- | :--- | :--- |
| `resolutions` | `Record<string, OrderResolution>` | Per unit id, how its order resolved. |
| `summary` | `string[]` | Human-readable lines describing the outcome. |
| `new_units` | `Unit[]` | The board after the phase. |
| `new_ownership` | `Record<string, Power>` | Ownership after the phase. |
| `next_season`, `next_year`, `next_phase` | `string?`, `number?`, `string?` | The phase the game moves to. |
| `builds`, `retreats` | `Record<string, Any>?` | Build quotas or retreat options for the next phase. |
| `winner` | `Power?` | Set when this phase decides the game. |

`UnitMoveOptions` (`backend/domain/game_state.py`, built by `engine/reachability/`) is what one unit may do this phase, so the client never works out legality itself:

| Field | Type | Description |
| :--- | :--- | :--- |
| `direct_moves` | `string[]` | Adjacent provinces (with coast suffix for fleets on split coasts). |
| `active_convoys` | `string[]` | Destinations reachable through fleets already ordered to convoy this army. |
| `potential_convoys` | `string[]` | Destinations reachable if fleets on the board convoyed it. |
| `own_fleet_convoys` | `string[]` | The subset of `potential_convoys` that the unit's own power's fleets can carry. |
| `convoyable_armies` | `ConvoyReach?` | For a fleet: the armies it could convoy, `{ direct, chained }` (alone, or as part of a chain). |
| `convoy_targets` | `Record<string, ConvoyReach>` | For a fleet: per army, where it can carry it. |
| `valid_supports` | `SupportOption[]` | Units this unit can support: `{ unit_id, province, hold, moves }` (whether it can support a hold, and to which provinces it can support a move). |

`ProvinceInfo` (`backend/domain/board.py`) is one province of the map's topology: `{ id, name, type, is_supply_center, home_power, coasts, army_adj, fleet_adj }`, where `fleet_adj` is keyed by coast (`""` for a single-coast province). `GameBootstrapResponse` (`{ state, provinces, summary }`) sends the whole table with a game.

### 6. `PhaseTimer`
The clock of a live multiplayer match. Times are absolute, so it survives a restart. The rules are in `backend/engine/phase_timer.py`.

| Field | Type | Description |
| :--- | :--- | :--- |
| `stage` | `TimerStage` | `'voting'`, `'running'`, or `'paused'`. |
| `deadline` | `number?` | Unix time the vote or phase ends. `null` while paused. Clients count down from `remaining_seconds` instead. |
| `minutes` | `number?` | Length the running phase was given. |
| `players` | `Power[]` | Who votes, readies up and extends: seated, not surrendered, still in the game. |
| `votes` | `Record<Power, TimerChoice>` | Votes cast, where `TimerChoice` is one of `vote_minutes` as a string (`'15'`) or `'pause'`. |
| `vote_minutes` | `number[]` | The lengths this vote offers, copied from `timer_settings` when it opened. |
| `host_paused` | `boolean` | Paused by the host: players cannot ready up out of it, only the host resumes. |
| `extend_requests` | `Power[]` | Who has asked for more time (5 min live, a day long-term) since it was last added. |
| `pause_requests` | `Power[]` | Who has asked to pause a long-term game's running clock. |
| `ready_powers` | `Power[]` | Who has readied up in a paused game. |
| `seconds_left` | `number?` | What a paused clock had left. A long-term game gets it back when it resumes. |
| `remaining_seconds` | `number?` | Computed when sent: time left, so that a wrong device clock cannot matter. |
| `extensions_needed` | `number` | Computed: 5 of 7, scaled up to `ceil(5n/7)` for `n` players. |

### 7. `TurnHistoryEntry` and `TurnRecord`
The turn selector's data, from `GET /api/history` and `GET /api/history/{index}`. Both live in `backend/domain/game_state.py` and `frontend/src/types/diplomacy.ts`.

`TurnHistoryEntry` names one resolved phase:

| Field | Type | Description |
| :--- | :--- | :--- |
| `index` | `number` | Position in the game's history, oldest first. A rollback can remove trailing turns, so the client finds a turn again by season, year and phase. |
| `season` | `string` | `'Spring'`, `'Fall'`, or `'Winter'`. |
| `year` | `number` | Game year. |
| `phase` | `string` | `'Movement'`, `'Retreats'`, or `'Adjustments'`. |

`TurnRecord` extends it with the phase as it began. Its orders are public, since the phase has resolved, so it holds every power's:

| Field | Type | Description |
| :--- | :--- | :--- |
| `units` | `Unit[]` | The board before the phase resolved. |
| `orders` | `Record<string, Order>` | Every power's orders for the phase. |
| `ownership` | `Record<string, Power>` | Supply center owners before the phase resolved. |
| `builds` | `Record<string, Any>?` | Build quotas, for an Adjustments phase. |
| `retreats` | `Record<string, Any>?` | Retreat options, for a Retreats phase. |
| `resolution` | `SimulationResult` | How each order resolved (succeeded, bounced, cut, dislodged). |

### 8. Press: `PressMessage`, `PressFeed`, `PressPostRequest`
The chat of a multiplayer match, in `backend/domain/press.py` and `frontend/src/types/diplomacy.ts`. The server stores `PressMessage` with the real author and never sends it. What a client receives is `PressMessageView` (named `PressMessage` in TypeScript), made for one viewer by `security.press.view_of`:

| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | `string` | Unique id. |
| `seq` | `number` | The message's place among the messages this player may read (1, 2, 3…), so a client can ask for what it has not seen (`?after=`). The server keeps the game-wide `seq` and each reader's number (`PressMessage.numbers`) to itself. |
| `sender` | `Power?` | The author. `null` while an anonymous author is hidden from this viewer. |
| `anonymous` | `boolean` | Sent unsigned. |
| `recipients` | `Power[]` | Empty for the public box. Otherwise the powers it was sent to, never the sender. While an anonymous author is hidden from this viewer, the whole thread instead, author included, since the real list leaves out exactly the author. |
| `body` | `string` | Up to 1000 characters. |
| `sent_at` | `string` | ISO time. |
| `season`, `year`, `phase` | | The turn it was sent in. |
| `orders` | `Order[]` | Suggested orders for the current phase (`Movement`, `Retreats`, or `Adjustments`). Empty for a plain message. Allowed in public press (signed or anonymous, any power), signed private threads (sender + recipients), or 1-to-1 anonymous backchannels (recipient only). |
| `reply_to_id` | `string?` | The earlier message this one answers, set when a player edits a received suggestion and sends it back. The server accepts it only if every reader of the new message can read the referenced one (`422` otherwise), so a reply link never points at a message a reader cannot see. The client draws it as a link that scrolls to the original. |
| `waiting_room` | `boolean` | Sent in the match's waiting room, before Start. Kept after Start, when the message is public press (the client draws it under a *Waiting room* divider). |
| `seat_since` | `string?` | For a waiting-room message, the sender seat's `GameParticipant.joined_at` when it was sent, so a client names the author only while the same player holds the seat (*former player* otherwise). `null` in an anonymous copy and for other messages. No account id is kept. |

`PressFeed` (`GET /api/press`) is `{ power, messages, last_read }`: the seat it was read as (`null` for a spectator, whose feed is the public box alone, numbered by the stored `PressMessage.public_number`), the messages oldest first, and the seat's server-side read cursors per conversation (`{}` for a spectator). `PressPostRequest` is `{ power, recipients, anonymous, body, orders?, reply_to_id? }`. `PressReadRequest` (`POST /api/press/read`) is `{ power, channel, seq }` and its `PressReadResponse` is `{ power, last_read }`. `OrderSubmissionRequest` (`POST /api/orders/batch`) is `{ power, orders, turn? }`. `WebSocketPressUpdate` is `{ type: 'press', game_id, power, messages }`, and `WebSocketPressReadUpdate` (`{ type: 'press_read', game_id, power, last_read }`) moves the read marks on the seat's other tabs and devices.

The stored `PressMessage` adds what never leaves the server: the real `sender`, the game-wide `seq`, each reader's number (`numbers: Record<Power, number>`) and the public-box number (`public_number`).

Press is not part of `GameState`. See [Press in the API reference](../backend/api-reference.md#detailed-specifications-press).

---

## Lobby & Multiplayer Schemas

### `GameRules`
The game options a host picks on the new game page (`backend/domain/game_rules.py`, `frontend/src/types/newGame.ts`). Every field defaults to how games played before the option existed, so a save without `rules`, or without one of its fields, loads as a classic game. Unknown fields are ignored on read.

```typescript
type PressRule = 'full' | 'public' | 'none' | 'quiet';
type StartUnlock = 'two_players' | 'full';
type Assignment = 'choose' | 'random';
type StartingForces = 'standard' | 'choose';

interface GameRules {
  start_unlock: StartUnlock; // when the host's Start unlocks in the waiting room: two seated players, or every country seated
  press: PressRule;          // full: public box and private threads; public: the public box only; none: no press until the game is over; quiet: full, but closed in Retreats and Adjustments
  inactive_powers: Power[];  // countries left out: no units, neutral home centers, no seat (#551); [] plays every country
  assignment: Assignment;    // random: players sign up to a pool and Start draws the countries (#318); start_unlock is then full
  starting_forces: StartingForces; // choose: a Setup turn (Winter before the start year, Adjustments) on an empty board, where players build their own starting units (#293)
  end_year: number | null;   // the last year played: after its Fall turn and retreats the most centers win, and a tie is a shared draw; null plays until someone wins
}
```

Stored in `GameState.rules` (the game's JSON) and in the `multiplayer_games.rules` column (a JSON object, `{}` for an older row), which the lobby reads into `MultiplayerGameSummary.rules`. See [New Game Page & Game Options](../features/new-game.md).

### `MultiplayerGameSummary`
Summarizes an open lobby, active game, or saved sandbox in the match browser.

```typescript
interface MultiplayerGameSummary {
  game_id: string;
  name: string;
  map_id: string;              // Map Pack ID (defaults to 'europe_1901')
  status: MatchStatus;         // 'pregame' (the waiting room) | 'waiting' | 'active' | 'completed'
  winner?: Power | null;
  draw_powers?: Power[];       // The powers sharing an agreed draw (column multiplayer_games.draw_powers)
  completed_at?: string | null;
  season: string;
  year: number;
  phase: string;
  created_by?: string;
  creator_id?: string | null;
  created_at: string;
  last_moved_at?: string | null; // when a phase last resolved; null until one does
  participants: Record<string, GameParticipant>;
  finalized_powers: Power[];
  required_powers?: Power[];   // Powers that must act this phase (column multiplayer_games.required_powers)
  surrendered_powers?: Power[];
  surrendered_participants?: GameParticipant[];
  is_sandbox: boolean;
  is_draft?: boolean;
  is_private?: boolean;
  has_passcode?: boolean;
  board?: BoardPreview | null; // only on GET /api/games/mine; null on every other response
  deadline?: number | null;    // Unix time the running phase clock ends; null otherwise
  rules?: GameRules;           // The match's game options (column multiplayer_games.rules)
  host_power?: Power | null;   // The host's seat, filled in per viewer; null when the host holds none
  viewer_banned?: boolean;     // True when the current viewer has an active ban in this match
  max_players?: number | null; // Countries the match plays with, filled in when served (not stored)
}

interface BoardPreview {
  ownership: Record<string, Power>; // province id -> who the map draws it for (see note)
  units: PreviewUnit[];             // units still on the board; dislodged ones are left out
}

interface PreviewUnit {
  power: Power;
  unit_type: UnitType;
  province: string;
  coast?: string | null;
}
```

*Note on `board`*: `sync_summary` copies the board from the loaded `GameState` each time the summary is brought up to date, so the homepage can draw a small map of a player's own games without opening them. It holds ownership and unit positions only: no orders, retreats or builds. Its `ownership` is `displayed_owners(GameState.ownership, topology=...)` (`engine/adjudicator/territory.py`): the game's ownership plus the home power of each land province that is not a supply center and that nobody has claimed yet, which is how the board colors them. A country the match leaves out (`rules.inactive_powers`) gets no home land, so `sync_summary` and the lobby row decoder pass the rules' `inactive_powers` too (#750). It is for drawing only; count supply centers by filtering to supply centers. `sanitize_summary_for_viewer` drops it unless `keep_board=True`, which only `GET /api/games/mine` passes. A game saved before this field existed has `board: null` until it is next loaded.

*Note on `is_draft`*: Draft `solo_` sandboxes created by `POST /api/games/solo-sandbox` (which Studio playtest uses; the lobby no longer does) set `is_draft: true`. Draft sandboxes are hidden from public lobby listings and `/ws/lobby` WebSocket feeds to preserve player isolation, and can be promoted to permanent saved sandboxes (`is_draft: false`) via `POST /api/games/save-sandbox`.

*Note on `status`*: a new match is `pregame` until its host presses Start (see [the waiting room](../features/new-game.md#waiting-room)); `waiting` is a started match with one player left or a legacy row. The name is not `lobby` because older migrations, re-applied on every deploy, rewrite that value to `waiting`. `MatchStatus` lives in `frontend/src/types/lobby.ts` with the lobby row types.

*Note on `host_power`, `bans`, and `viewer_banned`*: `sanitize_summary_for_viewer` sets `host_power` to the seat held by the creator's account (so a client can mark the host without the creator's id), always empties `bans` to `[]` (since its records hold account ids), and sets `viewer_banned` only for the banned viewer.

*Note on `last_moved_at`*: `execute_adjudication` sets it each time a phase resolves. It is persisted in the top-level `multiplayer_games.last_moved_at` column (included in `LOBBY_COLUMNS`).

*Note on `created_by` and `PROFILE_NAMES`*: `created_by` is never persisted to Supabase (`save_game_to_db` writes no such column) and never stores an email address. On read and viewer sanitization, `resolve_host_name` / `resolve_participant_name` (`backend/storage/profiles.py`) resolve registered UUID users strictly from `PROFILE_NAMES[user_id]` (`public.profiles`), defaulting to `"Envoy"` when missing (or `"Unknown host"` when no `creator_id` is recorded). Email local-parts are never extracted.

### `LobbyGameRow` and `LobbyBrowsePage`
One public match in `GET /api/games/browse`, and a page of them. A row names players by display name only, never by email or user id.

```typescript
interface LobbyGameRow {
  game_id: string;
  name: string;
  map_id: string;
  status: MatchStatus;
  season: string;
  year: number;
  phase: string;
  host_name: string;
  created_at: string;
  last_moved_at: string; // created_at until a phase has resolved
  claimed_powers: Power[];
  open_powers: Power[];
  draw_pending?: boolean; // a waiting room whose countries are drawn at Start: its seats are places in a pool
}

interface LobbyBrowsePage {
  games: LobbyGameRow[];
  total: number;
  page: number;
  page_size: number;
}
```

### `GameParticipant`
Represents an enrolled player commanding a nation in a multiplayer match.

```typescript
interface GameParticipant {
  user_id: string;
  display_name: string;
  power: Power;
  joined_at: string;
  surrendered?: boolean;
  surrendered_at?: string | null;
  ban_lifted_at?: string | null;
  game_over_seen_at?: string | null;
  hidden_at?: string | null; // set when the player leaves a finished game (#527)
}
```

A finished game keeps a deleted account's seat with `user_id: "deleted-account"` (`DELETED_ACCOUNT_ID` in `backend/domain/ids.py`) and `display_name: "Former envoy"`. It names no account and nobody can hold it; in `game_participants` that row has `user_id` and `guest_id` both null (see [Account Deletion](../features/account-deletion.md)).

### Request Models:
Identity comes from the verified token. The `user_id` / `display_name` fields on the seat requests are read only for a guest without an account (`current_user.user_id if current_user else req.user_id`), and a signed-in caller who names another `user_id` is refused.

- `CreateGameRequest`: `{ name, creator_power?, map_id?, user_id, display_name?, is_private?, passcode?, rules?, clock? }` (`map_id` defaults to `'europe_1901'`, `rules` to a classic game; `name` at most 80 characters, `passcode` 64). The TypeScript copy lives in `types/newGame.ts`.
- `JoinGameRequest`: `{ power?, user_id, display_name?, passcode? }` (`power` is required unless the game's countries are drawn, where the server picks the pool place and ignores it). `creator_power` is optional: without it the host starts with no seat, and in a draw it is ignored.
- `ReleaseSeatRequest` / `HideGameRequest`: `{ user_id?, power? }`
- `SurrenderRequest`: `{ power, user_id? }`
- `LiftSurrenderBanRequest`: `{ user_id }`
- `DrawProposeRequest`: `{ power, powers? }` (the caller's seat; the draw is shared by every power still in the game, and `powers`, if sent, must name all the others)
- `DrawResponseRequest`: `{ power }` (accept or decline for the caller's seat)
- `SaveSandboxRequest`: `{ name, user_id, display_name? }`
- `NewSandboxRequest`: `{ name?, display_name? }` (the lobby's New Sandbox; the owner is the token's user)
- `SingleOrderUpdateRequest`: `{ order, active_power?, turn? }`
- `FinalizeRequest`: `{ power, force?, turn? }`
- `TimerVoteRequest`: `{ power, choice: TimerChoice }`
- `TimerToggleRequest`: `{ power, active?: boolean }`
- `TimerDeadlineRequest`: exactly one of `{ seconds_left }`, `{ adjust_seconds }` or `{ deadline }` (host only; `allow_inf_nan=False` rejects `NaN`/`Infinity` with `422`)
- `TimerSettings`: `{ mode, vote_minutes, movement_minutes, retreat_minutes, adjustment_minutes, vote_window_seconds }` (host only, `PUT /api/admin/timer/settings?game_id=`; also `CreateGameRequest.clock`)
- `ScenarioRequest`: `{ scenario_id, active_power?, map_id? }`
- `SeedScenarioRequest`: `{ scenario_id, game_id?, active_power?, map_id? }`
- `SetPowerRequest`: `{ power }` (pick the active power in a sandbox)
- `UpdateProfileRequest`: `{ display_name }`, answered by `UpdateProfileResponse` `{ status, display_name, updated_games }`
- `UpdatePortraitRequest`: `{ portrait_id }`, answered by `UpdatePortraitResponse` `{ status, avatar_url }`
- `GET`/`PUT /api/notifications/settings` answer `NotificationSettingsResponse` `{ email_on_adjudication, delivery_enabled }`; `PUT` takes `UpdateNotificationSettingsRequest` `{ email_on_adjudication }` (`NotificationSettings` in `frontend/src/lib/notificationSettings.ts`)
- `DELETE /api/account` takes no body (the account is the token's) and answers `DeleteAccountResponse` `{ status, vacated_games, detached_games, deleted_games }` (`DeleteAccountResponse` in `frontend/src/lib/accountDeletion.ts`)

### Response Models:
- `GameBootstrapResponse`: `{ state, provinces, summary }`, what loading, creating or joining a game returns: the viewer's masked `GameState`, the map's `ProvinceInfo` table and the game's summary.
- `FinalizeResponse`: `{ finalized, requires_confirmation, issues, state }`. With blocking warnings and no `force`, `finalized` is false and `requires_confirmation` true, so the client can show the sanity check.

---

## Map Pack Schemas (`backend/domain/map_pack.py` & `frontend/src/types/mapPack.ts`)

Map Pack files under `maps/<map_id>/` and `/api/maps/*` responses share camelCase JSON models validated on the backend via Pydantic (`_CamelModel`) and typed on the frontend:

- **`MapManifest`**: `{ schemaVersion, id, version, name, viewBox: { x, y, width, height }, victoryCenters, startSeason, startYear, layers: { nodes, geometry, style, openings?, art: { defs?, background?, overlay?, foreground? } }, skins?: MapSkinDef[], defaultSkin? }`
- **`MapSkinDef`** (a map look, see [Map Looks](../features/map-looks.md)): `{ id, name, art?: { defs?, background?, overlay?, foreground? }, style?: { theme?, typography? } }`; `style` is a partial patch over `style.json`. `defaultSkin` is the look a player sees until they pick one (`DisplayPrefs.mapLook`). On the client a `LoadedMapPack` records the look it was built with in `activeSkin`.
- **Style options for looks** (`style.json`): `MapThemeDef.arrows?: ArrowStyleDef` (`{ widthScale, wobble, halo, opacity, supportDasharray? }`), `MapThemeDef.territoryWash?: TerritoryWashDef` (`{ width, opacity }`), `MapThemeDef.countryTones?: CountryTonesDef` (`land?`, `edge?` and `arrow?`, each a `ToneDef` of `{ lightness, keep, chroma }`), `NameTypographyDef.fontFamily?`, `color?`, `haloColor?` and `haloWidth?`, and `PowerStyleDef.pattern?: HatchPatternDef` (`{ kind: "hatch", angle, spacing, width, color?, opacity }`); see [Style Options for Map Looks](../frontend/map-renderer.md#style-options-for-map-looks).
- **`NodeLayer`**: `{ powers: PowerIdentity[], provinces: Record<string, ProvinceNodeDef>, startingUnits: StartingUnitDef[] }`
- **`GeometryLayer`**: `{ provinces: Record<string, { path, hitPath?, coastPaths? }>, impassableShapes: ImpassableShapeDef[], crop?: MapCropDef }`. **`MapCropDef`** (`MapCropSource` on the client) is `{ bbox: { minLon, minLat, maxLon, maxLat }, resolution: "110m" | "50m" | "10m", maxVertices, layers }`, the region a Studio map was cropped from; the game never reads it (see [What a Saved Map Keeps](map-studio-world-crop.md#6-what-a-saved-map-keeps))
- **`StyleLayer`**: `{ theme: MapThemeDef, typography: Record<ProvinceType, NameTypographyDef>, powers: Record<PowerId, PowerStyleDef>, provinces: Record<string, ProvinceStyleDef>, coastTags?: CoastTagDef[] }`
- **`FlagDesignDef`** (`PowerStyleDef.flagDesign`): `{ pattern, primaryColor, secondaryColor, tertiaryColor, emblem, emblemColor }`, a flag picked in Studio's designer. The colors must be `#rrggbb`, because the client writes them into SVG. It is drawn in place of `flag` when both are set.
- **`OpeningsLayer`**: `{ openings: OpeningDef[] }`
- **`MapLayerRefs`** (`manifest.layers`): `{ nodes, geometry, style, openings?, art: MapArtLayers }`, file names inside the pack. `MapArtLayers` is `{ defs?, background?, overlay?, foreground? }`, each an **`ArtLayerRef`**: `{ kind: "svg" | "image", asset, offsetX, offsetY, scale, opacity, blendMode? }`.

### Map Creator Studio (`backend/domain/studio.py`)

Used by `/api/studio/maps/*` ([API reference](../backend/api-reference.md#map-creator-studio-apistudiomaps)), camelCase like the pack files:

- **`StudioMapBundle`**: all four layers in one body `{ manifest, nodes, geometry, style, openings? }`. A bundle carries no `skins`. **`StudioMapDetailResponse`** adds `meta: MapPackMeta` (`{ authorId, isPublic, isBundled, updatedAt, rulesLocked }`). `rulesLocked` is populated only for the map's owner when at least one `PUBLIC`/`PRIVATE` match references it.
- **`StudioMapSummary`**: one row of the Studio list `{ id, name, version, authorId, isPublic, isBundled, powerCount, scCount, provinceCount, victoryCenters, startSeason, startYear, updatedAt, rulesLocked }`; **`StudioMapListResponse`** is `{ myMaps, templates }`.
- **`MapValidationReport`** (`services/map_validator.py`): `{ valid, errors, warnings, stats }`, each issue a **`MapValidationIssue`** `{ code, severity, message, provinceId?, powerId? }` and `stats` a **`MapValidationStats`** (province counts by type, supply centers, powers, units, victory centers). **`StudioPublishResponse`** is `{ summary, report }`.

See [Authoring, Validating & Seeding Custom Map Packs](../guides/custom-maps.md) for field constraints and validation rules.

---

## Authentication & Identity Schemas

### `AuthUser`
Represents an authenticated Supabase user whose token signature has been cryptographically validated:

```typescript
interface AuthUser {
  id: string;
  user_id?: string;
  email: string | null; // null for a user with no email, never a placeholder
  displayName: string;
  fullName?: string;
  isLocalDemo?: boolean;
  needsUsernameSetup?: boolean; // no public username chosen yet
}
```

Backend (`backend/domain/requests.py`, returned by `security/auth.py`):
```python
class AuthUser(BaseModel):
    user_id: str
    is_authenticated: bool = True
```

### `DisplayPrefs`
A player's own map display choice. It's frontend only, so it has no counterpart in `backend/domain/`. It's stored in this browser's `localStorage` only, and is defined in `frontend/src/utils/displayPrefs.ts`:

```typescript
type Theme = 'default' | 'aero' | '1901';
type PieceStyle = 'compact';
type UnitMark = 'icons' | 'vehicles' | 'letters';
type UiSpacing = 'compact' | 'normal';
type TerritoryNames = 'full' | 'abbreviated';
type OrderButtons = 'symbols' | 'letters';
type StandingsSort = 'score' | 'default';
type CameraPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'hidden';
type SoundEvent = 'dm' | 'public' | 'anon' | 'turn' | 'vote' | 'admin';
type SoundWhen = 'always' | 'background';

interface DisplayPrefs {
  theme: Theme;                 // interface theme package; never changes the map
  mapLook: string | null;       // map look picked, by its id; null: each map's default
  pieceStyle: PieceStyle;       // Default theme piece style ('compact')
  unitMark: UnitMark;
  themeUnitMark: 'theme' | UnitMark; // marks on a theme's own pieces ('theme': the theme's own)
  unitSize: number;             // map piece size, percent (75-200, step 5, default 155)
  uiSpacing: UiSpacing;
  territoryNames: TerritoryNames;
  orderButtons: OrderButtons;   // compact order rows: icons or H/M/S/C letters
  cameraPosition: CameraPosition;
  smoothZoom: boolean;          // zoom buttons and Fit Map ease between zoom levels (default true)
  standingsSort: StandingsSort; // Diplomatic Standing order
  soundNotifications: boolean;  // master sound switch
  soundEvents: Record<SoundEvent, boolean>;
  soundWhen: SoundWhen;
}
```

Every value read back goes through `sanitizeDisplayPrefs`, which replaces anything unknown with the default.

---

## Administrator Schemas

Used by the match creator to arbitrate games and perform scenario testing. In multiplayer games, all mutating admin actions require cryptographic Supabase JWT verification (`Authorization: Bearer <token>`):

- `AdminStatusResponse`: `{ is_creator, can_rollback, history_count, history_entries, creator_id }`
- `AdminRollbackRequest`: `{ snapshot_index? }` *(Identity verified via JWT Bearer token)*
- `AdminSetTurnRequest`: `{ season, year, phase }` *(Identity verified via JWT Bearer token)*
- `AdminBatchBoardEditRequest` (`POST /api/admin/board-edit`): `{ expected_revision, expected_season, expected_year, expected_phase, units, ownership, orders? }`. The `expected_*` fields are checked against `board_revision` and the live turn (`409` on mismatch).
- `AdminAcknowledgeRequest`: `{ entry_ids?, power? }`. The acknowledger is the token's own user (a guest may name only a seat claimed without an account).
- `AdminActionLogEntry` (in `GameState.admin_log`): `{ id, timestamp, actor_id, actor, season, year, phase, summary_lines, acknowledged_by }`. `actor` is resolved from `actor_id` through `storage.profiles` when sent, `actor_id` is cleared on outgoing copies, and `acknowledged_by` keeps only the viewer's own id and nameless tokens (a seat, `guest`).


---

## Real-Time WebSocket Synchronization Schemas

### `WebSocketGameUpdate`
Broadcast to connected clients on `/ws/games/{game_id}` whenever orders, finalizations, phase advancements, or player roster changes occur.

```typescript
interface WebSocketGameUpdate {
  type: 'game_update';
  game_id: string;
  state: GameState;
  summary: MultiplayerGameSummary | null;
}
```

### Other game-socket messages
- `WebSocketPressUpdate` and `WebSocketPressReadUpdate` (see [Press](#8-press-pressmessage-pressfeed-presspostrequest)) go only to sockets of the seat they concern.
- `{ type: 'pong' }` answers a client `ping` keep-alive.

The union of everything a client may receive is `WebSocketMessage` in `types/diplomacy.ts`.

### `WebSocketLobbyUpdate`
Broadcast to connected clients on `/ws/lobby` whenever a game is created, updated, joined, vacated, or its status changes. It lists public matches only.

```typescript
interface WebSocketLobbyUpdate {
  type: 'lobby_update';
  games: MultiplayerGameSummary[];
}
```

---

## Profile & Search Schemas (`backend/domain/profile.py`, `backend/domain/search.py`)

Returned by `GET /api/users/{username|me}/profile`, `/games`, `/stats`, and `GET /api/search` ([Search & Profiles](../features/search-and-profiles.md)). Users are named by username and display name only, never by email or user id.

- `UserProfileResponse`: `{ username, display_name, avatar_url, joined_at, is_self }`.
- `UserGamesResponse`: `{ shared_games: SharedGameEntry[], historical_games: HistoricalGamesPage }`.
- `CareerStats`: `{ games_played, solos, draws, win_rate, survived_games, survival_rate, units_created, units_destroyed, foreign_supports_given, foreign_supports_received, favorite_nation, favorite_nation_games }`, read from stored game records.
- `SharedGameEntry`: a game the viewer and the profile's owner both sit in `{ game_id, name, status, season, year, phase, is_private, viewer_power, target_power, winner, outcome, created_at, completed_at }`.
- `HistoricalGameEntry`: one finished game `{ game_id, name, map_name, power, final_sc_count, result, winner, season, year, completed_at, created_at }`, `result` one of `Solo`, `Draw`, `Survived`, `Eliminated`, `Surrendered`. `HistoricalGamesPage` is `{ items, total, page, page_size }`.
- `GlobalSearchResponse`: `{ query, games: SearchGameHit[], users: SearchUserHit[], maps: SearchMapHit[] }`.
- `SearchGameHit`: `{ game_id, name, map_id, map_name, status, season, year, phase, player_count, max_players, is_private, has_passcode, is_participant, my_power, open_powers, action ("open" | "join" | "spectate"), winner }`. A private game is listed only to its players or for an exact invite code.
- `SearchUserHit`: `{ username, display_name, avatar_url, shared_games_count, is_self }`; `SearchMapHit`: `{ map_id, name, creator, supply_center_count }`.

---

## Campaign Statistics & War Ledger Schemas (`backend/domain/stats.py`)

Returned by `GET /api/history/stats` and rendered inside `GameOverModal` (`components/stats/`):

- `PowerStats`: Per-power ledger (`power`, `player_name`, `is_eliminated`, `is_surrendered`, `current_scs`, `peak_scs`, `scs_captured`, `scs_lost`, `units_built`, `armies_built`, `fleets_built`, `units_disbanded`, `units_destroyed`, `enemies_dislodged`, `builds_waived`, `foreign_supports_given`, `foreign_supports_effective`, `foreign_supports_received`, `foreign_convoys`, `convoys_executed`, `supports_cut`, `moves_succeeded`, `moves_bounced`, `move_success_rate`, `self_bounces`, `press_messages_sent`).
- `SCTimelinePoint`: Checkpoint `{ label, season, year, counts: Record<Power, number> }`.
- `CampaignAward`: End-of-campaign superlative `{ id, title, subtitle, power, value, count }`.
- `OpeningPlayed`: A power's first-turn orders and the book openings they follow `{ orders: string[], names: string[] }` (`names` empty = off-book; `orders` empty = no order given).
- `ProvinceHeat`: How fought-over a province was `{ province, bounces, captures, dislodgements }`.
- `CampaignStatsResponse`: Top-level payload `{ game_id, turns_resolved, powers, sc_timeline, support_matrix, attack_matrix, awards, openings, hot_provinces }`. `openings` (`Record<Power, OpeningPlayed>`) is empty when the history has no first turn; `hot_provinces` holds up to 8 rows. Both are optional in `types/stats.ts`, since the board-only placeholder shown while the ledger loads has neither.

### Finished-game stats record (`backend/domain/game_record.py`)

Backend only (no TypeScript mirror): written to `public.game_results` / `public.game_power_results` when a multiplayer match is won, and never sent to a client as is.

- `GameRecord`: `{ record_version, room_code, map_id, is_private, outcome ("solo" | "draw"), winner, seat_count, phase_count, movement_turns, start_year, end_year, end_season, completed_at, province_stats, ledger, powers }`. `ledger` is the anonymous `CampaignStatsResponse` (no player names, no press counts); names and press are added when it is read. `province_stats` maps a province to `[bounces, captures, dislodgements]`. `RECORD_VERSION` goes up whenever what a record holds or how it is computed changes, so stale rows can be found and rebuilt.
- `PowerRecord`: one power's line `{ power, outcome ("solo" | "survived" | "eliminated" | "surrendered"), seated, final_scs, peak_scs, scs_captured, scs_lost, units_built, units_destroyed, enemies_dislodged, supports_given, supports_received, moves_succeeded, moves_bounced, orders_total, orders_explicit, eliminated_year, opening_orders, fall_orders, move_counts, support_to, attacks_on }`.
- Neither holds a user id, email or display name, so a record can outlive its game.
- `StoredLedger` (`backend/storage/game_results.py`): what `/api/history/stats` reads back `{ phase_count, winner, record_version, ledger }`; `is_fresh(phase_count, winner)` decides whether it still describes the game.

## Global Statistics Schemas (`backend/domain/global_stats.py`)

The public Statistics page ([Global Statistics](../features/game-stats.md)). Nothing in either holds a game id, room code, user id or name.

- `GlobalSums` (backend only): what `global_game_stats(p_map_id)` returns and `engine.global_stats.sum_records` builds with persistence off. `{ totals: SumTotals, powers: PowerSums[], openings: OpeningSums[], moves: MoveSums[], provinces: ProvinceSums[], supports: PairSums[], attacks: PairSums[] }`, raw sums only, every grouped row with its `games` count. `SumTotals` is `{ games, phases, movement_turns, years, orders }` (`years` sums end year minus start year).
- `GlobalStatsResponse` (TS: `types/globalStats.ts`): `{ map_id, games, min_games, totals: GlobalTotals | null, countries: CountryResultRow[], common_moves: PowerSeasonMoves[], hot_spots: HotSpots, heatmap: ProvinceHeat[], alliances: Alliances, openings: OpeningRow[] | null, openings_progress: OpeningsProgress }`, with `OpeningsProgress` `{ games_logged, games_needed }`. `totals` is `null` until `min_games` (3) games are logged, and `openings` until 300.
- `CountryResultRow`: `{ power, games, win_rate, survival_rate, elimination_rate, surrender_rate, avg_final_scs, avg_peak_scs, avg_scs_captured, avg_game_years, avg_eliminated_year }`. Rates are 0..1; `survival_rate` counts the winner and every survivor.
- `PowerSeasonMoves`: `{ power, season, moves: { order, count, games }[] }` with `season` the record's season initial (`S`, `F`).
- `HotSpots`: `{ bounces, captures, dislodgements }`, each `{ province, count, games }[]`.
- `ProvinceHeat`: `{ province, bounces, captures, dislodgements, games }`, one per province with at least `min_games` games behind it; `games` counts the games that saw any of the three there.
- `Alliances`: `{ supports, attacks }`, each `{ from_power, to_power, count, games, per_game }[]`.
- `OpeningRow`: `{ power, orders, names, games, play_rate, win_rate, avg_final_scs }`; `names` lists every book opening with those orders, empty when off-book.
