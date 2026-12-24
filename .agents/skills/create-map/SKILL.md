---
name: create-map
description: Autonomous workflow for designing high-detail 4-layer Traitorous Map Packs (public-domain Natural Earth + geoBoundaries GIS vector cartography or Mode A/B/C borders), DATC-validating, and visually inspecting with scripts/map_cli.py.
---

# Creating Custom Maps Autonomously (`create-map`)

Use `scripts/map_cli.py` to generate, validate, and visually inspect custom 4-layer Diplomacy maps before saving them under `maps/<map_id>/`. Players make maps in Map Creator Studio instead, which crops them from the world and imports no files (see [Cropping a Map from the World](../../../docs/architecture/map-studio-world-crop.md)).

## Rules That Must Never Break
1. **DATC Keywords**: Province IDs must be 3 uppercase alphanumeric characters (`^[A-Z0-9]{3}$`) and NEVER `THE`, `CUT`, `TSR`, `VIA`, or order keywords (`HOLD`, `MOVE`, `FROM`, `WITH`, `ARMY`, `FLEET`).
2. **Power IDs**: Must match `^[A-Z][A-Z0-9_]{1,31}$`, MUST NOT be 1 or 3 characters (e.g. use `UNITED_STATES`, never `USA`), and must never equal **any** province ID or full province `name` (`DUPLICATE_DATC_ALIAS` — e.g., name the Macedonian capital province `Pella`, not `Macedonia`).
3. **Symmetric Adjacency & SC Rules**: `armyAdj` and `fleetAdj` must be mutual; `SEA` and `IMPASSABLE` provinces cannot hold supply centers or `armyAdj` links; `IMPASSABLE` connections use border-only visualization (`geometry` touch without `armyAdj`/`fleetAdj`).
4. **Public-Domain Cartography**: For real-world theaters, source coastlines/islands/rivers from **Natural Earth** (`nvkelso/natural-earth-vector`, public domain) and **geoBoundaries** (`wmgeolab/geoBoundaries`, CC-BY 4.0) rather than tracing or scraping copyrighted maps.
5. **Credit Your Sources**: CC BY data such as geoBoundaries needs attribution. Write a `NOTICE` in the pack folder naming each dataset, its licence and what you changed (see `maps/ancient_greece/NOTICE`), and add the pack to the cartography section of `ATTRIBUTION.md`. Building on `maps/europe_1901/` is fine (the Lamplit look does), but its geometry and art come from godip under GPL-3.0, so anything made from them stays GPL-3.0: copy its `LICENSE`, credit godip in the new pack's `NOTICE`, and say what you changed.

## Recommended Workflow A: Real-World GIS Vector Cartography (Preferred for Historical Maps)
For `europe_1901`-grade coastlines, mountain-ridge borders, islands, and rivers, build the pack with Python + Shapely (`uv run --with shapely python ...`):
1. **Fetch Open GIS Data**:
   - Natural Earth 10m GeoJSON (`https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/`): `ne_10m_land.geojson`, `ne_10m_minor_islands.geojson`, `ne_10m_rivers_lake_centerlines.geojson`, and `ne_10m_admin_1_states_provinces.geojson`.
   - Where `admin_1` is too coarse (grouping multiple historical regions into one unit), fetch **geoBoundaries** `ADM2`/`ADM3` (`https://github.com/wmgeolab/geoBoundaries/raw/main/releaseData/gbOpen/<ISO3>/ADM3/geoBoundaries-<ISO3>-ADM3_simplified.geojson`).
2. **Project & Clip**:
   - Project `(lon, lat)` to viewBox with `cos(lat_center)` aspect correction so landmasses are not stretched; clip to frame and `simplify(0.45, preserve_topology=True)`.
3. **Partition Land & Sea Cleanly**:
   - **Prefer real administrative/watershed polygons over Voronoi**: Group `admin_1` regions where they match historical frontiers, and group `ADM2`/`ADM3` municipalities where finer historical subdivisions are needed. Never use straight-line Voronoi cuts on real-world theaters.
   - **Split strait-spanning regions by connected polygon components** rather than arbitrary rectangle/box cuts (and allow strait-spanning provinces like Byzantium/Constantinople where appropriate).
   - Keep province sizes balanced (split oversized peripheral regions rather than lumping neighboring countries into one giant province).
   - Clean municipality-union sliver holes via `unary_union(geoms).buffer(1.0).buffer(-1.0)` and strip interior rings with `area < 30.0` px².
   - Compute sea zones as `sea_cell.difference(land_union)` so every sea polygon hugs coastlines and excludes islands cleanly.
   - Filter micro-islets (`area < 6.0` px²) **before** computing adjacency (`ga.boundary.buffer(0.6).intersection(gb.boundary.buffer(0.6)).area >= 4.0`), plus explicit narrow-strait crossings (e.g., Bosporus).
