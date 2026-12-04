---
name: create-map
description: Autonomous workflow for designing, synthesizing Mode A/B/C borders, DATC-validating, and visually inspecting custom 4-layer Traitorous Map Packs using scripts/map_cli.py.
---

# Creating Custom Maps Autonomously (`create-map`)

Use `scripts/map_cli.py` to generate, validate, and visually inspect custom 4-layer Diplomacy maps before importing them into the Traitorous **Map Creator Studio (`File / AI` tab)** or saving under `maps/<map_id>/`.

## Rules That Must Never Break
1. **DATC Keywords**: Province IDs must be 3 uppercase alphanumeric characters (`^[A-Z0-9]{3}$`) and NEVER `THE`, `CUT`, `TSR`, `VIA`, or order keywords (`HOLD`, `MOVE`, `FROM`, `WITH`, `ARMY`, `FLEET`).
2. **Power IDs**: Must match `^[A-Z][A-Z0-9_]{1,31}$`, MUST NOT be 1 or 3 characters (e.g. use `UNITED_STATES`, never `USA`), and must never equal a province ID/name.
3. **Symmetric Adjacency & SC Rules**: `armyAdj` and `fleetAdj` must be mutual; `SEA` and `IMPASSABLE` provinces cannot hold supply centers or `armyAdj` links; `IMPASSABLE` connections use border-only visualization (`geometry` touch without `armyAdj`/`fleetAdj`).

## Recommended Agentic Loop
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
4. **Validate DATC + Border Fidelity** (iterate on `fix_hints` until `valid: true`):
   ```bash
   uv run python scripts/map_cli.py validate /tmp/my_map_built.json --strict-borders --json
   ```
5. **Render & inspect**:
   ```bash
   uv run python scripts/map_cli.py render /tmp/my_map_built.json --out /tmp/my_map_preview.png
   ```
   Inspect `/tmp/my_map_preview.png` (or `.svg`) to confirm readable shapes, zero dark holes, and well-placed labels/markers before handing the `.map-pack.json` to the user to import in Studio's `File / AI` tab.
