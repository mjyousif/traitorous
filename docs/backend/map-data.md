# Map Data & Topology (`topology/`)

The spatial topology of each board lives in its Map Pack's Node Layer (`nodes.json`, accessed via `storage.map_store.get_map_store()`). Each map builds an immutable per-map `BoardTopology` (`backend/engine/topology/{board,registry}.py`) and registers an in-memory `diplomacy.Map` (`diplomacy_map.py`) keyed cleanly by `map_id` + `version`, while `provinces.py` delegates `DEFAULT_MAP_ID = "europe_1901"` for legacy callers and `graph.py` accepts optional `topology: BoardTopology`. Together they establish a symmetric, bidirectional graph for land and maritime movement, supply center ownership, and dual-coast mechanics.

Below are the topology statistics for the default `europe_1901` pack:

## Contents

- [Map Statistics (`europe_1901`)](#map-statistics-europe_1901)
- [Dual & Split Coast Mechanics](#dual--split-coast-mechanics)
- [`BoardTopology` & Registry (`board.py`, `registry.py`)](#boardtopology--registry-boardpy-registrypy)
- [Dynamic `diplomacy.Map` Compiler (`diplomacy_map.py`)](#dynamic-diplomacymap-compiler-diplomacy_mappy)
- [Adjacency Representation](#adjacency-representation)
- [Helper Functions (`graph.py`)](#helper-functions-graphpy)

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
- `diplomacy_map_name`: The registered in-memory `diplomacy.Map` cache key

`get_topology(map_id: str = DEFAULT_MAP_ID)` (`backend/engine/topology/registry.py`) caches instances in `_TOPOLOGY_CACHE` keyed by `(map_id, manifest.version)` and automatically rebuilds when a Map Pack's `version` bumps; `clear_topology_cache()` clears the cache in tests and reloads.

---

## Dynamic `diplomacy.Map` Compiler (`diplomacy_map.py`)

Instead of relying only on `diplomacy`'s built-in `"standard"` file, `backend/engine/topology/diplomacy_map.py`:
1. **`compile_map_text(manifest, nodes)`**: Synthesizes dpjudge `.map` text (`VICTORY`, `BEGIN <SEASON> <YEAR> MOVEMENT`, power rosters + home SCs + starting units, `UNOWNED` neutral centers, province/coast aliases, and `WATER`/`LAND`/`SHUT`/`COAST ABUTS` adjacency lines).
2. **`register_diplomacy_map(manifest, nodes)`**: Computes a SHA-256 content key `traitorous:<manifest.id>:<sha256[:12]>`, constructs `diplomacy.engine.map.Map`, rejects invalid graphs if `map_obj.error` is non-empty, builds convoy path caches (`_build_convoy_paths_cache`), and registers the map in `MAP_CACHE` and `CONVOYS_PATH_CACHE`.
3. **Pre-1000 AD Years**: `backend/engine/adjudicator/translator.py` formats turn history keys as `f"{s_abbr}{year:04d}{p_abbr}"` so historical maps (e.g. `431` -> `S0431M`) match `diplomacy.Game.result_history`.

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
