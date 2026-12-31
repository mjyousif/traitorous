# Authoring, Validating & Seeding Custom Map Packs

This guide explains how **Traitorous** packages playable maps and nation rosters as standalone **4-layer Map Packs**, how to author and validate custom packs locally, and how Map Packs are seeded and served via Supabase and Cloud Run.

For the underlying architectural design and roadmap, see [Map- & Nation-Agnostic Engine Architecture](../architecture/map-agnostic-engine.md).

```mermaid
flowchart LR
    subgraph Author
        Hand["Hand-written JSON<br/>maps/&lt;map_id&gt;/"]
        CLI["scripts/map_cli.py<br/>scaffold · build-borders · validate · render"]
        Studio["Map Creator Studio<br/>/studio (ENABLE_MAP_STUDIO)"]
    end
    Hand --> Seed["scripts/seed_maps.py<br/>--dry-run validates"]
    CLI --> Hand
    Seed -->|"map_packs row + map-assets bucket"| Supa[("Supabase")]
    Studio -->|"POST/PUT /api/studio/maps<br/>validate · publish"| Store
    Supa --> Store["MapStore<br/>SupabaseMapStore (kept until the pack changes)<br/>→ LocalFileMapStore fallback"]
    Hand -->|"MAP_STORE_BACKEND=local / no Supabase"| Store
    Store --> Topo["BoardTopology →<br/>godip-bridge (adjudication)"]
    Store --> API["/api/maps/&lt;id&gt;/*<br/>versioned (?v=) layers and art"]
    API --> Client["mapPackLoader.ts → MapPackProvider<br/>(look picked by the player)"]
```

## Contents

