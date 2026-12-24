# Map- & Nation-Agnostic Engine Architecture

This document defines the architecture for transforming **Traitorous** from a hardcoded 1901 European Diplomacy implementation into a variant-agnostic platform supporting custom maps, custom nations, and procedural board geometry (tracking [#201](https://github.com/mjyousif/traitorous/issues/201), building on [#456](https://github.com/mjyousif/traitorous/issues/456), Phase 1 in [#480](https://github.com/mjyousif/traitorous/pull/480), and Phase 2 in [#481](https://github.com/mjyousif/traitorous/issues/481) / [#502](https://github.com/mjyousif/traitorous/pull/502)). For hands-on schema and CLI instructions, see [Authoring, Validating & Seeding Custom Map Packs](../guides/custom-maps.md).

## Contents

- [Architectural Goal & Layer Boundary](#architectural-goal--layer-boundary)
- [4-Layer Map Pack Resource Model (Phase 1)](#4-layer-map-pack-resource-model-phase-1)
- [Layout vs. Style Separation](#layout-vs-style-separation)
- [Backend & Frontend Decoupling (Phase 2 — #481)](#backend--frontend-decoupling-phase-2--481)
- [Creator Studio (Phase 3 — #482)](#creator-studio-phase-3--482)
- [Persistence & Object Storage Strategy](#persistence--object-storage-strategy)
- [Caching & Pack Versions](#caching--pack-versions)
- [Phased Roadmap & Current Status](#phased-roadmap--current-status)
- [Invariants](#invariants)

---

## Architectural Goal & Layer Boundary

Every subsystem—rules engine, DATC adjudicator, SVG renderer, lobby mini-map, and persistence—reads a declarative **Map Pack** (`maps/<map_id>/` via `LocalFileMapStore`, or Postgres JSONB + Supabase Storage / CDN via `SupabaseMapStore`) rather than hardcoding Europe 1901 constants in Python or TypeScript. Visual piece styling remains completely decoupled from map data via **`PieceStyleSpec`**.

```mermaid
flowchart TB
    Manifest["MapManifest + 4-Layer Map Pack (nodes, geometry, art, style, openings)"]

    subgraph Storage["Storage Layer (MapStore Protocol)"]
        LocalFS["LocalFileMapStore (maps/{map_id}/ — fallback & dev)"]
        SupabaseDB["SupabaseMapStore: public.map_packs JSONB (Phase 2)"]
        ObjectStore["Supabase Storage map-assets / MAP_ASSETS_BASE_URL (Phase 2)"]
    end

    subgraph Backend["Backend Engine"]
        MapsAPI["Maps Router (/api/maps/* + ETag cache)"]
        Topology["BoardTopology & Dynamic diplomacy.Map (Phase 2)"]
        Adjudicator["Validator & Zero-Padded DATC Adjudicator (Phase 2)"]
    end

    subgraph Frontend["Frontend Renderer"]
        Provider["MapPackProvider, useActiveMapSync & useMapPackById"]
        StyleSpec["PieceStyleSpec (Rendering & Anchor Rules)"]
        Renderer["GameMap, MiniMap, PowerFlag & Sidebars"]
        Creator["Map & Nation Creator Studio (Phase 3)"]
    end

    LocalFS --> MapsAPI
    SupabaseDB --> MapsAPI
    ObjectStore --> MapsAPI
    Manifest --> MapsAPI
    MapsAPI --> Provider
    Provider --> Renderer
    StyleSpec --> Renderer
    Topology --> Adjudicator
    Creator -.-> MapsAPI
```

---

## 4-Layer Map Pack Resource Model (Phase 1)

All map data lives under `maps/<map_id>/` (with [`maps/europe_1901/`](../../maps/europe_1901) as the bundled reference pack) validated by Pydantic v2 contracts (`backend/domain/map_pack.py`) and synchronized TypeScript types (`frontend/src/types/mapPack.ts`):

| Layer / File | Contents | Storage Target (Phase 2) |
| :--- | :--- | :--- |
| **`manifest.json`** | `schemaVersion`, `id` (`"europe_1901"`), `viewBox`, `victoryCenters`, `startSeason`/`startYear`, layer/art references, and optional looks (`skins`, `defaultSkin`; see [Map Looks](../features/map-looks.md)) | `map_packs` metadata columns |
| **Node Layer (`nodes.json`)** | Playable powers (`id`, `name`, `shortName`, `adjective`), provinces (`id`, `name`, `type`, `isSupplyCenter`, `homePower`, `coasts`, `armyAdj`, `fleetAdj`), and `startingUnits` | `map_packs.nodes` JSONB |
| **SVG Border Layer (`geometry.json`)** | Per-province clickable border `path`, island `hitPath`, split `coastPaths`, and `impassableShapes` for lobby mini-maps | `map_packs.geometry` JSONB |
| **Art Layer (`art/`, optional)** | Self-contained `background.svg`, `foreground.svg`, optional `defs.svg` and overlay texture, and flag SVGs (`art/flags/*.svg`); loader also supports `.png`/`.webp` raster URLs | Supabase Storage (`map-assets`) / `MAP_ASSETS_BASE_URL` |
| **Style Layer (`style.json`)** | Map `theme` (`seaFill`, neutral fills, native border/stripe tokens), label `typography`, per-power colors/opacities/flags, per-province canonical `unit`, `star`, `coasts`, `name`, `shortName` overrides, and `coastTags` | `map_packs.style` JSONB |
| **Openings (`openings.json`, optional)** | Map-specific book opening lines (53 Spring 1901 lines for `europe_1901`) | `map_packs.openings` JSONB |

### Backend & Frontend Hydration

- **Map Pack ID vs. Scenario ID**: `"europe_1901"` (`DEFAULT_MAP_ID`) identifies the **map resource**, whereas `"standard_1901"` remains the **scenario preset ID** in `backend/scenarios/presets.py`.
- **`MapStore` Protocol (`backend/storage/map_store.py`)**: Defines `list_manifests`, `get_manifest`, `get_nodes`, `get_geometry_bytes`, `get_style_bytes`, `get_openings_bytes`, `get_art_asset`, and `get_pack_version`. `get_map_store()` selects `LocalFileMapStore` or `SupabaseMapStore(fallback=local)` based on `MAP_STORE_BACKEND` (`auto` | `local` | `supabase`) and exposes read-only `GET /api/maps/*` endpoints with SHA-256 `ETag`s, versioned URLs and the cache headers in [Caching & Pack Versions](#caching--pack-versions) (`backend/api/maps.py`).
- **`<MapPackProvider>` & Multi-Map Store (`frontend/src/map/mapPackStore.tsx`)**: Maintains an external store (`packsById`, `activeMapId`), hydrates `/api/maps/<map_id>` via `mapPackLoader.ts` (`ensureMapPackLoaded`, `activateMapPack`, `useMapPack`, `useMapPackById`), and exposes `getPowerMeta()` / `getAllPowers()`. Vitest suites hydrate `europe_1901` synchronously from disk in `src/test/setup.ts`.

---

## Layout vs. Style Separation

Map authors define **one** canonical coordinate layout in `style.json` rather than tuning separate presets per piece style:

- **One Canonical Style Layout (`style.json` + `buildMapLayout.ts`)**: All pieces (`compact` in the Default theme, and theme pieces `kriegsspiel` / `bubble`) bind onto one canonical placement table (`unit`, `star`, `name`, `coasts`).
- **Declarative `PieceStyleSpec` (`frontend/src/components/pieces/pieceStyleSpec.ts`)**: Each style declares `body` (`'disc' | 'block' | 'bubble'`), shared `baseSize` (`0.65`, scaled by the player's Unit size slider), and `markers` (`'standard' | 'inkBrass' | 'glass'`).
- **Retired Hardcoded Modules**: `europeMapGeometry.ts`, `mapLayouts.ts`, `openings.ts`, `mapNameTypography.ts`, `impassableShapes.ts`, `AUTHENTIC_NAMES_SVG`, and Python's hardcoded `PROVINCES` table have all been retired into `maps/europe_1901/`.

---

## Backend & Frontend Decoupling (Phase 2 — #481)

Phase 2 ([#481](https://github.com/mjyousif/traitorous/issues/481), PR [#502](https://github.com/mjyousif/traitorous/pull/502)) generalizes both backend and frontend away from Europe 1901 assumptions:

1. **Open Nation Identifiers (`PowerId`)**: Replaced the closed 7-member `Power` enum in [`backend/domain/board.py`](../../backend/domain/board.py) (`PowerId = str`, validated against `^[A-Z][A-Z0-9_]{1,31}$`) and [`frontend/src/types/diplomacy.ts`](../../frontend/src/types/diplomacy.ts) (`PowerId` / `Power` alias) with dynamic power rosters hydrated from `nodes.json` + `style.json`, parameterizing turn order, stats/awards, search, profiles, press channels, order progress, standings, timeline charts, and lobby seat pickers.
2. **Instance-Scoped `BoardTopology` (`engine/topology/`)**: Replaced module-level `PROVINCES` / `SEAS_BY_COAST` globals with immutable per-map `BoardTopology` instances (`backend/engine/topology/board.py`) cached per `map_id` via `get_topology(map_id)` (`backend/engine/topology/registry.py`, explicitly invalidated by Studio write endpoints via `invalidate_topology(map_id)`) and threaded through reachability, legality/blunder validation, order helpers, secrecy, campaign stats, and AI/default orders.
3. **Dynamic DATC Adjudication (`diplomacy_map.py`)**: Synthesizes dpjudge `.map` text (`compile_map_text`) and registers in-memory `diplomacy.Map` instances keyed by `traitorous:<map_id>:<sha256[:12]>` (`register_diplomacy_map`, populating `MAP_CACHE` / `CONVOYS_PATH_CACHE`), reading `victoryCenters` and `startSeason`/`startYear` from the active Map Pack. `backend/engine/adjudicator/translator.py` zero-pads year keys (`f"{s_abbr}{year:04d}{p_abbr}"`) so pre-1000 AD eras (e.g. `431` -> `S0431M`) match `diplomacy.Game.result_history`.
4. **Match `map_id` Persistence & Multi-Map Frontend**: Added `map_id` (defaulting to `"europe_1901"`) to `GameState`, `MultiplayerGameSummary`, `LobbyGameRow`, `CreateGameRequest`, presets, search hits, and `public.multiplayer_games` (`20261202010000_map_packs_and_game_map_id.sql`). On the New Game page, players select any published map via the map picker (`BasicsSection.tsx`). On the frontend, `mapPackStore.tsx` caches packs per `map_id`, `useActiveMapSync` switches the workspace pack across views (`sandbox`/`multiplayer` vs `lobby`/`profile`/`settings`), `useMapPackById` hydrates lobby `MiniMap` / `GameBrowserRow` cards independently, and `GameMap.tsx` draws solid `seaFill`, native borders (`renderNativeBorders`), and striped `NativeImpassableLayer` fallbacks when custom SVGs are omitted.

---

## Creator Studio (Phase 3 — #482)

Phase 3 ([#482](https://github.com/mjyousif/traitorous/issues/482)) builds an interactive browser **Map & Nation Creator Studio**:

- **Planar Node-Graph Editor**: Place/edit `LAND`, `COAST`, `SEA`, and `IMPASSABLE` nodes, split coasts, supply centers, and adjacency edges with real-time planar edge-crossing guards (`nodes.json`).
- **Procedural Border Polygon Generator**: Synthesize non-overlapping province polygons matching graph adjacencies with optional manual vertex refinement (`geometry.json`).
- **Art Layer Uploader & Alignment Controls**: Upload SVG or raster PNG/WebP `background`/`foreground` art overlays and custom `<defs>` to Supabase Storage (`art/`).
- **Interactive Style & Nation Editors**: Drag/scale anchors for stars, labels, coast tags, and units (`style.json`); configure custom nations (`PowerId`, colors, opacities, flags, home centers, starting units); playtest live in Sandbox and publish for multiplayer matches.

---

## Persistence & Object Storage Strategy

- **`SupabaseMapStore` (`backend/storage/supabase_map_store.py`)**: Implements the `MapStore` protocol backed by:
  - **Postgres JSONB (`public.map_packs`)**: Stores manifest metadata (`id`, `schema_version`, `version`, `name`, `author_id`, `is_public`, `power_count`, `sc_count`, `victory_centers`, `view_box`, `start_season`, `start_year`, `art_manifest`, `has_openings`, and the map's looks in `skins` and `default_skin`) alongside `nodes`, `geometry`, `style`, and `openings` JSONB columns, locked down via revoked `anon`/`authenticated` grants and `service_role`-only RLS.
  - **Single-Column Reads & TTL Cache**: `list_manifests()` selects metadata columns only (`is_public=eq.true`), and layer fetches read one column at a time (`nodes`, `geometry`, `style`, or `openings`) into memory (`storage/map_pack_cache.py`), kept until the pack's version moves (see [Caching & Pack Versions](#caching--pack-versions)), with transparent fallback to `LocalFileMapStore`.
  - **Supabase Storage (`map-assets` bucket) / `MAP_ASSETS_BASE_URL`**: Serves `.svg`, `.png`, and `.webp` art overlays and flag files (5 MiB limit) without embedding binary blobs in Postgres JSONB.
  - **Deploy-Time Synchronization (`scripts/seed_maps.py`)**: Idempotently uploads art (`x-upsert: true`) and upserts `public.map_packs` (`on_conflict=id`, bumping `updated_at`), automatically invoked on deploy by `.github/workflows/ci.yml` when Supabase credentials are configured.
- **Art Uploads Move the Version**: art lives in Storage, apart from its `map_packs` row, so `upload_art_asset` (`storage/supabase_map_assets.py`) also bumps the row's `updated_at`. The seed uploads art before it upserts the row, whose upsert sets `updated_at` itself.
- **History Deduplication**: Match `GAME_HISTORY` / `game_phases` snapshots omit static Map Pack blobs (`geometry`, `art`, `style`) so resolved turns never duplicate cartography payloads.

---

## Caching & Pack Versions

A changed map shows on the next page load after a deploy or a Studio publish, and an unchanged map costs a returning browser one small `304` (#586).

```mermaid
sequenceDiagram
    participant B as Browser cache
    participant API as /api/maps (Cloud Run)
    participant S as SupabaseMapStore memory
    participant DB as map_packs + map-assets
    B->>API: GET /api/maps/europe_1901 (If-None-Match)
    API->>S: get_pack_meta (re-read every MAP_CACHE_TTL_SECONDS)
    S-->>DB: select updated_at (only when the TTL lapsed)
    API-->>B: 304, or manifest with every URL ?v=<version> (no-cache)
    B->>B: layers and art at the same ?v= come from its cache (immutable)
    Note over B,API: version moved: new URLs, so the browser fetches them
    B->>API: GET /geometry?v=<new>
    API->>S: cached copy tagged with an older version? read again
    S-->>DB: select geometry
    API-->>B: 200, max-age=31536000, immutable
```

- **One version per pack**: `MapStore.get_pack_version` is a short token that changes whenever any layer or art file does: a hash of `map_packs.updated_at` in `SupabaseMapStore`, and of every file's path, size and modification time in `LocalFileMapStore`.
- **Headers**: the manifest is `public, no-cache` with an `ETag`. A layer or art request whose `?v=` is the current version is `public, max-age=31536000, immutable`; with no `v` or an old one it is `public, no-cache` (still answered, with an `ETag`). A draft is `private, no-store` everywhere.
- **Flags**: a flag is referenced from `style.json`, not the manifest, so `mapPackLoader.ts` adds the pack version it read from the manifest's layer URLs.
- **Server memory**: `SupabaseMapStore` keeps each layer and art file with the version it was read at and reads it again only when the version moves. Only the small metadata read (`updated_at`) follows `MAP_CACHE_TTL_SECONDS`, so a pack changed by a seed from another process shows within that TTL. A pack only the local fallback knows has no version and its copies lapse after the TTL. `MAP_CACHE_TTL_SECONDS=0` turns caching off.
- **Opening names**: `engine/openings_index.py` caches each map's opening book by map id and pack version, so a Studio edit shows without a restart, and never caches a failed read.
- **Hot gameplay path (`#789`)**: `get_topology(map_id)` checks `_TOPOLOGY_CACHE` before touching `MapStore` so `POST /api/order` never pays for `map_packs_meta` TTL refreshes (Studio write endpoints call `invalidate_topology(map_id)` directly), and `SupabaseMapStore`'s `httpx.Client` reuses `SUPABASE_KEEPALIVE_EXPIRY_SECONDS` from `storage.supabase_http`.

---

## Phased Roadmap & Current Status

| Phase | Scope | Status | Reference |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Single canonical `MapLayout`, declarative `PieceStyleSpec`, derived `flagDirection` | **Implemented** | [#456](https://github.com/mjyousif/traitorous/issues/456), [Map Renderer](../frontend/map-renderer.md) |
| **Phase 1** | Extract Europe 1901 into standalone 4-layer Map Pack (`maps/europe_1901/`), `MapStore` protocol, `/api/maps/*`, `<MapPackProvider>`, self-contained SVG art & flags | **Implemented** | [#480](https://github.com/mjyousif/traitorous/pull/480), [#201](https://github.com/mjyousif/traitorous/issues/201) |
| **Phase 2** | Open `PowerId`, `BoardTopology`, dynamic `diplomacy.Map`, `map_id` on matches, `SupabaseMapStore` (`public.map_packs` + `map-assets`), multi-map frontend, deploy sync | **Implemented** | [#481](https://github.com/mjyousif/traitorous/issues/481), [#502](https://github.com/mjyousif/traitorous/pull/502), [Custom Maps Guide](../guides/custom-maps.md) |
| **Phase 3** | Interactive Map & Nation Creator Studio UI (planar graph editor, procedural borders, art uploader, style & flag editors, publish flow) & UI map picker | **Implemented** (Studio gated behind `ENABLE_MAP_STUDIO`) | [#482](https://github.com/mjyousif/traitorous/issues/482), [#292](https://github.com/mjyousif/traitorous/issues/292) |

---

## Invariants

- **Invariant**: Every map defines **one** canonical layout (`unit`, `star`, `name`, `coasts`); piece styles vary strictly through `PieceStyleSpec` rather than per-style coordinate presets.
- **Invariant**: `flagDirection` is derived from `(unit, name, viewBox.width)` geometry at load time rather than stored statically in `style.json`.
- **Invariant**: All SVG art files (`background.svg`, `foreground.svg`, `flags/*.svg`) are self-contained, XML-valid `<svg viewBox="...">` documents with any required `<defs>` embedded cleanly so they render both standalone and inside `<MapPackProvider>`.
- **Invariant**: `map_id` strictly matches `^[a-z0-9_-]{1,64}$` and `PowerId` strictly matches `^[A-Z][A-Z0-9_]{1,31}$`.
- **Invariant**: Only a request naming a pack's current version (`?v=`, `get_pack_version`) may be cached for good, and the manifest that names it is always revalidated. Anything that changes a pack must move its version: a `map_packs` write bumps `updated_at`, and so does an art upload.
- **Invariant**: `public.map_packs` stays locked down to `service_role` only, and the `map-assets` Storage bucket is private (`public = false`, no public read policy since `20261221000000_private_map_assets_bucket.sql`). Browsers fetch map data and art exclusively through `/api/maps/*` (read-only behind `saved_sandbox_guard`), and `GET /api/maps/{map_id}/art/{asset_path}` enforces `_readable(map_id, current_user)` (`404` for non-owners on unpublished drafts, `private, no-store` for owners). Built-in repo packs (`maps/europe_1901/`) are re-synced on every deploy via `scripts/seed_maps.py`, and `standard_1901` retains 100% DATC rules and visual parity.
- **Invariant**: Production reads map packs from `public.map_packs` (`SupabaseMapStore`), never from `maps/` on disk, so a new `MapManifest` field requires a migration column, a write in `upsert_map_pack`, and a read in `MANIFEST_SELECT` / `manifest_from_row` (verified by `test_supabase_map_store.py` and `test_postgrest_live_map_packs.py`).
- **Invariant**: Custom map SVG renders inline, so uploads and coast tags are stored as markup rewritten from the parsed elements, never as the text sent (`security.map_assets.sanitize_*`). Only the elements in its allowlist are accepted (`<style>` blocks are not: use inline styles or attributes), and editor data such as `<metadata>` is left out. Every `href`/`src`, and `url()` reference must be a local `#id` (checked after stripping control characters), CSS that loads a URL another way (`image-set()`, `image()`, `src()`, escapes, unterminated `url(`) is refused, and event handlers are rejected. The page draws every SVG string through `components/ui/InlineSvg`, which applies the same element list (`map/cleanSvg.ts`) and is the only place that sets inner HTML. Studio validates that `svg` refs are relative `art/*.svg` paths and `image` refs are relative `.png`/`.webp` paths or `https://` URLs (`http://`, `//`, `data:`, `javascript:`, and `/api/` refs rejected), and `_art_url` drops external SVGs, non-HTTPS images, and `/api/` refs. The response CSP (`script-src 'self'`) is a backstop, not the primary defense.
