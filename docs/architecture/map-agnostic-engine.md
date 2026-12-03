# Map- & Nation-Agnostic Engine Architecture

This document defines the architecture for transforming **Traitorous** from a hardcoded 1901 European Diplomacy implementation into a variant-agnostic platform supporting custom maps, custom nations, and procedural board geometry (tracking [#201](https://github.com/mjyousif/traitorous/issues/201), building on the layout/style decoupling in [#456](https://github.com/mjyousif/traitorous/issues/456) and the Phase 1 Map Pack extraction in [#480](https://github.com/mjyousif/traitorous/pull/480)).

## Contents

- [Architectural Goal & Layer Boundary](#architectural-goal--layer-boundary)
- [4-Layer Map Pack Resource Model (Implemented in Phase 1)](#4-layer-map-pack-resource-model-implemented-in-phase-1)
- [Layout vs. Style Separation](#layout-vs-style-separation)
- [Backend Decoupling (Phase 2 — #481)](#backend-decoupling-phase-2--481)
- [Frontend Decoupling & Creator Studio (Phase 3 — #482)](#frontend-decoupling--creator-studio-phase-3--482)
- [Persistence & Object Storage Strategy](#persistence--object-storage-strategy)
- [Phased Roadmap & Current Status](#phased-roadmap--current-status)
- [Invariants](#invariants)

---

## Architectural Goal & Layer Boundary

Every subsystem—rules engine, DATC adjudicator, SVG renderer, lobby mini-map, and persistence—reads a declarative **Map Pack** (`maps/<map_id>/` locally in Phase 1, or Postgres JSONB + Supabase Storage / GCS in Phase 2) rather than hardcoding Europe 1901 constants in Python or TypeScript. Visual piece styling remains completely decoupled from map data via **`PieceStyleSpec`**.

```mermaid
flowchart TB
    Manifest["MapManifest + 4-Layer Map Pack (nodes, geometry, art, style, openings)"]

    subgraph Storage["Storage Layer (MapStore Protocol)"]
        LocalFS["LocalFileMapStore (maps/<map_id>/ — Phase 1)"]
        SupabaseDB["Supabase Postgres map_packs JSONB (Phase 2)"]
        ObjectStore["Supabase Storage / GCS Art & Flags (Phase 2)"]
    end

    subgraph Backend["Backend Engine"]
        MapsAPI["Maps Router (/api/maps/*)"]
        Topology["BoardTopology & Graph Rules (Phase 2)"]
        Adjudicator["Validator & Dynamic DATC Adjudicator (Phase 2)"]
    end

    subgraph Frontend["Frontend Renderer"]
        Provider["<MapPackProvider> & buildLoadedMapPack()"]
        StyleSpec["PieceStyleSpec (Rendering & Anchor Rules)"]
        Renderer["Map Renderer, MiniMap, PowerFlag & Sidebars"]
        Creator["Map & Nation Creator Studio (Phase 3)"]
    end

    LocalFS --> MapsAPI
    SupabaseDB -.-> MapsAPI
    ObjectStore -.-> MapsAPI
    Manifest --> MapsAPI
    MapsAPI --> Provider
    Provider --> Renderer
    StyleSpec --> Renderer
    Topology --> Adjudicator
    Creator -.-> MapsAPI
```

---

## 4-Layer Map Pack Resource Model (Implemented in Phase 1)

All Europe 1901 data (previously hardcoded across Python/TypeScript modules) lives under `maps/europe_1901/` as a standalone 4-layer Map Pack validated by Pydantic v2 contracts (`backend/domain/map_pack.py`) and synchronized TypeScript types (`frontend/src/types/mapPack.ts`):

| Layer / File | Contents | Storage Target (Phase 2) |
| :--- | :--- | :--- |
| **`manifest.json`** | `schemaVersion`, `id` (`"europe_1901"`), `viewBox`, `victoryCenters`, `startSeason`/`startYear`, and layer/art references | `map_packs` metadata columns |
| **Node Layer (`nodes.json`)** | Playable powers (`id`, `name`, `shortName`, `adjective`), provinces (`id`, `name`, `type`, `isSupplyCenter`, `homePower`, `coasts`, `armyAdj`, `fleetAdj`), and `startingUnits` | `map_packs.nodes` JSONB |
| **SVG Border Layer (`geometry.json`)** | Per-province clickable border `path`, island `hitPath`, split `coastPaths`, and `impassableShapes` for lobby mini-maps | `map_packs.geometry` JSONB |
| **Art Layer (`art/`)** | Self-contained `background.svg` and `foreground.svg` (`viewBox="0 0 1524 1357"`, embedded `<defs>`), optional `defs.svg`, and standalone flag SVGs (`art/flags/*.svg`); loader also supports raster `image` URLs | Supabase Storage (`map-assets`) / GCS |
| **Style Layer (`style.json`)** | Map `theme` (`seaFill`, neutral fills, default opacities), label `typography`, per-power colors/opacities/flags, per-province canonical `unit`, `star`, `coasts`, `name`, `shortName` overrides, and 6 `coastTags` | `map_packs.style` JSONB |
| **Openings (`openings.json`, optional)** | Map-specific book opening lines (53 Spring 1901 lines for `europe_1901`) | `map_packs.openings` JSONB |

### Backend & Frontend Hydration

- **Map Pack ID vs. Scenario ID**: `"europe_1901"` identifies the **map resource**, whereas `"standard_1901"` remains the **scenario preset ID** in `backend/scenarios/presets.py` and existing Supabase `games` rows.
- **`MapStore` Protocol (`backend/storage/map_store.py`)**: Defines `list_manifests`, `get_manifest`, `get_nodes`, `get_geometry_bytes`, `get_style_bytes`, `get_openings_bytes`, and `get_art_asset`. Phase 1 ships `LocalFileMapStore` (reading `MAPS_DIR`, defaulting to repo-root `maps/`, with path-traversal guards) and serves layers via `GET /api/maps/*` (`backend/api/maps.py`).
- **`<MapPackProvider>` (`frontend/src/map/`)**: Mounted in `main.tsx` to load the active pack via `mapPackLoader.ts`, assemble derived `provinceGeometry`, `MapLayout`, `flagDirection`, and `seaShortNames` via `buildMapLayout.ts`, and expose `useMapPack()`, `getPowerMeta()`, and `getAllPowers()`. Vitest suites hydrate synchronously from disk via `src/test/loadMapPackFromDisk.ts`.

---

## Layout vs. Style Separation

Map authors define **one** canonical coordinate layout in `style.json` rather than tuning separate presets per piece style:

- **One Canonical Style Layout (`style.json` + `buildMapLayout.ts`)**: All five piece styles (`classic`, `seated`, `compact`, `flags`, `nameplate`) bind onto one canonical placement table (`unit`, `star`, `name`, `coasts`, `shortName`). Switching piece styles changes visuals without moving labels or stars.
- **Declarative `PieceStyleSpec` (`frontend/src/components/pieces/pieceStyleSpec.ts`)**: Each style declares `unitAnchor` (`'unit'` vs. `'name'`, with split-coast fleets using `coastPositions`), `starAnchor` (`'star'` vs. `'unit'`), `pieceCarriesStar` (`seated`, `nameplate`), scales, and `replacesOccupiedName`.
- **Derived Flag Orientation (`computeFlagDirection`)**: Derives right (`1`) vs. left (`-1`) per unit anchor dynamically at load time from `(unit, name, viewBox.width)` so flags avoid overlapping province labels or overflowing the map edge.
- **Retired Hardcoded Modules**: `europeMapGeometry.ts`, `mapLayouts.ts`, `openings.ts`, `mapNameTypography.ts`, `impassableShapes.ts`, `AUTHENTIC_NAMES_SVG`, and Python's hardcoded `PROVINCES` table have all been retired into `maps/europe_1901/`.

---

## Backend & Frontend Decoupling (Phase 2 — #481)

Phase 2 ([#481](https://github.com/mjyousif/traitorous/issues/481)) generalizes both backend and frontend away from Europe 1901 assumptions:

1. **Open Nation Identifiers (`PowerId = str`)**: Replaced the closed 7-member `Power` enum in `backend/domain/board.py` and `frontend/src/types/diplomacy.ts` with open `PowerId` strings hydrated from `nodes.json` + `style.json`, parameterizing turn order, stats/awards, press channels, order progress, standings, timeline charts, and lobby seat pickers.
2. **Instance-Scoped `BoardTopology`**: Replaced module-level `PROVINCES` / `SEAS_BY_COAST` globals with immutable per-map `BoardTopology` (`backend/engine/topology/{board,registry}.py`) threaded through reachability, legality/blunder validation, order helpers, secrecy, and AI/default orders.
3. **Dynamic DATC Adjudication**: Synthesizes and registers `diplomacy.Map` in memory (`backend/engine/topology/diplomacy_map.py`) instead of hardcoding `diplomacy.Game()` `"standard"`, reading victory threshold (`manifest.victoryCenters`) and start turn (`manifest.startSeason`, `manifest.startYear`) from the active Map Pack.
4. **Match `map_id` Persistence & Multi-Map Frontend**: Added `map_id` (defaulting to `"europe_1901"`) to `GameState`, `MultiplayerGameSummary`, `LobbyGameRow`, `CreateGameRequest`, presets, and `public.multiplayer_games` (Create Campaign remains hardcoded to `'europe_1901'` until [#292](https://github.com/mjyousif/traitorous/issues/292)). Upgraded `mapPackStore.tsx` for multi-map rendering (`MiniMap`, `PowerFlag`, `GameBrowserRow`) and renamed `EuropeMap` -> `GameMap` with native land/sea borders, `seaFill` backdrop, and striped `NativeImpassableLayer` fallbacks.

---

## Frontend Decoupling & Creator Studio (Phase 3 — #482)

Phase 3 ([#482](https://github.com/mjyousif/traitorous/issues/482)) builds an interactive browser **Map & Nation Creator Studio**:

- **Planar Node-Graph Editor**: Place/edit `LAND`, `COAST`, `SEA`, and `IMPASSABLE` nodes, split coasts, supply centers, and adjacency edges with real-time planar edge-crossing guards (`nodes.json`).
- **Procedural Border Polygon Generator**: Synthesize non-overlapping province polygons matching graph adjacencies with optional manual vertex refinement (`geometry.json`).
- **Art Layer Uploader & Alignment Controls**: Upload SVG or raster PNG/WebP `background`/`foreground` art overlays and custom `<defs>` to Supabase Storage / GCS (`art/`).
- **Interactive Style & Nation Editors**: Drag/scale anchors for stars, labels, coast tags, and units (`style.json`); configure custom nations (`PowerId`, colors, opacities, flags, home centers, starting units); playtest live in Sandbox and publish for multiplayer matches.

---

## Persistence & Object Storage Strategy

- **`SupabaseMapStore` (Phase 2 — #481)**: Implements the `MapStore` protocol backed by:
  - **Postgres JSONB (`map_packs` table)**: Stores manifest metadata (`id`, `slug`, `name`, `author_id`, `is_public`, `power_count`, `sc_count`, `victory_centers`) alongside `nodes`, `geometry`, `style`, and `openings` JSONB columns, locked down via RLS (`service_role` writes, controlled read policies).
  - **Supabase Storage (`map-assets` bucket) / GCS**: Serves SVG and raster (`PNG`/`WebP`) art overlays and flag files via HTTP URLs with ETag/Cache-Control headers instead of embedding binary blobs in Postgres JSONB.
- **History Deduplication**: Match `GAME_HISTORY` snapshots omit static Map Pack blobs (`geometry`, `art`, `style`) so resolved turns never duplicate cartography payloads.

---

## Phased Roadmap & Current Status

| Phase | Scope | Status | Reference |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Single canonical `MapLayout`, declarative `PieceStyleSpec`, derived `flagDirection` | **Implemented** | [#456](https://github.com/mjyousif/traitorous/issues/456), [Map Renderer](../frontend/map-renderer.md) |
| **Phase 1** | Extract Europe 1901 into standalone 4-layer Map Pack (`maps/europe_1901/`), `MapStore` protocol, `/api/maps/*`, `<MapPackProvider>`, self-contained SVG art & flags | **Implemented** | [#480](https://github.com/mjyousif/traitorous/pull/480), [#201](https://github.com/mjyousif/traitorous/issues/201) |
| **Phase 2** | Open `PowerId`, `BoardTopology`, dynamic `diplomacy.Map`, `map_id` on matches, `SupabaseMapStore` (Postgres JSONB + Supabase Storage / GCS) | Planned | [#481](https://github.com/mjyousif/traitorous/issues/481) |
| **Phase 3** | Interactive Map & Nation Creator Studio UI (planar graph editor, procedural borders, art uploader, style & flag editors, publish flow) | Planned | [#482](https://github.com/mjyousif/traitorous/issues/482) |

---

## Invariants

- **Invariant**: Every map defines **one** canonical layout (`unit`, `star`, `name`, `coasts`); piece styles vary strictly through `PieceStyleSpec` rather than per-style coordinate presets.
- **Invariant**: `flagDirection` is derived from `(unit, name, viewBox.width)` geometry at load time rather than stored statically in `style.json`.
- **Invariant**: All SVG art files (`background.svg`, `foreground.svg`, `flags/*.svg`) are self-contained, XML-valid `<svg viewBox="...">` documents with any required `<defs>` (`#filter848`, `#impassableStripes`) embedded cleanly so they render both standalone and inside `<MapPackProvider>`.
- **Invariant**: `standard_1901` retains 100% DATC rules and visual parity; `/api/maps/*` stays read-only behind `saved_sandbox_guard` in Phase 1.
