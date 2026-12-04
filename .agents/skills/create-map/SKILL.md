---
name: create-map
description: Autonomous workflow for designing high-detail 4-layer Traitorous Map Packs (public-domain Natural Earth GIS vector cartography or Mode A/B/C borders), DATC-validating, and visually inspecting with scripts/map_cli.py.
---

# Creating Custom Maps Autonomously (`create-map`)

Use `scripts/map_cli.py` to generate, validate, and visually inspect custom 4-layer Diplomacy maps before importing them into the Traitorous **Map Creator Studio (`File / AI` tab)** or saving under `maps/<map_id>/`.

## Rules That Must Never Break
1. **DATC Keywords**: Province IDs must be 3 uppercase alphanumeric characters (`^[A-Z0-9]{3}$`) and NEVER `THE`, `CUT`, `TSR`, `VIA`, or order keywords (`HOLD`, `MOVE`, `FROM`, `WITH`, `ARMY`, `FLEET`).
2. **Power IDs**: Must match `^[A-Z][A-Z0-9_]{1,31}$`, MUST NOT be 1 or 3 characters (e.g. use `UNITED_STATES`, never `USA`), and must never equal **any** province ID or full province `name` (`DUPLICATE_DATC_ALIAS` — e.g., name the Macedonian capital province `Pella`, not `Macedonia`).
3. **Symmetric Adjacency & SC Rules**: `armyAdj` and `fleetAdj` must be mutual; `SEA` and `IMPASSABLE` provinces cannot hold supply centers or `armyAdj` links; `IMPASSABLE` connections use border-only visualization (`geometry` touch without `armyAdj`/`fleetAdj`).
4. **Public-Domain Cartography**: For real-world theaters, source coastlines/islands/rivers from **Natural Earth** (`nvkelso/natural-earth-vector`, public domain) rather than tracing or scraping copyrighted maps.

## Recommended Workflow A: Real-World GIS Vector Cartography (Preferred for Historical Maps)
For `europe_1901`-grade coastlines, islands, and rivers, build the pack with Python + Shapely (`uv run --with shapely python ...`):
1. **Fetch Public-Domain GIS Data** (Natural Earth 10m GeoJSON):
   - `ne_10m_land.geojson`, `ne_10m_minor_islands.geojson`, `ne_10m_rivers_lake_centerlines.geojson` from `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/`.
2. **Project & Clip**:
   - Project `(lon, lat)` to viewBox with `cos(lat_center)` aspect correction so landmasses are not stretched; clip to frame and `simplify(0.45, preserve_topology=True)`.
3. **Partition Land & Sea Cleanly**:
   - Use multi-point Voronoi seeds per province with a smooth, invertible 2D sine/cosine warp (`segmentize(10.0)` + inverse warp) intersected with `land_union` for organic, curved inland borders.
   - Compute sea zones as `sea_cell.difference(land_union)` so every sea polygon hugs coastlines and excludes islands cleanly.
   - Filter micro-islets (`area < 6.0` px²) **before** computing adjacency (`ga.boundary.buffer(0.6).intersection(gb.boundary.buffer(0.6)).area >= 4.0`), plus explicit narrow-strait crossings (e.g., Bosporus).
4. **Generate 4-Layer Art & Flags**:
   - `art/background.svg`: sea radial gradient, lat/lon graticule, Gaussian coastal drop shadow, parchment land fill, and clipped Natural Earth rivers.
   - `art/foreground.svg`: crisp 10m ink coastlines, compass rose, and title cartouche.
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

## Validation & Visual Inspection (Both Workflows)
4. **Validate DATC + Border Fidelity** (iterate on `fix_hints` until `valid: true`):
   ```bash
   uv run python scripts/map_cli.py validate maps/<map_id> --strict-borders --json
   ```
   Check that `nodes_outside_polygon` is empty (pay attention to islands with deep bays like Lesbos).
5. **Render & inspect**:
   ```bash
   uv run python scripts/map_cli.py render maps/<map_id> --out /tmp/my_map_preview.svg
   ```
   - Note: `map_cli.py render` renders `geometry.json` + `style.json` only (excluding `art/background.svg` and `art/foreground.svg`). For full visual inspection, composite `background.svg` + `geometry.json` + `foreground.svg` + labels and rasterize via `frontend/node_modules/playwright` (`channel: 'chrome'`) if Python `playwright` is not installed.
   - Inspect the rendered PNG to confirm crisp coastlines, zero crossed chords or dark holes, and readable labels/markers.
