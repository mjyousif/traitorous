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
    Store --> Topo["BoardTopology +<br/>diplomacy.Map (adjudication)"]
    Store --> API["/api/maps/&lt;id&gt;/*<br/>versioned (?v=) layers and art"]
    API --> Client["mapPackLoader.ts → MapPackProvider<br/>(look picked by theme)"]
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
├── LICENSE, NOTICE        # Optional: the pack's own licence, when it differs from the repo's AGPL-3.0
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
- **Licensing**: a pack whose geometry or art comes from elsewhere keeps that source's licence. Put its `LICENSE` and a `NOTICE` (source, licence, what was changed) in the pack's folder and credit it in [ATTRIBUTION.md](../../ATTRIBUTION.md). `europe_1901` is derived from godip's classical map and is GPL-3.0. Building on it is fine, but the result is GPL-3.0 too and credits godip. These files sit beside the layers and are not served or seeded.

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
| `layers` | `object` | Relative paths for `nodes`, `geometry`, `style`, optional `openings`, and `art` (`defs`, `background`, `overlay`, `foreground`, each `{ kind: "svg" \| "image", asset }`; `overlay` is a texture drawn over the province fills). |
| `skins` | `MapSkinDef[]` | Optional looks (at most 8): `{ id, name, themes?, art?, style? }`, each drawn for the interface themes it names in `themes`. `art` slots replace the pack's; `style` patches `theme`, `typography` and `powers` only. Checked against `style.json` when the manifest is read. See [Map Looks](../features/map-looks.md). The Map Studio does not keep looks. |
| `defaultSkin` | `string \| null` | The look for every theme no look names; must be one of `skins`. Omitted means the pack's own art and style. |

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

