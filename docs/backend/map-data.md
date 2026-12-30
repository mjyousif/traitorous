# Map Data & Topology (`topology/`)

The spatial topology of each board lives in its Map Pack's Node Layer (`nodes.json`, accessed via `storage.map_store.get_map_store()`). Each map builds an immutable per-map `BoardTopology` (`backend/engine/topology/{board,registry}.py`), while `provinces.py` delegates `DEFAULT_MAP_ID = "europe_1901"` for legacy callers and `graph.py` accepts optional `topology: BoardTopology`. Together they establish a symmetric, bidirectional graph for land and maritime movement, supply center ownership, and dual-coast mechanics. The rules engine builds its own graph from the same `nodes.json`.

```mermaid
flowchart LR
    Pack["maps/&lt;map_id&gt;/<br/>manifest.json · nodes.json"] -->|"storage.map_store<br/>(local files or Supabase map_packs)"| Reg["registry.get_topology(map_id)<br/>cache key (map_id, manifest.version)"]
    Reg --> BT["BoardTopology (board.py)<br/>provinces · powers · supply_centers<br/>seas_by_coast · coasts_by_sea · sea_neighbors<br/>nodes_json"]
    BT --> Graph["graph.py<br/>can_unit_move_directly · can_unit_support_province<br/>can_army_be_convoyed_theoretically"]
    BT --> Reach["engine/reachability<br/>compute_unit_options → UnitMoveOptions"]
    BT --> Val["engine/validator"]
    BT -->|"nodes_json with every request"| Adj["engine/adjudicator → godip-bridge<br/>board.New: provinces and coasts as a graph"]
```

Below are the topology statistics for the default `europe_1901` pack:

## Contents

