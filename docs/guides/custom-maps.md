# Authoring, Validating & Seeding Custom Map Packs

This guide explains how **Traitorous** packages playable maps and nation rosters as standalone **4-layer Map Packs**, how to author and validate custom packs locally, and how Map Packs are seeded and served via Supabase and Cloud Run.

For the underlying architectural design and roadmap, see [Map- & Nation-Agnostic Engine Architecture](../architecture/map-agnostic-engine.md).

## Contents

- [1. Map Pack Directory Layout](#1-map-pack-directory-layout)
- [2. Layer Schemas & Validation Rules](#2-layer-schemas--validation-rules)
- [3. Minimal Custom Map Example](#3-minimal-custom-map-example)
- [4. Local Validation, Runtime Env Vars & Seeding](#4-local-validation-runtime-env-vars--seeding)
- [5. Testing Custom Maps](#5-testing-custom-maps)
- [6. Current UI Scope & Next Milestones](#6-current-ui-scope--next-milestones)

---

## 1. Map Pack Directory Layout

Every bundled map lives under `maps/<map_id>/` at the repository root:

```
maps/<map_id>/
├── manifest.json          # Metadata, viewBox, victory threshold, starting turn, layer paths
├── nodes.json             # Layer 1: powers, provinces, adjacencies, starting units
├── geometry.json          # Layer 2: SVG province borders, coastPaths, hitPaths, impassableShapes
├── style.json             # Layer 4: theme colors, typography, power palettes, canonical placements
├── openings.json          # Optional opening lines (defaults to {"openings": []} if omitted)
└── art/                   # Layer 3 (optional): self-contained SVGs or PNG/WebP overlays & flags
    ├── background.svg
    ├── foreground.svg
    ├── defs.svg
    └── flags/
        └── <power>.svg
```

- **Map ID format**: `^[a-z0-9_-]{1,64}$` (enforced by `storage/map_store.py` and `public.multiplayer_games` / `public.map_packs` SQL `CHECK` constraints).
- **Default pack**: [`maps/europe_1901/`](../../maps/europe_1901) (`DEFAULT_MAP_ID = "europe_1901"`) is the reference 7-power, 76-province pack.

---

## 2. Layer Schemas & Validation Rules

All JSON files use **camelCase** keys mapped to Pydantic v2 models via `_CamelModel` in [`backend/domain/map_pack.py`](../../backend/domain/map_pack.py) and TypeScript interfaces in [`frontend/src/types/mapPack.ts`](../../frontend/src/types/mapPack.ts).

### `manifest.json` (`MapManifest`)

| Key | Type | Notes |
| :--- | :--- | :--- |
| `schemaVersion` | `number` | Currently `1` (must be `>= 1`). |
| `id` | `string` | Matches folder name and `^[a-z0-9_-]{1,64}$`. |
| `version` | `string` | Semantic version (`"1.0.0"`). Controls `BoardTopology` cache invalidation in `engine/topology/registry.py`. |
| `name` | `string` | Display name returned by `/api/maps` and search results. |
| `viewBox` | `{ x, y, width, height }` | SVG coordinate space (`x`, `y` default `0`). |
| `victoryCenters` | `number` | Supply center threshold for a solo victory (default `18`). |
| `startSeason` | `"Spring" \| "Fall"` | Starting season when a new game initializes on this map. |
| `startYear` | `number` | Starting year (supports historical eras prior to 1000 AD; `adjudicator/translator.py` zero-pads keys as `f"{s_abbr}{year:04d}{p_abbr}"`). |
| `layers` | `object` | Relative paths for `nodes`, `geometry`, `style`, optional `openings`, and `art` (`defs`, `background`, `foreground`, each `{ kind: "svg" \| "image", asset }`). |

### Node Layer (`nodes.json` / `NodeLayer`)

- **`powers`**: Non-empty list with at least **2** unique `PowerIdentity` entries (`id`, `name`, `shortName`, `adjective`). Every `id` is validated as a `PowerId` matching `^[A-Z][A-Z0-9_]{1,31}$` in [`backend/domain/board.py`](../../backend/domain/board.py).
- **`provinces`**: Map keyed by 3-character uppercase province code (`^[A-Z0-9]{3}$`, matching `prov.id`). Each `ProvinceNodeDef` defines:
  - `name`: Display name
  - `type`: `"LAND"` | `"COAST"` | `"SEA"` | `"IMPASSABLE"`
  - `isSupplyCenter`: `boolean`
  - `homePower`: Declared `PowerId` or `null`
  - `coasts`: Split-coast suffixes such as `["NC", "SC"]` (empty array `[]` otherwise)
  - `armyAdj`: Adjacent province codes for armies
  - `fleetAdj`: Map of adjacencies keyed by `""` (normal coast/sea) or split-coast code (`"NC"`, `"SC"`, `"EC"`), supporting `"PROV/COAST"` slash notation
- **`startingUnits`**: Array of `{ id, power, unitType ("A"|"F"), province, coast? }`, validated against declared `powers` and `provinces`.

### SVG Border Layer (`geometry.json` / `GeometryLayer`)

- **`provinces`**: `{ path, hitPath?, coastPaths? }` keyed by province ID.
- **`impassableShapes`**: List of `{ id, kind: "path" | "polygon", geometry, transform? }` drawn by `MiniMap` (`ImpassableLand.tsx`) and native renderers.

### Art Layer (`art/`, Optional)

- Allowed extensions: `.svg`, `.png`, `.webp` only (strictly enforced by `map_store.py`, `supabase_map_store.py`, and the Supabase `map-assets` bucket's 5 MiB / MIME policy). Paths with `..` or `\` are rejected with `400`.
- Standalone SVG files (`background.svg`, `foreground.svg`, `flags/*.svg`) must be self-contained XML-valid `<svg viewBox="...">` documents with any required `<defs>` embedded cleanly.
- **Native Rendering Fallback**: When a Map Pack omits `art.background` / `art.foreground` (or sets `style.theme.renderNativeBorders: true`), `GameMap` automatically draws a solid `seaFill` backdrop (`StaticBackgroundLayer`), solid land borders / dashed sea borders (`ProvincePolygon`), and hatched `IMPASSABLE` terrain (`NativeImpassableLayer`).

### Style Layer (`style.json` / `StyleLayer`)

- **`theme`**: `parchment`, `neutralFill`, `neutralHoverFill`, `seaFill`, `defaultFillOpacity`, `defaultHoverOpacity`, `defaultShiftOpacity`, plus optional native border/stripe settings (`renderNativeBorders`, `borderColor`, `borderWidth`, `seaBorderColor`, `seaBorderWidth`, `seaBorderDasharray`, `impassableStripeColor`, `impassableStripeOpacity`).
- **`typography`**: Map keyed by `ProvinceType` (`LAND`, `COAST`, `SEA`, `IMPASSABLE`) specifying `{ fontStyle, fontWeight, uppercase, halo }`.
- **`powers`**: Map keyed by `PowerId` specifying `{ color, fillColor, borderColor, lightBg, flag?, uiColor?, fillOpacity?, hoverOpacity?, shiftOpacity? }`.
- **`provinces`**: Canonical coordinate layout keyed by province ID (`{ unit: [x, y], star?: [x, y], coasts?: { [coast]: [x, y] }, name?: { x, y, angle, size, spacing?, wrap? }, shortName?: string }`). `flagDirection` is derived dynamically at load time in `frontend/src/map/buildMapLayout.ts`.
- **`coastTags`**: Optional `{ id, text, svg }[]`.

### Openings Layer (`openings.json`, Optional)

- Optional `OpeningsLayer` (`{ openings: OpeningDef[] }`). If `manifest.layers.openings` is omitted, `/api/maps/<map_id>/openings` returns `{"openings": []}` and the Spring openings panel hides automatically on non-matching turns/packs.

---

## 3. Minimal Custom Map Example

A minimal pack requires only JSON files under `maps/<map_id>/`—no custom artwork is required:

```json
// maps/mini_sea/manifest.json
{
  "schemaVersion": 1,
  "id": "mini_sea",
  "version": "1.0.0",
  "name": "Mini Sea",
  "viewBox": { "x": 0, "y": 0, "width": 400, "height": 300 },
  "victoryCenters": 2,
  "startSeason": "Spring",
  "startYear": 431,
  "layers": {
    "nodes": "nodes.json",
    "geometry": "geometry.json",
    "style": "style.json",
    "art": {}
  }
}
```

Ensure every declared power in `nodes.json` has a matching entry in `style.json`'s `powers`, every province in `nodes.json` has valid boundary paths in `geometry.json` and a `unit` anchor in `style.json`, and adjacencies are symmetric so `engine/topology/diplomacy_map.py` compiles cleanly without `map_obj.error`.

---

## 4. Local Validation, Runtime Env Vars & Seeding

### Validate Local Map Packs (`--dry-run`)

```bash
uv run python scripts/seed_maps.py --dry-run
```

This validates `manifest.json`, `nodes.json`, `geometry.json`, `style.json`, `openings.json`, and collects `art/` files across all packs under `maps/` without contacting Supabase.

### Seed or Sync to Supabase

```bash
# Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment
uv run python scripts/seed_maps.py                 # Seed all maps/ packs
uv run python scripts/seed_maps.py --map my_pack   # Seed a specific map ID
```

`scripts/seed_maps.py` is idempotent:
1. Uploads each file under `art/` to Supabase Storage bucket `map-assets` at `<map_id>/<rel_path>` with `x-upsert: true`.
2. Calls `SupabaseMapStore.upsert_map_pack(...)` targeting `/rest/v1/map_packs?on_conflict=id` with `Prefer: resolution=merge-duplicates,return=minimal`, bumping `updated_at`.

Both the GitHub Actions deploy job (`.github/workflows/ci.yml`) and manual deploy scripts (`scripts/deploy.ps1`, `scripts/deploy.sh`) run `scripts/seed_maps.py` automatically when `VITE_SUPABASE_URL`/`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured so repo-bundled `maps/europe_1901/` stays updated in Supabase on every deploy.

### Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `MAP_STORE_BACKEND` | `auto` | Selects `MapStore` implementation: `local` forces `LocalFileMapStore`, `supabase` forces `SupabaseMapStore`, and `auto` uses `SupabaseMapStore(fallback=LocalFileMapStore)` when Supabase persistence is enabled. |
| `MAPS_DIR` | repo `maps/` | Overrides the filesystem root scanned by `LocalFileMapStore`. |
| `MAP_CACHE_TTL_SECONDS` | `300.0` | In-memory cache TTL (seconds) in `SupabaseMapStore` before re-querying PostgREST/Storage. Set `0` to disable TTL caching. |
| `MAP_ASSETS_BASE_URL` | unset | Optional public CDN/GCS base URL (`<base>/<map_id>/<asset_path>`) overriding Supabase Storage `/storage/v1/object/map-assets` fetches. |

---

## 5. Testing Custom Maps

Backend tests already verify custom non-European maps end-to-end:
- [`backend/tests/unit/engine/topology/test_diplomacy_map.py`](../../backend/tests/unit/engine/topology/test_diplomacy_map.py): Compiles custom maps via `compile_map_text` and runs full DATC adjudication on non-1901 years and custom power IDs.
- [`backend/tests/integration/api/test_custom_map_match.py`](../../backend/tests/integration/api/test_custom_map_match.py): Creates a multiplayer match on a custom map (`aegean_int`), submits moves, adjudicates, and verifies `/api/maps/*` ETag caching.
- [`backend/tests/unit/storage/test_map_store.py`](../../backend/tests/unit/storage/test_map_store.py) & [`backend/tests/unit/storage/test_supabase_map_store.py`](../../backend/tests/unit/storage/test_supabase_map_store.py): Cover `LocalFileMapStore`, `SupabaseMapStore` TTL caching, path-traversal guards, upsert payloads, and local disk fallback.

---

## 6. Current UI Scope & Next Milestones

- **New Game Map Selection (`#292`)**: Although the engine, API, and frontend renderer support arbitrary `map_id` packs, the Create Campaign / Host Game dialog remains hardcoded to `europe_1901` (`DEFAULT_MAP_ID`); the user-facing map selector UI is tracked in [#292](https://github.com/mjyousif/traitorous/issues/292).
- **Interactive Creator Studio (`#482`, Phase 3)**: Browser-based graph editing, procedural border synthesis, art uploaders, and publishing workflows are planned in [#482](https://github.com/mjyousif/traitorous/issues/482).