- [1. Map Pack Directory Layout](#1-map-pack-directory-layout)
- [2. Layer Schemas & Validation Rules](#2-layer-schemas--validation-rules)
- [3. Minimal Custom Map Example](#3-minimal-custom-map-example)
- [4. Local Validation, Runtime Env Vars & Seeding](#4-local-validation-runtime-env-vars--seeding)
- [5. Testing Custom Maps](#5-testing-custom-maps)
- [6. Interactive Map & Nation Creator Studio (`#482`)](#6-interactive-map--nation-creator-studio-482)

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
├── LICENSE, NOTICE        # Optional: the pack's own license, when it differs from the repo's AGPL-3.0
└── art/                   # Layer 3 (optional): baked raster backgrounds, filter-free SVGs & flags
    ├── background.svg     # Authoring source (with blurs/gradients/grain)
    ├── background.webp    # Built 2x raster served in gameplay (map_cli.py bake-art)
    ├── foreground.svg     # Live filter-free SVG borders/coastlines
    ├── defs.svg
    └── flags/
        └── <power>.svg
```

- **Map ID format**: `^[a-z0-9_-]{1,64}$` (enforced by `storage/map_store.py` and `public.multiplayer_games` / `public.map_packs` SQL `CHECK` constraints).
- **Default pack**: [`maps/europe_1901/`](../../maps/europe_1901) (`DEFAULT_MAP_ID = "europe_1901"`) is the reference 7-power, 76-province pack.
- **Licensing**: a pack whose geometry or art comes from elsewhere keeps that source's license. Put its `LICENSE` and a `NOTICE` (source, license, what was changed) in the pack's folder and credit it in [ATTRIBUTION.md](../../ATTRIBUTION.md). `europe_1901` is derived from godip's classical map and is GPL-3.0. Building on it is fine, but the result is GPL-3.0 too and credits godip. These files sit beside the layers and are not served or seeded.

---

## 2. Layer Schemas & Validation Rules

All JSON files use **camelCase** keys mapped to Pydantic v2 models via `_CamelModel` in [`backend/domain/map_pack.py`](../../backend/domain/map_pack.py) and TypeScript interfaces in [`frontend/src/types/mapPack.ts`](../../frontend/src/types/mapPack.ts). The Pydantic models are the schema: a field without a default there is needed, and a pack that misses one is refused when it loads.

| Part | Needed | Optional |
| :--- | :--- | :--- |
| `manifest.json` | `id`, `name`, `viewBox` (`width`, `height`), `layers` (`nodes`, `geometry`, `style`) | `schemaVersion`, `version`, `victoryCenters`, `startSeason`, `startYear`, `layers.openings`, `layers.art`, `layers.flags`, `skins`, `defaultSkin` |
| `nodes.json` | `powers` (at least 2), `provinces` (`id`, `name`, `type`), `startingUnits` | `isSupplyCenter`, `homePower`, `coasts`, `armyAdj`, `fleetAdj` of a province (without them no unit can move there) |
| `geometry.json` | `provinces` | `impassableShapes`, `crop` |
| `style.json` | `theme` (may be `{}`), `typography` (`fontStyle`, `fontWeight`, `uppercase`, `halo` of each type), `powers` (`color` of each), `provinces` (`unit` of each) | Everything else |
| `art/`, `openings.json` | Nothing | All of it |
| A look in `skins` | `id`, `name` | `art`, `style` |

A look that paints its land needs more: see [Painted land](../features/map-looks.md#painted-land). A misspelled key is an error in a look's `style`, but `style.json` itself ignores it, so check the spelling when an option seems to do nothing.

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
| `startYear` | `number` | Starting year. Any whole number works, so an ancient theater can open in 431. |
| `layers` | `object` | Relative paths for `nodes`, `geometry`, `style`, optional `openings`, and `art` (`defs`, `background`, `overlay`, `foreground`, each `{ kind: "svg" \| "image", asset }`; `overlay` is a texture drawn over the province fills; `light`, `borders`, `snowSpring`, `snowFall` and `snowWinter` are for a look with [painted land](../features/map-looks.md#painted-land)). |
| `skins` | `MapSkinDef[]` | Optional looks (at most 8): `{ id, name, art?, style? }`, any of which the player can pick, with any interface theme. `art` slots replace the pack's; `style` patches `theme` and `typography` only. Checked against `style.json` when the manifest is read. See [Map Looks](../features/map-looks.md). The Map Studio does not keep looks. |
| `defaultSkin` | `string \| null` | The look every player starts on; must be one of `skins`. Omitted means the first. |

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
- **`crop`** (optional): the region of the world a Map Studio map was cut from, so Studio can redraw its borders later. Leave it out of hand-built packs. See [What a Saved Map Keeps](../architecture/map-studio-world-crop.md#6-what-a-saved-map-keeps).

### Art Layer (`art/`, Optional)

- Allowed extensions: `.svg`, `.png`, `.webp` only (strictly enforced by `map_store.py`, `supabase_map_store.py`, and the **private** Supabase `map-assets` bucket's 5 MiB / MIME policy—`public = false`, with no public read policy since `20261221000000_private_map_assets_bucket.sql`). Paths with `..` or `\` are rejected with `400`. All map art—including unpublished drafts—is served through authorized `GET /api/maps/{map_id}/art/{asset_path}`, which enforces `_readable(map_id, current_user)` (`404` for non-owners on drafts, `private, no-store` for owners).
- **Two-Slot Performance Rule**: Author `background.svg` with all gradients, blurs, rivers, and grain, then bake `art/background.webp` at 2× via `python scripts/map_cli.py bake-art maps/<map_id>` and point `manifest.json` `layers.art.background` at `{"kind": "image", "asset": "art/background.webp"}`. Keep `art/foreground.svg` as filter-free live SVG (`map_validator.py` rejects `<filter>` elements with `LIVE_SVG_FILTER`). Avoid full-board `overlay` textures (`OVERLAY_ART_PERF` warning); bake texture into `background.webp` instead.
- Standalone SVG files (`background.svg`, `foreground.svg`, `flags/*.svg`) must be self-contained XML-valid `<svg viewBox="...">` documents with any required `<defs>` embedded cleanly.
- **Native Rendering Fallback**: When a Map Pack omits `art.background` / `art.foreground` (or sets `style.theme.renderNativeBorders: true`), `GameMap` automatically draws a solid `seaFill` backdrop (`StaticBackgroundLayer`), solid land borders / dashed sea borders (`ProvincePolygon`), and hatched `IMPASSABLE` terrain (`NativeImpassableLayer`).

### Style Layer (`style.json` / `StyleLayer`)

- **`theme`**: `parchment`, `neutralFill`, `neutralHoverFill`, `seaFill`, `defaultFillOpacity`, `defaultHoverOpacity`, `defaultShiftOpacity`, plus optional native border/stripe settings (`renderNativeBorders`, `borderColor`, `borderWidth`, `seaBorderColor`, `seaBorderWidth`, `seaBorderDasharray`, `impassableStripeColor`, `impassableStripeOpacity`), an optional `voidFill` (the color behind the whole board when the pack has no `background` art), an optional `seaBackdrop`, `impassableFill` (the open sea's color in the background art, which the lobby's mini maps draw under the sea in place of the art), and an optional arrow style `arrows: { widthScale, wobble, halo, opacity, supportDasharray }`, and an optional `territoryWash: { width, opacity }` that washes each power's color inward from its frontier, and optional `countryTones: { land?, edge?, arrow? }` that set how light and how colorful each country is drawn (see [One color for each country](../features/map-looks.md#one-color-for-each-country)). `landPaint`, `landBorders`, `highlights` and `supplyPin` belong to painted looks (see [Style Options for Map Looks](../frontend/map-renderer.md#style-options-for-map-looks)).
- **`typography`**: Map keyed by `ProvinceType` (`LAND`, `COAST`, `SEA`, `IMPASSABLE`) specifying `{ fontStyle, fontWeight, uppercase, halo }`, plus optional `abbreviationSize`, `abbreviationSpacing`, `fontFamily` (a CSS font-family list), and `color` / `haloColor` / `haloWidth` (the names' ink and halo; the `COAST` ink also restyles the coast tags), `sizeScale`, `letterSpacing`, `supplyCenter` (how supply centers' names differ) and `curved` (each name along its placement's `bend`).
- **`powers`**: Map keyed by `PowerId` specifying `{ color, flag?, flagDesign?, pattern? }`. `color` (`#rrggbb`) is the one color the country has: its land, arrows and panel color are all worked out from it. `pattern` is hatching over its land (`{ angle, spacing, width, color?, opacity }`). `flag` names an art file and `flagDesign` is a flag picked in Studio's designer, which wins when both are set.
- **`provinces`**: Canonical coordinate layout keyed by province ID (`{ unit: [x, y], star?: [x, y], coasts?: { [coast]: [x, y] }, name?: { x, y, angle, size, spacing?, wrap?: { after, leading, size2?, spacing2? } }, shortName?: string }`). `flagDirection` is derived dynamically at load time in `frontend/src/map/buildMapLayout.ts`.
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

Ensure every declared power in `nodes.json` has a matching entry in `style.json`'s `powers`, every province in `nodes.json` has valid boundary paths in `geometry.json` and a `unit` anchor in `style.json`, and adjacencies are symmetric. `scripts/map_cli.py validate maps/mini_sea` checks all of it and asks the rules engine whether it can play the map (see [What the rules engine checks](../backend/map-data.md#what-the-rules-engine-checks)).

### Give a map several looks

Looks are pack data, so a map gets them from its `manifest.json` and `art/` alone, with no code change. Two looks are enough for the **Map style** choice to appear in Display Settings on that map's boards:

```json
"skins": [
  {
    "id": "night",
    "name": "Bronze night",
    "art": { "light": { "kind": "image", "asset": "art/light.webp" } },
    "style": {
      "theme": {
        "neutralFill": "#3f3226",
        "landPaint": { "washWidth": 12 },
        "countryTones": {
          "land": { "lightness": 0.35, "keep": 0.18, "chroma": 0.74 },
          "edge": { "lightness": 0.4, "keep": 0.2, "chroma": 0.84 }
        }
      }
    }
  },
  { "id": "day", "name": "Marble day" }
],
"defaultSkin": "night"
```

- **Tones, fonts, arrows, highlights and supply pins** need no art. Each country keeps the one `color` of `style.json` in every look.
- **[Painted land](../features/map-looks.md#painted-land)** needs an image `background` and an image `light` (gray relief, where mid gray changes nothing). `borders`, the snow pictures and `light.tileSize` are optional.
- **The art is the work.** `scripts/build_map_table.py` paints Europe only: its terrain is fitted to that board's provinces. Another map brings its own pictures.
- **One pick for all maps**: choosing a look on one map replaces the pick made on another.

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
uv run python scripts/seed_maps.py --map my_pack   # Seed a specific map ID (repeatable)
uv run python scripts/seed_maps.py --maps-dir path/to/maps   # Seed from another folder
```

`scripts/seed_maps.py` is idempotent:
1. Uploads each file under `art/` to Supabase Storage bucket `map-assets` at `<map_id>/<rel_path>` with `x-upsert: true`.
2. Calls `SupabaseMapStore.upsert_map_pack(...)` targeting `/rest/v1/map_packs?on_conflict=id` with `Prefer: resolution=merge-duplicates,return=minimal`, bumping `updated_at`.

The GitHub Actions deploy job (`.github/workflows/ci.yml`) runs `scripts/seed_maps.py` automatically when `VITE_SUPABASE_URL`/`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured so repo-bundled `maps/europe_1901/` stays updated in Supabase on every deploy.

### Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `MAP_STORE_BACKEND` | `auto` | Selects `MapStore` implementation: `local` forces `LocalFileMapStore`, `supabase` forces `SupabaseMapStore`, and `auto` uses `SupabaseMapStore(fallback=LocalFileMapStore)` when Supabase persistence is enabled. |
| `MAPS_DIR` | repo `maps/` | Overrides the filesystem root scanned by `LocalFileMapStore`. |
| `CUSTOM_MAPS_DIR` | `backend/.local_maps/` | Where Studio drafts and published maps are kept when Supabase persistence is off. |
| `MAP_CACHE_TTL_SECONDS` | `300.0` | How often (seconds) `SupabaseMapStore` re-reads a pack's `updated_at`. Layers and art stay in memory until it moves (see [Caching & Pack Versions](../architecture/map-agnostic-engine.md#caching--pack-versions)). Set `0` to disable caching. |
| `MAP_ASSETS_BASE_URL` | unset | Optional public CDN/GCS base URL (`<base>/<map_id>/<asset_path>`) overriding backend-only Supabase Storage `/storage/v1/object/map-assets` fetches (the bucket itself is private; clients always read via `/api/maps/{id}/art/*`). |
| `ENABLE_MAP_STUDIO` | `false` (`true` in local dev launchers) | Runtime feature flag enabling `/studio`, Studio UI entry points, and `/api/studio/maps/*` (exposed via `GET /api/features`; returns `404` on Studio routes when disabled). A hosted server refuses art uploads (`403`) unless `backend/copyright_agent.json` names a registered DMCA agent. |

---

## 5. Testing Custom Maps

Backend tests already verify custom non-European maps end-to-end:
- [`backend/tests/unit/engine/topology/test_custom_maps.py`](../../backend/tests/unit/engine/topology/test_custom_maps.py): Plays a small custom map from its first turn, in 431, to a win, and one whose IDs read like order words.
- `godip-bridge/internal/board`: Checks in Go how a map becomes a graph, every reason to refuse one, and many random maps that must never crash the rules engine.
- [`backend/tests/integration/api/test_custom_map_match.py`](../../backend/tests/integration/api/test_custom_map_match.py): Creates a multiplayer match on a custom map (`aegean_int`), submits moves, adjudicates, and verifies `/api/maps/*` ETag caching.
- [`backend/tests/unit/storage/test_map_store.py`](../../backend/tests/unit/storage/test_map_store.py) & [`backend/tests/unit/storage/test_supabase_map_store.py`](../../backend/tests/unit/storage/test_supabase_map_store.py): Cover `LocalFileMapStore`, `SupabaseMapStore` TTL caching, path-traversal guards, upsert payloads, and local disk fallback.

---

## 6. Interactive Map & Nation Creator Studio (`#482`)

> [!NOTE]
> The Studio UI and `/api/studio/maps/*` endpoints are gated behind `ENABLE_MAP_STUDIO` (default `false` in production, `true` in local dev launchers). Toggle it at runtime in Cloud Run (`gcloud run services update traitorous --update-env-vars ENABLE_MAP_STUDIO=true`), GitHub Actions (`vars.ENABLE_MAP_STUDIO`), or Terraform (`enable_map_studio = true`) with no container rebuild. See [Runtime Feature Flags](../architecture/feature-flags.md).

The browser-based **Map & Nation Creator Studio** (`/studio` and `/studio/<map_id>`) allows creators to author, validate, playtest, and publish custom 4-layer Map Packs directly from the Lobby (`Map Studio`) or the top-bar account menu (`Map Creator Studio`):

1. **Pick a region (`Crop`)**: Drag a box on the world map. Every new map starts here.
2. **Prepare coastline (`Silhouette`)**: Choose the coastline detail and reference guides. Click **Continue to Studio** right away (with zero seed nodes) to open `Borders` and draw provinces directly on the map, or optionally place seed nodes first to auto-divide initial borders.
3. **Adjust the graph (`Nodes`)**: Rename and move provinces, set terrain (`LAND`, `COAST`, `SEA`, `IMPASSABLE`), split coasts (`NC`/`SC`/`EC`/`WC`), and edit `army`, `fleet` or `both` links. Crossing links show a warning rather than being refused, and a name that two provinces, or a province and a nation, share is an error.
4. **Draw or generate borders (`Borders`)**: Use the **Magnetic Border Tool** (`Draw Land`, `Draw Sea`, `Draw Impassable`) to click individual points or **click-and-hold to drag a continuous trail of points** around a territory while Studio live-traces along nearby coastlines, rivers, country/state borders, map edges, and neighboring provinces (hold `Alt` or toggle `Straight` for straight segments; hold `Space` or `Shift`, or switch temporarily to `Select`, to pan without losing placed points). Connecting back to the first point (clicking it, or dragging back onto it and releasing) clips the shape to the locked coastline, fits it flush against neighbors (or carves into them in `Carve` mode), places its Polylabel anchor, updates touching links, and selects it for inline naming and Supply Center setup. The optional **Auto-Generate Helper** remains available to divide seeded provinces automatically, and the Canonical Border Fidelity card compares drawn borders against graph links. The outer coastline never moves.
5. **Place markers (`Style`)**: Drag units, stars, dislodged units, coast markers and labels, set the theme colors and lettering, and use **Auto-fit labels** to place, size, angle and wrap names around their territory centers. It avoids label-to-label overlaps; names may extend across territory borders. Label sizes range from 13 to 16; review individual settings afterward.
6. **Create nations (`Nations`)**: Name and color each power, design its flag, set home centers, starting units, the start date and the victory target.
7. **Check, playtest and publish (`Publish`)**: Run the full server check (`POST /api/studio/maps/validate`), playtest in a solo sandbox (`POST /api/studio/maps/{map_id}/playtest`), publish to the lobby (`POST /api/studio/maps/{map_id}/publish`) and host a match on the map.

Studio takes no uploads: a map is drawn from its borders and colors. Art that an older map already has keeps loading, and its references are still checked on save (`svg` must be a relative `art/*.svg` path, `image` a relative `.png`/`.webp` path or an `https://` URL). See [Cropping a Map from the World](../architecture/map-studio-world-crop.md) for how the crop, coastline and borders work.

> [!IMPORTANT]
> **Node-graph rules lock & safe versioning**: Once at least one multiplayer match (`PUBLIC` or `PRIVATE`, active or finished) references a custom `map_id`, its rules fingerprint (`nodes.json` plus `victoryCenters`, `startSeason`, and `startYear`) is locked and the pack cannot be deleted (`409` `MAP_IN_USE`; unpublish to hide it from new lobbies). Visual edits (`geometry`, `style`, `art`, `openings`, display `name`) still save in place — validated first on `PUT` whenever `is_public = true` (`422` if invalid). Changing nodes or rules returns `409` `RULES_LOCKED`; Studio surfaces a banner with a one-click **Fork as New Version** action that clones the unsaved edits into `<id>_v2` as a new private draft. Solo sandboxes and unpromoted drafts never trigger the lock, so a map can be deleted while they still use it. Such a game stays with its owner, who can delete it, but opening it answers `404`. Code that walks many games reads maps with `find_topology` (`None` for a deleted map) rather than `get_topology`, so one such game never fails the others.

Opening `/studio/<map_id>` (including **Return to Studio** after a playtest) shows a placeholder until that map loads. Until the load settles, Save, Playtest, Validate, Publish, Host, Revert and Delete stay disabled and the document hook refuses saves and publishes, so none of them can create or publish the placeholder as a new map.

### Standalone Agentic CLI (`scripts/map_cli.py`)

External tools and autonomous agents can build, validate, and preview custom maps headless from the terminal (see [`.agents/skills/create-map/SKILL.md`](../../.agents/skills/create-map/SKILL.md)):

```bash
uv run python scripts/map_cli.py scaffold --id my_map --name "My Theater" --out my_map.json
uv run python scripts/map_cli.py build-borders my_map.json --mode A --out packed.map-pack.json
uv run python scripts/map_cli.py validate packed.map-pack.json --strict-borders --json
uv run python scripts/map_cli.py render packed.map-pack.json --out preview.png
```

The CLI builds maps for the repository (`maps/<map_id>/`). Studio does not import its output.
