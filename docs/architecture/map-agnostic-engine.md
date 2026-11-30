# Map- & Nation-Agnostic Engine Architecture

This document defines the target architecture for transforming **Traitorous** from a hardcoded 1901 European Diplomacy implementation into a variant-agnostic platform supporting custom maps, custom nations, and procedural board geometry (tracking [#201](https://github.com/mjyousif/traitorous/issues/201) and building on the layout/style decoupling in [#456](https://github.com/mjyousif/traitorous/issues/456)).

## Contents

- [Architectural Goal & Layer Boundary](#architectural-goal--layer-boundary)
- [Unified Data Contract](#unified-data-contract)
- [Layout vs. Style Separation (Implemented in #456)](#layout-vs-style-separation-implemented-in-456)
- [Backend Decoupling](#backend-decoupling)
- [Frontend Decoupling & Creator Studio](#frontend-decoupling--creator-studio)
- [Persistence & Serialization Strategy](#persistence--serialization-strategy)
- [Phased Roadmap & Current Status](#phased-roadmap--current-status)
- [Invariants](#invariants)

---

## Architectural Goal & Layer Boundary

Every subsystem—rules engine, DATC adjudicator, SVG renderer, lobby, and persistence—reads a single declarative **`MapDefinition`** rather than importing hardcoded 1901 constants (`PROVINCES`, `Power` enum, `EUROPE_PROVINCE_GEOMETRY`, `POWER_METADATA`). Visual piece styling stays completely independent of map data via **`PieceStyleSpec`**.

```mermaid
flowchart TB
    MapDef["MapDefinition (Powers, Topology, Victory SCs, Geometry)"]

    subgraph Backend["Backend Agnostic Core"]
        Topology["BoardTopology (Graph, Coasts, Sea Routing)"]
        Validator["Order Validator & Reachability"]
        Adjudicator["DATC Adjudicator (diplomacy.Map)"]
        MapsAPI["Custom Maps Router (/api/maps)"]
    end

    subgraph Frontend["Frontend Agnostic Renderer"]
        Layout["Canonical MapLayout (unit, star, name, coastPositions)"]
        StyleSpec["PieceStyleSpec (Rendering & Anchor Rules)"]
        Renderer["Map Renderer, Dynamic PowerFlag & Sidebars"]
        Creator["Map & Nation Creator Studio"]
    end

    subgraph Storage["Supabase Persistence"]
        CustomMaps["public.custom_maps (JSONB + RLS)"]
        MapAssets["map-assets Storage Bucket (Art)"]
    end

    MapDef --> Topology
    MapDef --> Layout
    MapDef --> Renderer
    Topology --> Validator
    Topology --> Adjudicator
    Layout --> Renderer
    StyleSpec --> Renderer
    Creator --> MapsAPI
    MapsAPI --> CustomMaps
    Creator --> MapAssets
```

---

## Unified Data Contract

All map and nation state flows through synchronized schemas in `backend/domain/` (Pydantic v2) and `frontend/src/types/` (TypeScript):

- **`PowerDefinition`**: `{ id, name, color, flag_svg? }` — open string identifier (e.g., `"FRANCE"` or `"CARTHAGE"`), display name, hex color, and custom SVG or generated flag markup.
- **`ProvinceGeometryDef`**: `{ id, paths, unit_pos, sc_pos?, coast_pos, name_placement? }` — closed SVG polygon paths and one canonical set of placement coordinates `(unit_pos, sc_pos, coast_pos, name_placement)`. Notice `flag_direction` is **not** stored per province: it is derived geometrically at load time from `(unit_pos, name_placement, viewbox)` via `computeFlagDirection`.
- **`MapDefinition`**: `{ id, name, viewbox, victory_centers, powers, provinces, starting_units, geometry, background_svg?, foreground_svg?, background_image_url? }` — the complete, self-contained specification for both built-in `standard_1901` and user-authored maps.

---

## Layout vs. Style Separation (Implemented in #456)

A key prerequisite for custom maps is ensuring map authors only define **one** canonical coordinate layout per map rather than tuning separate presets for every piece style:

- **One Canonical Layout (`frontend/src/data/mapLayouts.ts`)**: All five piece styles (`classic`, `seated`, `compact`, `flags`, `nameplate`) bind onto the same `CANONICAL_LAYOUT` (`unit`, `star`, `name`, `coastPositions`). Switching styles changes how pieces and stars render without moving province names or separate supply-center stars.
- **Declarative `PieceStyleSpec` (`frontend/src/components/pieces/pieceStyleSpec.ts`)**: Each style declares `unitAnchor` (`'unit'` vs. `'name'`, with split-coast fleets always using `coastPositions`), `starAnchor` (`'star'` vs. `'unit'`), `pieceCarriesStar` (`seated`, `nameplate`), `starScale`, `discScale`, `arrowScale`, and `replacesOccupiedName`.
- **Derived Flag Orientation (`computeFlagDirection`)**: Automatically chooses right (`1`) or left (`-1`) so Command Flags avoid covering their own province name or overflowing the right edge of the `viewbox`.
- **Remaining 1901 Label Coupling**: Province names, seas included, are drawn from the province table and `CANONICAL_ROWS` placements. Only the split-coast tags (`COAST_TAGS_SVG`) are still extracted from the static 1901 `AUTHENTIC_NAMES_SVG`, and `SEA_SHORT_NAMES` is a fixed table for pills. Migrating those onto structured `name_placement` records completes full label agnosticism in Phase 2.

---

## Backend Decoupling

1. **Open Nation Identifiers (`backend/domain/board.py`)**: Convert `Power` from a closed 7-member `Enum` (`AUSTRIA`..`TURKEY`) to a validated `PowerId = str` alias while retaining `STANDARD_POWERS` constants for `standard_1901` compatibility.
2. **Instance-Scoped `BoardTopology` (`backend/engine/topology/` & `reachability/`)**: Replace module-level `PROVINCES`, `SEAS_BY_COAST`, and `COASTS_BY_SEA` globals with an immutable `BoardTopology` object initialized from `dict[str, ProvinceInfo]` and threaded through reachability, legality/blunder validation, order helpers, and AI order generation.
3. **Dynamic DATC Adjudication (`backend/engine/adjudicator/`)**: Translate `MapDefinition` into an in-memory `diplomacy.Map` instance (powers, centers, provinces, and `A`/`F` adjacency rules) instead of instantiating `diplomacy.Game()` with `"standard"`, and replace hardcoded `18`-SC victory checks with `map_def.victory_centers`.
4. **Custom Maps API (`backend/api/maps.py`)**: Expose map listing, retrieval, validation, and creation behind `main.py`'s `saved_sandbox_guard` loop.

---

## Frontend Decoupling & Creator Studio

1. **Data-Driven Renderer (`frontend/src/components/map/`)**: Refactor map layers (`ProvincesLayer`, `SupplyCentersLayer`, `MapNamesLayer`, `StaticLayers`) and hooks (`useEuropeMap`, `usePieceGeometry`) to read `MapDefinition` rather than static `EUROPE_PROVINCE_GEOMETRY` / `ALL_PROVINCE_GEOMETRY` imports, while continuing to apply `PieceStyleSpec` uniformly.
2. **Dynamic Power UI**: Replace direct `POWER_METADATA` and `ALL_POWERS` lookups across sidebars, lobby browsers, and `PowerFlag` with helpers backed by `gameState.map_definition.powers` (falling back to 1901 defaults when needed).
3. **Map & Nation Creator Studio (`frontend/src/components/map-creator/`)**: Isolated feature module adhering to [Codebase Modularity](../../.agents/skills/codebase-modularity/SKILL.md) guidelines:
   - **Planar Graph Editor**: Drag-and-drop `LAND`, `SEA`, and `IMPASSABLE` nodes on a configurable `viewBox`, auto-promoting coastal land nodes and blocking edge crossings in real time via 2D segment-intersection checks.
   - **Procedural Province Geometry**: Planar dual face extraction (half-edge / DCEL) with optional Voronoi/midpoint smoothing so two polygons share a border **if and only if** an edge connects them in the graph, plus Pole of Inaccessibility (`polylabel`) computation for canonical `unit_pos`, `sc_pos`, and `name_placement` anchors.
   - **Custom Art & Nations**: Configurable background/border artwork layers paired with an $N$-nation editor for custom colors, flags, home centers, starting units, and `victory_centers`.

---

## Persistence & Serialization Strategy

- **`public.custom_maps` Table**: Stores custom `MapDefinition` JSONB payloads alongside indexed metadata (`slug`, `name`, `author_id`, `is_public`, `power_count`, `sc_count`, `victory_centers`, `art_url`), locked down to `service_role` via Row-Level Security (matching `multiplayer_games`; see [Database Setup & Row-Level Security](database.md)).
- **Immutable Match Snapshots**: Custom matches snapshot their active `MapDefinition` once on creation so later edits or deletions by a map author never corrupt active games. `standard_1901` matches omit `map_definition` from storage and hydrate it from the built-in preset on load.
- **History Deduplication**: `map_definition` is excluded from per-turn `GAME_HISTORY` snapshots (`DERIVED_STATE_FIELDS`) so resolved turns never duplicate SVG paths or adjacency graphs.
- **Lobby & Assets**: `MultiplayerGameSummary` carries `map_id`, `map_name`, and `all_powers` for lobby filtering; uploaded raster map artwork lives in a dedicated `map-assets` Supabase Storage bucket referenced by URL rather than embedded base64 blobs.

---

## Phased Roadmap & Current Status

| Phase | Scope | Status | Reference |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Single canonical `MapLayout`, declarative `PieceStyleSpec`, derived `flagDirection` | **Implemented** | [#456](https://github.com/mjyousif/traitorous/issues/456), [Europe Map Renderer](../frontend/map-renderer.md) |
| **Phase 1** | Backend `MapDefinition`, `BoardTopology`, `PowerId = str`, dynamic `diplomacy.Map` adjudication | Planned | [#201](https://github.com/mjyousif/traitorous/issues/201) |
| **Phase 2** | Data-driven frontend map layers, structured sea/coast labels, dynamic `PowerFlag` & UI metadata | Planned | [#201](https://github.com/mjyousif/traitorous/issues/201) |
| **Phase 3** | Map & Nation Creator Studio, procedural polygon generator, `public.custom_maps` & `map-assets` | Planned | [#201](https://github.com/mjyousif/traitorous/issues/201) |

---

## Invariants

- **Invariant**: Every map—built-in or custom—defines **one** canonical layout (`unit`, `star`, `name`, `coastPositions`); piece styles vary strictly through `PieceStyleSpec` rather than per-style coordinate presets.
- **Invariant**: `flagDirection` is always derived from canonical `(unit, name, viewbox)` geometry rather than authored in a per-province table.
- **Invariant**: `standard_1901` remains 100% rules- and adjudication-parity compatible through `STANDARD_POWERS` and built-in preset hydration, with zero `map_definition` bloat in `standard_1901` database rows.
- **Invariant**: Custom matches snapshot `MapDefinition` once at creation and exclude it from per-turn `GAME_HISTORY` records.
- **Invariant**: Custom map routes live behind `saved_sandbox_guard`, and `public.custom_maps` keeps RLS closed to browser clients (`service_role` only).