- [Map Statistics (`europe_1901`)](#map-statistics-europe_1901)
- [Dual & Split Coast Mechanics](#dual--split-coast-mechanics)
- [`BoardTopology` & Registry (`board.py`, `registry.py`)](#boardtopology--registry-boardpy-registrypy)
- [Maps in the Rules Engine](#maps-in-the-rules-engine)
- [Adjacency Representation](#adjacency-representation)
- [Helper Functions (`graph.py`)](#helper-functions-graphpy)
- [Unit Reachability (`engine/reachability/`)](#unit-reachability-enginereachability)

---

## Map Statistics (`europe_1901`)

- **Total Provinces**: 76
  - **Playable Provinces**: 75 (14 Land, 42 Coastal, 19 Sea)
  - **Impassable Province**: 1 (`SWI` — Switzerland, impassable by both land and sea)
- **Supply Centers (SCs)**: 34
  - **Home Supply Centers**: 22 (3 each for England, France, Germany, Italy, Austria, Turkey; 4 for Russia)
  - **Neutral Supply Centers**: 12 (`BEL`, `BUL`, `DEN`, `GRE`, `HOL`, `NWY`, `POR`, `RUM`, `SER`, `SPA`, `SWE`, `TUN`)
- **Victory Condition**: Controlling 18 or more supply centers.

---

## Dual & Split Coast Mechanics

Three coastal provinces feature split coastlines that severely restrict fleet movement:

### 1. St. Petersburg (`STP`)
- **North Coast (`NC`)**: Accessible to/from `BAR` (Barents Sea) and `NWY` (Norway).
- **South Coast (`SC`)**: Accessible to/from `FIN` (Finland), `BOT` (Gulf of Bothnia), and `LVN` (Livonia).
- *Rule*: A fleet entering `STP` must specify either `NC` or `SC`. Once landed on a coast, it can only move to sea zones touching that specific coast, unless ordered to another province. Armies disregard coasts.

### 2. Spain (`SPA`)
- **North Coast (`NC`)**: Adjacent to `MAO`, `GAS`, and `POR`.
- **South Coast (`SC`)**: Adjacent to `MAO`, `POR`, `WES`, `LYO`, and `MAR`.

### 3. Bulgaria (`BUL`)
- **East Coast (`EC`)**: Adjacent to `RUM`, `BLA` (Black Sea), and `CON`.
- **South Coast (`SC`)**: Adjacent to `CON`, `AEG` (Aegean Sea), and `GRE`.

---

## `BoardTopology` & Registry (`board.py`, `registry.py`)

Each Map Pack compiles once into an immutable `BoardTopology` dataclass (`backend/engine/topology/board.py`) containing:
- `map_id`, `manifest`, `nodes`, `powers`, `power_set`, `power_identities`
- `provinces`, `supply_centers`, `victory_centers`, `start_season`, `start_year`
- Derived maritime lookup tables: `seas_by_coast`, `coasts_by_sea`, `sea_neighbors`
- `nodes_json`: The node layer as text, which every request to the rules engine carries

`get_topology(map_id: str = DEFAULT_MAP_ID)` (`backend/engine/topology/registry.py`) caches instances in `_TOPOLOGY_CACHE` keyed by `(map_id, manifest.version)` and automatically rebuilds when a Map Pack's `version` bumps; `clear_topology_cache()` clears the cache in tests and reloads.

---

## Maps in the Rules Engine

[`godip-bridge`](adjudicator.md#2-the-godip-bridge-program) has no maps of its own, and none of godip's built-in variants is used. It reads `nodes.json` from each request and builds a godip graph from it (`godip-bridge/internal/board/board.go`), so the 1901 board and a map drawn in Studio take the same path. Building it again each time is cheap: a whole phase on the 1901 board takes about a millisecond.

- **Nodes**: a province is one node. A province with split coasts also has a node for each coast, which only fleets can stand on.
- **Edges**: `armyAdj` gives edges for armies and `fleetAdj` edges for fleets.
- **Names**: province and power IDs are passed on as they are, so any ID the app accepts works (`USA`, `VIA`). Years are plain numbers, so a map may start in 431 or in year 0.

### What the rules engine checks

`validate_map` (`backend/engine/godip/protocol.py`) asks the bridge for every reason a map cannot be played. `services/map_validator.py` runs it after its own checks, when a map is saved, published or checked in Studio and by `scripts/map_cli.py validate`:

| Code | Problem |
| :--- | :--- |
| `IMPOSSIBLE_NEIGHBOR` | A province lists a neighbor where that kind of unit cannot stand, or that does not exist |
| `ONE_WAY_NEIGHBOR` | A unit could go from one province to another but not back |
| `MISPLACED_UNIT` | A unit starts where its type cannot stand |
| `UNKNOWN_UNIT_POWER` | A starting unit belongs to a power the map does not have |
| `PROVINCE_TAKEN` | Two units start in one province |
| `MAP_COMPILE_FAILED` | The bridge failed on the map for a reason of its own |

If the map has none of these problems, the bridge plays one spring in which every starting unit holds, to be sure that it can.

Names are checked in `backend/engine/map_naming.py`: no two provinces may share a name, and no power may be called like a province, because players would mistake one for the other (`DUPLICATE_DATC_ALIAS`). Map Studio makes the same checks while a map is drawn (`frontend/src/utils/studio/mapNaming.ts`).

---

## Adjacency Representation

Each province is instantiated as a `ProvinceInfo` model (`backend/domain/board.py`):

```python
class ProvinceInfo(BaseModel):
    id: str                                  # 3-letter uppercase code (e.g. "SPA")
    name: str                                # Full name (e.g. "Spain")
    type: ProvinceType                       # LAND, COAST, SEA, or IMPASSABLE
    is_supply_center: bool = False           # True for SCs (34 in europe_1901)
    home_power: PowerId | None = None        # Owning nation ID or None
    coasts: list[str] = Field(default_factory=list)   # Split coast flags: ["NC", "SC"]
    army_adj: list[str] = Field(default_factory=list) # Adjacent provinces for Armies
    fleet_adj: dict[str, list[str]] = Field(default_factory=dict)  # Key "" or coast ("NC", "SC", "EC")
```

### Coast Notation in Adjacencies
Split-coast adjacencies use slash syntax:
- `"SPA/NC"`: North Coast of Spain
- `"SPA/SC"`: South Coast of Spain
- `"STP/NC"`: North Coast of St. Petersburg
- `"STP/SC"`: South Coast of St. Petersburg
- `"BUL/EC"`: East Coast of Bulgaria
- `"BUL/SC"`: South Coast of Bulgaria

---

## Helper Functions (`graph.py`)

All helpers accept an optional `topology: BoardTopology | None = None` (defaulting to `get_topology()` for `DEFAULT_MAP_ID = "europe_1901"`):

### `can_unit_move_directly(unit_type, origin, origin_coast, target, target_coast=None, topology=None) -> (bool, str)`
Evaluates whether a piece can march or sail between two provinces:
- Armies check `army_adj`.
- Fleets look up `fleet_adj` using `origin_coast` or `""` and check if `target` or `f"{target}/{target_coast}"` is listed.

### `can_army_be_convoyed_theoretically(origin, target, topology=None) -> bool`
Returns `True` if both origin and target are coastal provinces, the destination is not impassable, and at least one coastal sea zone chain connects them.

### `can_unit_support_province(unit_type, origin, origin_coast, target_province, topology=None) -> (bool, str)`
Returns `True` if the unit can legally attack `target_province`. (Note: In standard Diplomacy rules, a fleet can support an action into a coastal province via any of its coasts, even if the fleet could only enter one specific coast).

---

## Unit Reachability (`engine/reachability/`)

The server works out what every unit may do, so the client never computes legality itself. `compute_unit_options(units, orders, phase, retreats, winner, topology)` is pure: callers pass the orders the viewer may see. `refresh_diagnostics_and_simulation` stores the result in `GameState.unit_options`, and `sanitize_game_state_for_viewer` rebuilds it from the masked orders so an "active convoy" never reveals a rival fleet's hidden convoy order. It is never saved (`DERIVED_STATE_FIELDS`), and is recomputed when a game is loaded.

```mermaid
flowchart TD
    Start["compute_unit_options"] --> Ph{phase / winner}
    Ph -->|"Adjustments, or a winner"| Empty["{} (builds come from GameState.builds)"]
    Ph -->|Retreats| Ret["dislodged units only:<br/>direct_moves = retreat_codes (the adjudicator's retreats)"]
    Ph -->|Movement| Each["for each unit on the board"]
    Each --> Dir["moves.direct_move_codes<br/>army_adj / fleet_adj, coast-qualified"]
    Each --> Typ{unit type}
    Typ -->|Army| AC["convoys.army_convoy_destinations<br/>active (fleets ordered to convoy it) · potential (any stationed fleets)"]
    AC --> Own["own_fleet_convoy_destinations ∩ potential"]
    Typ -->|Fleet| FC["convoys.fleet_convoy_options<br/>convoyable_armies · convoy_targets"]
    Dir --> Sup["supports.valid_supports<br/>every other unit it can support to hold or into a province it reaches<br/>(a sea fleet: convoy reach recomputed without its own sea)"]
    AC --> Sup
    FC --> Sup
    Sup --> Out["UnitMoveOptions per unit id"]
```

| Module | Holds |
| :--- | :--- |
| `moves.py` | `direct_move_codes` (adjacent provinces, with `/NC`, `/SC`, `/EC` for fleets) and `retreat_codes` |
| `convoys.py` | Army destinations through active and potential convoy chains (`army_convoy_reach` for a given set of fleets), the subset the army's own fleets can carry, and a fleet's convoy options |
| `sea_graph.py` | Sea-zone connectivity: stationed sea fleets, connected seas, coasts each sea touches, and `has_sea_path_through` (whether a given fleet stands on some route between two coasts: two ways out of its sea, one to each coast, that share no other sea, so a route may be any length but crosses no sea twice). The bridge uses the same rule (`internal/turn/route.go`) |
| `supports.py` | `valid_supports`: for each other unit, whether this unit can support it to hold and which of its moves it can support |

A fleet cannot both convoy an army and support that army's move, so the rules engine refuses such a support. So when the supporter is a fleet at sea, the army's convoy reach it sees is worked out again without that fleet's sea zone (`army_convoy_reach` with the fleet left out): `F MAO` alone beside `A SPA` is offered `S A SPA - GAS` and `- POR`, but not `- NAF` or `- BRE`, which only its own convoy could make. Only armies a convoy could carry into a province the fleet supports into are recomputed. The army's own convoy options still count every fleet.
