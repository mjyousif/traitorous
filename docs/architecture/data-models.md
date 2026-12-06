# Data Models & Schemas

The Diplomacy 1901 Tactical Engine maintains synchronized data contracts between the Python FastAPI backend (using Pydantic v2 in `backend/domain/`: `board.py`, `orders.py`, `issues.py`, `game_state.py` and `requests.py`) and the TypeScript frontend (defined in `frontend/src/types/diplomacy.ts`).

## Contents

- [Core Identifiers & Enumerations](#core-identifiers--enumerations)
- [Primary Schemas](#primary-schemas)
- [Lobby & Multiplayer Schemas](#lobby--multiplayer-schemas)
- [Map Pack Schemas (`backend/domain/map_pack.py` & `frontend/src/types/mapPack.ts`)](#map-pack-schemas-backenddomainmap_packpy--frontendsrctypesmappackts)
- [Authentication & Identity Schemas](#authentication--identity-schemas)
- [Administrator Schemas](#administrator-schemas)
- [Real-Time WebSocket Synchronization Schemas](#real-time-websocket-synchronization-schemas)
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
| `is_dislodged` | `boolean` | Flag set if the unit was defeated in combat and must retreat or disband. |
| `dislodged_by` | `string?` | Province origin of the attacking unit that dislodged this unit. |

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
| `code` | `IssueCode` | Diagnostic enum (e.g., `SELF_BOUNCE`, `UNMATCHED_SUPPORT`, `ILLEGAL_MOVE`). |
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
| `game_id` | `string` | Unique session or match ID (e.g., `"proto_1901"`). |
| `season` | `string` | `'Spring'`, `'Fall'`, or `'Winter'`. |
| `year` | `number` | Game year (e.g., `1901`). |
| `phase` | `string` | `'Movement'`, `'Retreats'`, or `'Adjustments'`. |
| `scenario_id` | `string` | Scenario loaded (`'standard_1901'`, etc.). |
| `map_id` | `string` | Map Pack ID (`DEFAULT_MAP_ID = 'europe_1901'`). Controls topology lookups, adjudication map compilation, and frontend renderer hydration. |
| `active_power` | `Power` | Selected power in a sandbox game. A multiplayer game is shared by all its players, so this does not identify any of them: each client uses its own claimed seat. |
| `units` | `Unit[]` | All military units on the board. |
| `orders` | `Record<string, Order>` | Map of `unit_id` to `Order`. |
| `ownership` | `Record<string, Power>` | Map of province code to owning Power: supply centers, plus land provinces that are not supply centers, claimed by the last power whose unit ended a movement or retreat phase there (map colour only, never counted as centers). |
| `finalized_powers` | `Power[]` | Nations that have locked in their orders for the turn. |
| `surrendered_powers`| `Power[]` | Nations operating under Civil Disorder due to concession. |
| `issues` | `ValidationIssue[]` | Active diagnostic errors and warnings. |
| `preview` | `SimulationResult?` | The phase being played, resolved from the viewer's own orders with everyone else holding. Rebuilt per viewer by `sanitize_game_state_for_viewer`, never saved, `null` once there is a winner. A guess, never a resolved phase. |
| `admin_resolution` | `SimulationResult?` | Only on an `"Admin"` history snapshot: the board edit it records. Saved games from before the rename have `last_resolution`, which is read into this on an Admin snapshot and dropped elsewhere. |
| `turn_history` | `string[]` | Historical log of turn outcomes. |
| `builds` | `Record<string, Any>?`| Build quotas and available home SCs during Winter Adjustments. |
| `retreats` | `Record<string, Any>?`| Valid retreat provinces per dislodged unit during Retreats. |
| `timer` | `PhaseTimer?` | The match clock. `null` until the host starts it, in sandboxes, and once the game is over (a win or an agreed draw). |
| `timer_settings` | `TimerSettings` | The match's clock lengths, set by the host: `vote_minutes` (1 to 3 distinct, default `[15, 20, 30]`), `fixed_phase_minutes` (Retreats/Adjustments, default 5) and `vote_window_seconds` (default 60). They apply from the next vote or phase and survive a rollback. |
| `winner` | `Power?` | Set once a power has won. The clock stays on the deciding phase and no further turns resolve. |
| `draw_powers` | `Power[]` | Set once a draw is agreed: the powers sharing it (`winner` stays `null`). Like a win, the game is then over (`is_game_over`). Empty otherwise. |
| `draw_proposal` | `DrawProposal?` | The draw on the table: `{ proposer, powers, accepted, season, year, phase }`. Public. It holds for the turn it names and is cleared when that phase resolves, a member declines, leaves or surrenders, or the draw is agreed. |
| `unit_options` | `Record<string, UnitMoveOptions>` | Server-computed move, convoy and support options per unit ID (`direct_moves`, `active_convoys`, `potential_convoys`, `own_fleet_convoys`, `convoyable_armies`, `convoy_targets`, `valid_supports`). Rebuilt on every refresh, on load, and from masked orders in `sanitize_game_state_for_viewer`; excluded from Supabase persistence (`DERIVED_STATE_FIELDS`). |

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
| `extend_requests` | `Power[]` | Who has asked for more time since it was last added. |
| `ready_powers` | `Power[]` | Who has readied up in a paused game. |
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
| `ownership` | `Record<string, Power>` | Supply centre owners before the phase resolved. |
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

`PressFeed` (`GET /api/press`) is `{ power, messages }`: the seat it was read as (`null` for a spectator, whose feed is the public box alone, numbered by the stored `PressMessage.public_number`), and the messages oldest first. `PressPostRequest` is `{ power, recipients, anonymous, body, orders? }`. `OrderSubmissionRequest` (`POST /api/orders/batch`) is `{ power, orders, turn? }`. `WebSocketPressUpdate` is `{ type: 'press', game_id, power, messages }`.

Press is not part of `GameState`. See [Press in the API reference](../backend/api-reference.md#detailed-specifications-press).

---

## Lobby & Multiplayer Schemas

### `MultiplayerGameSummary`
Summarizes an open lobby, active game, or saved sandbox in the match browser.

```typescript
interface MultiplayerGameSummary {
  game_id: string;
  name: string;
  map_id: string;              // Map Pack ID (defaults to 'europe_1901')
  status: 'waiting' | 'active' | 'completed' | string;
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
  surrendered_powers?: Power[];
  is_sandbox: boolean;
  is_draft?: boolean;
  is_private?: boolean;
  has_passcode?: boolean;
  board?: BoardPreview | null; // only on GET /api/games/mine; null on every other response
  deadline?: number | null;    // Unix time the running phase clock ends; null otherwise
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

*Note on `board`*: `sync_summary` copies the board from the loaded `GameState` each time the summary is brought up to date, so the homepage can draw a small map of a player's own games without opening them. It holds ownership and unit positions only: no orders, retreats or builds. Its `ownership` is `displayed_owners(GameState.ownership, topology=...)` (`engine/adjudicator/territory.py`): the game's ownership plus the home power of each land province that is not a supply center and that nobody has claimed yet, which is how the board colours them. It is for drawing only; count supply centers by filtering to supply centers. `sanitize_summary_for_viewer` drops it unless `keep_board=True`, which only `GET /api/games/mine` passes. A game saved before this field existed has `board: null` until it is next loaded.

*Note on `is_draft`*: Ephemeral personal solo sandbox sessions created via `POST /api/games/solo-sandbox` set `is_draft: true`. Draft sandboxes are hidden from public lobby listings and `/ws/lobby` WebSocket feeds to preserve player isolation, and can be promoted to permanent saved sandboxes (`is_draft: false`) via `POST /api/games/save-sandbox`.

*Note on `last_moved_at`*: `execute_adjudication` sets it each time a phase resolves. It is saved inside the summary in `game_state`, so it needs no column.

*Note on `created_by` and `PROFILE_NAMES`*: `created_by` is never persisted to Supabase (`save_game_to_db` writes no such column) and never stores an email address. On read and viewer sanitization, `resolve_host_name` / `resolve_participant_name` (`backend/storage/profiles.py`) resolve registered UUID users strictly from `PROFILE_NAMES[user_id]` (`public.profiles`), defaulting to `"Envoy"` when missing (or `"Unknown host"` when no `creator_id` is recorded). Email local-parts are never extracted.

### `LobbyGameRow` and `LobbyBrowsePage`
One public match in `GET /api/games/browse`, and a page of them. A row names players by display name only, never by email or user id.

```typescript
interface LobbyGameRow {
  game_id: string;
  name: string;
  map_id: string;
  status: 'waiting' | 'active' | 'completed' | string;
  season: string;
  year: number;
  phase: string;
  host_name: string;
  created_at: string;
  last_moved_at: string; // created_at until a phase has resolved
  claimed_powers: Power[];
  open_powers: Power[];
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
  game_over_seen_at?: string | null;
  hidden_at?: string | null; // set when the player leaves a finished game (#527)
}
```

### Request Models:
- `CreateGameRequest`: `{ name, creator_power, map_id?, user_id, display_name?, is_private?, passcode? }` (`map_id` defaults to `'europe_1901'`)
- `JoinGameRequest`: `{ power, user_id, display_name?, passcode? }`
- `LeaveGameRequest`: `{ user_id, power? }`
- `SurrenderRequest`: `{ power, user_id, leave: boolean }`
- `DrawProposeRequest`: `{ power, powers }` (the caller's seat and the other powers sharing the draw)
- `DrawResponseRequest`: `{ power }` (accept or decline for the caller's seat)
- `SaveSandboxRequest`: `{ name, user_id, display_name? }`
- `SingleOrderUpdateRequest`: `{ order, active_power?, turn? }`
- `FinalizeRequest`: `{ power, force?, turn? }`
- `TimerVoteRequest`: `{ power, choice: TimerChoice }`
- `TimerToggleRequest`: `{ power, active?: boolean }`
- `TimerDeadlineRequest`: exactly one of `{ seconds_left }`, `{ adjust_seconds }` or `{ deadline }` (host only)
- `TimerSettings`: `{ vote_minutes, fixed_phase_minutes, vote_window_seconds }` (host only, `PUT /api/admin/timer/settings?game_id=`)
- `ScenarioRequest`: `{ scenario_id, active_power?, map_id? }`
- `SeedScenarioRequest`: `{ scenario_id, game_id?, active_power?, map_id? }`

---

## Map Pack Schemas (`backend/domain/map_pack.py` & `frontend/src/types/mapPack.ts`)

Map Pack files under `maps/<map_id>/` and `/api/maps/*` responses share camelCase JSON models validated on the backend via Pydantic (`_CamelModel`) and typed on the frontend:

- **`MapManifest`**: `{ schemaVersion, id, version, name, viewBox: { x, y, width, height }, victoryCenters, startSeason, startYear, layers: { nodes, geometry, style, openings?, art: { defs?, background?, overlay?, foreground? } }, skins?: MapSkinDef[], defaultSkin? }`
- **`MapSkinDef`** (a map look, see [Map Looks](../features/map-looks.md)): `{ id, name, themes?: string[], art?: { defs?, background?, overlay?, foreground? }, style?: { theme?, typography?, powers? } }`; `themes` lists the interface themes (`DisplayPrefs.theme`) drawn in this look, each named by at most one look of a map, and `style` is a partial patch over `style.json`. On the client a `LoadedMapPack` records the look it was built with in `activeSkin`.
- **Style options for looks** (`style.json`): `MapThemeDef.arrows?: ArrowStyleDef` (`{ widthScale, wobble, halo, opacity, supportDasharray? }`), `NameTypographyDef.fontFamily?`, `color?` and `haloColor?`, `PowerStyleDef.pattern?: HatchPatternDef` (`{ kind: "hatch", angle, spacing, width, color?, opacity }`) and `PowerStyleDef.arrowColor?`; see [Style Options for Map Looks](../frontend/map-renderer.md#style-options-for-map-looks).
- **`NodeLayer`**: `{ powers: PowerIdentity[], provinces: Record<string, ProvinceNodeDef>, startingUnits: StartingUnitDef[] }`
- **`GeometryLayer`**: `{ provinces: Record<string, { path, hitPath?, coastPaths? }>, impassableShapes: ImpassableShapeDef[] }`
- **`StyleLayer`**: `{ theme: MapThemeDef, typography: Record<ProvinceType, NameTypographyDef>, powers: Record<PowerId, PowerStyleDef>, provinces: Record<string, ProvinceStyleDef>, coastTags?: CoastTagDef[] }`
- **`OpeningsLayer`**: `{ openings: OpeningDef[] }`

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
A player's own map display choice. It's frontend only, so it has no counterpart in `backend/domain/`. It's stored in `localStorage` and in Supabase `user_metadata.display_prefs`, and is defined in `frontend/src/utils/displayPrefs.ts`:

```typescript
type PieceStyle = 'classic' | 'seated' | 'compact' | 'flags' | 'nameplate';
type UnitMark = 'icons' | 'vehicles' | 'nato' | 'letters';
type UiSpacing = 'compact' | 'normal';
type TerritoryNames = 'full' | 'abbreviated';
type OrderButtons = 'symbols' | 'letters';
type CameraPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'hidden';

interface DisplayPrefs {
  pieceStyle: PieceStyle;
  unitMark: UnitMark;
  uiSpacing: UiSpacing;
  territoryNames: TerritoryNames;
  orderButtons: OrderButtons; // compact order rows: icons or H/M/S/C letters
  cameraPosition: CameraPosition;
  soundNotifications: boolean;
}
```

---

## Administrator Schemas

Used by the match creator to arbitrate games and perform scenario testing. In multiplayer games, all mutating admin actions require cryptographic Supabase JWT verification (`Authorization: Bearer <token>`):

- `AdminStatusResponse`: `{ is_creator, can_rollback, history_count, history_entries, creator_id }`
- `AdminRollbackRequest`: `{ snapshot_index? }` *(Identity verified via JWT Bearer token)*
- `AdminSetTurnRequest`: `{ season, year, phase }` *(Identity verified via JWT Bearer token)*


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

### `WebSocketLobbyUpdate`
Broadcast to connected clients on `/ws/lobby` whenever a game is created, updated, joined, vacated, or its status changes. It lists public matches only.

```typescript
interface WebSocketLobbyUpdate {
  type: 'lobby_update';
  games: MultiplayerGameSummary[];
}
```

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
- `GlobalStatsResponse` (TS: `types/globalStats.ts`): `{ map_id, games, min_games, totals: GlobalTotals | null, countries: CountryResultRow[], common_moves: PowerSeasonMoves[], hot_spots: HotSpots, alliances: Alliances, openings: OpeningRow[] | null, openings_progress: { games_logged, games_needed } }`. `totals` is `null` until `min_games` (3) games are logged, and `openings` until 300.
- `CountryResultRow`: `{ power, games, win_rate, survival_rate, elimination_rate, surrender_rate, avg_final_scs, avg_peak_scs, avg_scs_captured, avg_game_years, avg_eliminated_year }`. Rates are 0..1; `survival_rate` counts the winner and every survivor.
- `PowerSeasonMoves`: `{ power, season, moves: { order, count, games }[] }` with `season` the record's season initial (`S`, `F`).
- `HotSpots`: `{ bounces, captures, dislodgements }`, each `{ province, count, games }[]`.
- `Alliances`: `{ supports, attacks }`, each `{ from_power, to_power, count, games, per_game }[]`.
- `OpeningRow`: `{ power, orders, names, games, play_rate, win_rate, avg_final_scs }`; `names` lists every book opening with those orders, empty when off-book.