4. **Generate 4-Layer Art & Flags (Two-Slot Runtime Pattern)**:
   - Use canonical slot filenames: `art/background.{svg,webp}`, `art/foreground.svg`, `art/flags/<power>.svg` (and for looks: `art/skins/<look>/background.{svg,webp}`, `art/skins/<look>/foreground.svg`).
   - `art/background.svg` → bake to `art/background.webp`: author sea radial gradient, lat/lon graticule, Gaussian coastal drop shadow, parchment land fill, rivers, and any paper grain/vignette in `art/background.svg`, then bake it at 2× (`kind: "image"`, `asset: "art/background.webp"` in `manifest.json`). Keep `background.svg` as the source.
   - `art/foreground.svg` (`kind: "svg"`): crisp 10m ink coastlines, compass rose, and title cartouche. Keep `foreground.svg` **free of `<filter>` elements** (`map_validator.py` rejects `LIVE_SVG_FILTER`) and vertex-lean (budget ≤ 18,000 path commands).
   - Avoid full-board translucent `overlay` layers (`grain.webp` etc.): bake paper texture into `background.webp` instead, because a full-board alpha overlay forces per-frame software compositing in Firefox without a GPU. Keep rotated SVG `<pattern>` fills minimal (they add Chrome CPU cost).
   - `art/flags/<power>.svg`: custom SVG emblems referenced in `style.json` under `powers.<ID>.flag`.

## Recommended Workflow B: Fictional / Studio Mode A / B / C
For fictional theaters or quick prototypes:
1. **Scaffold starter JSON**:
   ```bash
   uv run python scripts/map_cli.py scaffold --id my_map --name "My Theater" --powers 5 --provinces 30 --out /tmp/my_map.json
   ```
2. **Design geography & nodes**:
   - **Mode A (Graph-First Organic)**: Edit `nodes` + `nodePositions` directly in the JSON blueprint.
   - **Mode B / C (Geography-First Silhouette)**: Author a matching `silhouette.svg` (`#0000ff` Sea, `#00ff00` Land, `#ff0000` Impassable) and place `nodePositions` inside landmasses/seas.
3. **Synthesize borders**:
   ```bash
   # Mode A:
   uv run python scripts/map_cli.py build-borders /tmp/my_map.json --mode A --out /tmp/my_map_built.json
   # Mode B (auto-infer edges from subdivided silhouette):
   uv run python scripts/map_cli.py build-borders /tmp/my_map.json --mode B --silhouette /tmp/silhouette.svg --out /tmp/my_map_built.json
   # Mode C (strictly respect edges inside silhouette):
   uv run python scripts/map_cli.py build-borders /tmp/my_map.json --mode C --silhouette /tmp/silhouette.svg --out /tmp/my_map_built.json
   ```

## Validation, Baking & Visual Inspection (Both Workflows)
4. **Bake static background art to 2× WebP**:
   ```bash
   python scripts/map_cli.py bake-art maps/<map_id>
   ```
   (Needs `numpy`, Pillow, and `frontend/node_modules/playwright` with Chrome via `scripts/rasterize_svg.mjs`. Point `manifest.json` `layers.art.background` at `{"kind": "image", "asset": "art/background.webp"}`.)
5. **Validate DATC, Art Guardrails & Border Fidelity** (iterate on `fix_hints` until `valid: true`):
   ```bash
   uv run python scripts/map_cli.py validate maps/<map_id> --strict-borders --json
   ```
   Check that `nodes_outside_polygon` is empty (pay attention to islands with deep bays like Lesbos) and zero `LIVE_SVG_FILTER` errors / art perf warnings remain.
6. **Render & inspect**:
   ```bash
   uv run python scripts/map_cli.py render maps/<map_id> --out /tmp/my_map_preview.svg
   ```
   - Note: `map_cli.py render` renders `geometry.json` + `style.json` only (excluding `art/background.svg` and `art/foreground.svg`). For full visual inspection, composite `background.svg` + `geometry.json` + `foreground.svg` + labels and rasterize via `frontend/node_modules/playwright` (`channel: 'chrome'`) if Python `playwright` is not installed.
   - Inspect both full-canvas renders and zoomed-in crops of dense regions to confirm crisp coastlines, zero straight-line artifacts, zero sliver holes, and readable labels/markers.