- Allowed extensions: `.svg`, `.png`, `.webp` only (strictly enforced by `map_store.py`, `supabase_map_store.py`, and the **private** Supabase `map-assets` bucket's 5 MiB / MIME policy—`public = false`, with no public read policy since `20261221000000_private_map_assets_bucket.sql`). Paths with `..` or `\` are rejected with `400`. All map art—including unpublished drafts—is served through authorized `GET /api/maps/{map_id}/art/{asset_path}`, which enforces `_readable(map_id, current_user)` (`404` for non-owners on drafts, `private, no-store` for owners).
- **Two-Slot Performance Rule**: Author `background.svg` with all gradients, blurs, rivers, and grain, then bake `art/background.webp` at 2× via `python scripts/map_cli.py bake-art maps/<map_id>` (or automatically in Map Studio when uploading an SVG background) and point `manifest.json` `layers.art.background` at `{"kind": "image", "asset": "art/background.webp"}`. Keep `art/foreground.svg` as filter-free live SVG (`map_validator.py` rejects `<filter>` elements with `LIVE_SVG_FILTER`). Avoid full-board `overlay` textures (`OVERLAY_ART_PERF` warning); bake texture into `background.webp` instead.
- Standalone SVG files (`background.svg`, `foreground.svg`, `flags/*.svg`) must be self-contained XML-valid `<svg viewBox="...">` documents with any required `<defs>` embedded cleanly. Studio uploads take colours and fonts from attributes or inline `style`, not `<style>` blocks (in Illustrator, export with Styling set to Inline Style or Presentation Attributes).
- **Native Rendering Fallback**: When a Map Pack omits `art.background` / `art.foreground` (or sets `style.theme.renderNativeBorders: true`), `GameMap` automatically draws a solid `seaFill` backdrop (`StaticBackgroundLayer`), solid land borders / dashed sea borders (`ProvincePolygon`), and hatched `IMPASSABLE` terrain (`NativeImpassableLayer`).

### Style Layer (`style.json` / `StyleLayer`)

- **`theme`**: `parchment`, `neutralFill`, `neutralHoverFill`, `seaFill`, `defaultFillOpacity`, `defaultHoverOpacity`, `defaultShiftOpacity`, plus optional native border/stripe settings (`renderNativeBorders`, `borderColor`, `borderWidth`, `seaBorderColor`, `seaBorderWidth`, `seaBorderDasharray`, `impassableStripeColor`, `impassableStripeOpacity`), an optional `seaBackdrop`, `impassableFill` (the open sea's colour in the background art, which the lobby's mini maps draw under the sea in place of the art), and an optional arrow style `arrows: { widthScale, wobble, halo, opacity, supportDasharray }`, and an optional `territoryWash: { width, opacity }` that washes each power's colour inward from its frontier (see [Style Options for Map Looks](../frontend/map-renderer.md#style-options-for-map-looks)).
- **`typography`**: Map keyed by `ProvinceType` (`LAND`, `COAST`, `SEA`, `IMPASSABLE`) specifying `{ fontStyle, fontWeight, uppercase, halo }`, plus optional `abbreviationSize`, `abbreviationSpacing`, `fontFamily` (a CSS font-family list), and `color` / `haloColor` (the names' ink and halo; the `COAST` values also restyle the coast tags).
- **`powers`**: Map keyed by `PowerId` specifying `{ color, fillColor, borderColor, lightBg, flag?, uiColor?, fillOpacity?, hoverOpacity?, shiftOpacity?, pattern?, arrowColor?, washColor? }`; `pattern` is hatching over the fill (`{ angle, spacing, width, color?, opacity }`) and `arrowColor` the colour of the power's move arrows, and `washColor` the colour of its territory wash (default `fillColor`).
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
- [`backend/tests/unit/engine/topology/test_diplomacy_map.py`](../../backend/tests/unit/engine/topology/test_diplomacy_map.py): Compiles custom maps via `compile_map_text` and runs full DATC adjudication on non-1901 years and custom power IDs.
- [`backend/tests/integration/api/test_custom_map_match.py`](../../backend/tests/integration/api/test_custom_map_match.py): Creates a multiplayer match on a custom map (`aegean_int`), submits moves, adjudicates, and verifies `/api/maps/*` ETag caching.
- [`backend/tests/unit/storage/test_map_store.py`](../../backend/tests/unit/storage/test_map_store.py) & [`backend/tests/unit/storage/test_supabase_map_store.py`](../../backend/tests/unit/storage/test_supabase_map_store.py): Cover `LocalFileMapStore`, `SupabaseMapStore` TTL caching, path-traversal guards, upsert payloads, and local disk fallback.

---

## 6. Interactive Map & Nation Creator Studio (`#482`)

> [!NOTE]
> The Studio UI and `/api/studio/maps/*` endpoints are gated behind `ENABLE_MAP_STUDIO` (default `false` in production, `true` in local dev launchers). Toggle it at runtime in Cloud Run (`gcloud run services update traitorous --update-env-vars ENABLE_MAP_STUDIO=true`), GitHub Actions (`vars.ENABLE_MAP_STUDIO`), or Terraform (`enable_map_studio = true`) with no container rebuild. In production, art, `defs.svg` and flag uploads (the flag designer included) stay off unless `backend/copyright_agent.json` names a registered DMCA agent: see [Art uploads and the DMCA agent](../features/terms-of-service.md#art-uploads-and-the-dmca-agent). See [Runtime Feature Flags](../architecture/feature-flags.md).

The browser-based **Map & Nation Creator Studio** (`/studio` and `/studio/<map_id>`) allows creators to author, validate, playtest, and publish custom 4-layer Map Packs directly from the Lobby (`Map Studio`) or the top-bar account menu (`Map Creator Studio`):

1. **Planar Province Node-Graph (`Nodes`)**: Place `LAND`, `COAST`, `SEA`, and `IMPASSABLE` nodes, toggle Supply Centers and home powers, configure split coasts (`NC`/`SC`/`EC`), and draw/edit `army` / `fleet` / `both` (and `border`-only for impassable regions) edges with real-time planar edge-crossing prevention and live `python-diplomacy` keyword/naming guards.
2. **Procedural Border Synthesis & Natural Worlds (`Borders`)**: Synthesize a terrain-first **Natural World** (`Archipelago`, `Inland Sea`, or `Continent`) using Lloyd-relaxed `d3-delaunay` Voronoi + `simplex-noise` heightmaps with automatic single-basin sea cleanup, auto-detected DATC split coasts (`NC`/`SC`/`EC`/`WC`), and exact polygon-derived adjacencies (`0` missing, `0` phantom). Or run graph-based border synthesis (`Organic` micro-mesh with multi-polygon enclave holes, or `Voronoi`) alongside the live Canonical Border Fidelity & Board Legality audit, Polylabel anchors, and shared-vertex dragging.
3. **Optional Artwork & Stage Import (`Art`)**: Leave `art` empty for clean zero-art native rendering (`voidFill` off-map backdrop + opaque `seaFill`/`neutralFill` polygons), or upload/paste/export per-stage JSON/`.svg` assets (validated for magic bytes and SVG XSS/XXE safety: shapes, text, gradients, patterns, masks and filters only, with no scripts, event handlers, DOCTYPE, animation or `<style>` blocks, and every link and `url()` reference must point inside the SVG as `#id`, since map art is drawn inline in the page) with pan/scale/opacity/blend alignment controls and AI cartography prompts. Studio validates all art, flag, and skin refs (`backend/api/studio.py`): `svg` refs must be relative `art/*.svg` paths (never external URLs), and `image` refs must be relative `.png`/`.webp` paths or `https://` URLs (`http://`, `//`, `data:`, `javascript:`, and `/api/` refs are rejected). `_art_url` (`backend/api/maps.py`) likewise drops external SVGs, non-HTTPS images, and `/api/` refs.
4. **Style & Marker Placement (`Style`)**: Drag unit anchors, SC stars, dislodged anchors, coast markers, and rotatable/wrappable province labels directly on the canvas, and tune `theme` colors and per-terrain typography.
5. **Custom Nations & Flags (`Nations`)**: Define custom powers (`PowerId`, names, colors), design procedural SVG flags or upload custom flag files, configure `startSeason` / `startYear` / `victoryCenters`, and assign starting units.
6. **DATC Validation, Playtest & Publish (`Publish`)**: Run full server DATC map compilation (`POST /api/studio/maps/validate`), launch a live Solo Sandbox playtest (`POST /api/studio/maps/{map_id}/playtest`), publish to the Lobby (`POST /api/studio/maps/{map_id}/publish`), and host multiplayer matches directly on published custom maps from the **Host New Multiplayer Game** dialog.

> [!IMPORTANT]
> **Node-graph rules lock & safe versioning**: Once at least one multiplayer match (`PUBLIC` or `PRIVATE`, active or finished) references a custom `map_id`, its rules fingerprint (`nodes.json` plus `victoryCenters`, `startSeason`, and `startYear`) is locked and the pack cannot be deleted (`409` `MAP_IN_USE`; unpublish to hide it from new lobbies). Visual edits (`geometry`, `style`, `art`, `openings`, display `name`) still save in place — validated first on `PUT` whenever `is_public = true` (`422` if invalid). Changing nodes or rules returns `409` `RULES_LOCKED`; Studio surfaces a banner with a one-click **Fork as New Version** action that clones the unsaved edits into `<id>_v2` as a new private draft. Solo sandboxes and unpromoted drafts never trigger the lock, so a map can be deleted while they still use it. Such a game stays with its owner, who can delete it, but opening it answers `404`. Code that walks many games reads maps with `find_topology` (`None` for a deleted map) rather than `get_topology`, so one such game never fails the others.

Opening `/studio/<map_id>` (including **Return to Studio** after a playtest) shows a placeholder starter draft until that map loads. Until the load settles, Save, Playtest, Validate, Publish, Host, Revert and Delete stay disabled and the document hook refuses saves, publishes and uploads, so none of them can create or publish the placeholder as a new map.

### Manual Modes (A / B / C) vs. File / AI Workspace

The Studio toolbar provides two dedicated modes:
- **Manual** (6-stage authoring: `Nodes`, `Borders`, `Art`, `Style`, `Nations`, `Publish`):
  - **Mode A (`Graph-First Organic`)**: Micro-mesh organic borders routed cleanly around curved-planar crossing edges (crossed segments show a non-blocking warning toast instead of rejecting edges).
  - **Mode B (`Silhouette -> Auto-Graph`)**: Paint Land / Sea / Impassable directly with the in-canvas **Terrain Brush** or upload an SVG/PNG silhouette (`#00ff00` Land, `#0000ff` Sea, `#ff0000` Peak), then subdivide and infer symmetric graph edges automatically.
  - **Mode C (`Silhouette + Edge-Locked`)**: Subdivide the terrain silhouette while enforcing every canonical edge (`0` phantom borders, `0` dark unclaimed voids).
- **File / AI** (Blueprint & Agentic Studio):
  - Configure map scale (`Powers`, `Provinces`, `Victory Centers`, target Mode A/B/C) to copy a structured AI brief or autonomous CLI command.
  - Import/export `.map-pack.json` bundles, stage JSONs, labeled `.svg` geometry, or terrain silhouettes and synthesize Mode A/B/C borders in one click.
  - Inspect combined DATC + Canonical Border Fidelity metrics and copy a structured JSON fix prompt back into your LLM or agent.

### Standalone Agentic CLI (`scripts/map_cli.py`)

External tools and autonomous agents can build, validate, and preview custom maps headless from the terminal (see [`.agents/skills/create-map/SKILL.md`](../../.agents/skills/create-map/SKILL.md)):

```bash
uv run python scripts/map_cli.py scaffold --id my_map --name "My Theater" --out my_map.json
uv run python scripts/map_cli.py build-borders my_map.json --mode A --out packed.map-pack.json
uv run python scripts/map_cli.py validate packed.map-pack.json --strict-borders --json
uv run python scripts/map_cli.py render packed.map-pack.json --out preview.png
```
