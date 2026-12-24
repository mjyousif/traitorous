# World Crop & Silhouette-First Map Maker Prototype

Architectural note for the decoupled **Natural Earth Region Cropper & Silhouette-First Map Maker** inside Map Creator Studio (`/studio` → **World Crop** tab). The user-facing **File / AI** upload tab has been removed from the Studio UI; CLI and backend map tooling remain intact for developer-created maps.

## Contents
- [1. Client-Side vs. Server-Side Decision](#1-client-side-vs-server-side-decision)
- [2. Decoupling & Bundle Isolation](#2-decoupling--bundle-isolation)
- [3. Silhouette-First Pipeline](#3-silhouette-first-pipeline)
- [4. Authoring Handoff & Output Contract](#4-authoring-handoff--output-contract)
- [5. Refreshing Natural Earth Datasets](#5-refreshing-natural-earth-datasets)

---

## 1. Client-Side vs. Server-Side Decision

**Decision: Client-side clipping, projection, edge generation, and Weighted Fast Marching (Eikonal) border subdivision in pure TypeScript (`frontend/src/utils/studio/worldCrop/`).**

| Factor | Client-Side (Chosen) | Server-Side (`FastAPI` + `shapely` / `pyproj`) |
| :--- | :--- | :--- |
| **Container & runtime footprint** | Zero new Python deps; keeps the single Cloud Run image (`--max-instances 1`) lean. | Adds heavy C wheels (`GEOS`, `PROJ`, `shapely`, `pyproj`) to `pyproject.toml` and `Dockerfile`. |
| **Live game server safety** | Zero CPU-bound geometry work on the game server's event loop. | Risk of blocking concurrent live match requests on a single-instance server. |
| **Interactive responsiveness** | Instant pan/zoom, bounding-box clipping, point-in-polygon classification, Voronoi preview, and border regeneration with no round-trip latency. | Network round-trip on every crop/re-projection/preview tweak. |
| **Main bundle impact** | **0 bytes** added to the game client: `MapStudioPage`, `WorldCropWorkspace`, `studioHandoff`, and `polygon-clipping` (MIT) load only inside the lazy-loaded Studio route. GeoJSON files live in `frontend/public/studio-geo/` and load on demand (`1:50m` only when selected). | Also 0 bytes on client JS, but shifts memory and CPU pressure to the backend. |
| **Reuse of existing code** | Reuses `d3-delaunay`, `segmentsCross` (`utils/studio/planarGraph.ts`), and `buildCoastPath` / `computePolylabel` (`utils/studio/polygonGenerator.ts`). | Would duplicate planar checks or add an RPC contract between editor and server. |

---

## 2. Decoupling & Bundle Isolation

- The live game client (`GameMap.tsx`), `maps/europe_1901/`, and the core adjudicator (`backend/engine/`) are untouched and remain 100% map-agnostic.
- Public-domain Natural Earth vector files (`1:110m` and `1:50m`) are stored as property-stripped, coordinate-rounded static JSON under `frontend/public/studio-geo/`:
  - `land`, `lakes`, `rivers_lake_centerlines`, `admin_0_boundary_lines_land`, `admin_1_states_provinces_lines`, and `glaciated_areas` (merged with `Range/mtn` and `Desert` from `geography_regions_polys`).
- `useNaturalEarthData` fetches each layer on demand, caches it at module scope, and immediately syncs layer state on resolution change so `110m` and `50m` data never mix. No external tile servers or paid map APIs are used.
- `WorldCropWorkspace` stays mounted (hidden via `.workspaceHidden`) once opened so placed nodes and edges persist across switches between **World Crop** and **Manual**.

---

## 3. Silhouette-First Pipeline

1. **Clip (`geoClip.ts`)**:
   - Polygon rings (outer + holes) are clipped against `[minLon, minLat, maxLon, maxLat]` with Sutherland-Hodgman 2D polygon clipping.
   - Polylines (rivers, `admin_0` country borders, `admin_1` state/province lines) are clipped with Liang-Barsky segment clipping.
2. **Project & Fit (`geoProject.ts`)**:
   - Uses cosine-corrected **Equirectangular** projection centered on the bounding box so parallels and meridians stay straight and maps fill rectangular bounds cleanly.
   - `fitViewBoxToBBox` matches the `viewBox` dimensions to the crop's projected aspect ratio (longer side = `1200`, `padding = 0`) so there are zero empty letterbox bars on any side.
3. **Simplify & Carve Lakes (`geoProject.ts`, `silhouetteGeometry.ts`)**:
   - Applies Ramer-Douglas-Peucker simplification via binary search on epsilon (`enforceVertexBudget`) while preserving at least 3 vertices per non-degenerate ring.
   - Carves Natural Earth `lakes` into containing land polygons as holes (skipping lakes already punched out in `ne_50m_land` so `evenodd` never inverts them).
4. **Separated Outputs (`silhouetteGeometry.ts`)**:
   - **Map Art / Coastline Layer (`svgCoastline`)**: Filter-free standalone SVG with water `<rect>` and `<path fill-rule="evenodd">`.
   - **Land/Water Mask (`landMaskGeoJson` + `landPolygons`)**: GeoJSON `FeatureCollection` of land polygons in `viewBox` coordinates.
   - **Reference Underlays**: Rivers, `admin_0` country borders, `admin_1` state/province borders, and physical barrier hints (`glaciated_areas` + `Range/mtn` + `Desert`).

---

## 4. Authoring Handoff & Output Contract

Inside `SilhouetteAuthorCanvas`:
- World Crop follows a strict one-way **Geography + Nodes → Borders → Edges** flow (no pre-border edge guessing). It opens as a launcher from **World Map** in the Studio toolbar or **New from World Map** in the **Maps** modal.
- Clicking in **Add Node** runs `classifyPointInLandMask` (ray-casting respecting lake holes) to assign `land` or `sea`. Selected nodes can override terrain (`land`, `sea`, `impassable`) and toggle `is_supply_center`.
- **Voronoi Province Preview** splits `d3-delaunay` into separate land/impassable and sea diagrams so land clips cleanly to coastlines and sea fills every channel without dark gaps around islands.
- **Continue to Studio** (`studioHandoff.ts`, dynamically imported on click):
  - Generates a fresh unique `manifest.id`, fresh `manifest`/`style` (never leaking previous art/flags/skins/`coastTags`), sets `isNewUnsaved: true` with `rulesLocked: false` and `startYear: 1901`, resets starter powers when coming from the Aegean starter draft, and maps node IDs to unique 3-character DATC-safe codes.
  - Runs **Weighted Fast Marching (Eikonal)** (`geodesicLandFlood.ts`, `Float64Array` arrival times, bbox-indexed polygon rasterization, longest-axis capped grid for extreme aspect ratios) strictly through land pixels weighted by `admin_0` country borders, `admin_1` state/province lines, rivers, and mountain/desert/glacier barriers. Nearshore islets/fjords attach within a short water gap; distant unseeded landmasses across open water become decorative `impassableShapes` (`UNSEEDED_IMPASSABLE_OWNER`).
  - Extracts smooth owner polygons with `ownerMaskRings.ts` (saddle-safe turning, pinned 3+-owner tripoints, and nested enclave hole attachment), intersects them against exact vector `landPolygons` via `polygon-clipping`, preserves split coast paths (`buildCoastPath` / `computePolylabel`), and emits pure convex sea Voronoi cells. `buildLoadedMapPack` sorts `SEA` provinces before non-`SEA` provinces in `allProvinceGeometries` so live Playtest/Multiplayer and Postgres `jsonb` key reordering never draw ocean over land.
  - Automatically derives initial adjacency edges via `studioAutoEdges.ts` (`land/coast ↔ land/coast` strictly from touching Eikonal province polygons; `sea ↔ sea` and `land/coast ↔ sea` via Gabriel-filtered coastline rays + coastal sea-zone ownership checks in `silhouetteEdges.ts`) and syncs `COAST` promotions via `syncNodeLayerFromEdges`.
  - Caches `lockedSilhouette` in memory + `sessionStorage` (`lockedSilhouetteCache.ts`) so Playtest round-trips and same-session refreshes keep the coastline lock and sync `/studio/:mapId` to the URL on Save.
  - Lands on **Manual → Nodes** so users can fine-tune positions, metadata, split coasts, re-sync with **Generate Edges**, or manually override any edge. **Manual** now exposes strictly two clean creation workflows across Studio: **World Crop** (locked silhouette with four live Eikonal sliders) and **Custom Scratch** (`Empty Canvas`, `Minimal Theater`, or `Aegean` using Graph-First Organic/Voronoi borders). Orphaned `File / AI`, `Generate Natural World`, and `Mode B/C` RGB brush UI have been removed.
  - Client (`clientValidation.ts`) and server (`backend/services/map_validator.py`) share playability validation parity (`NO_STARTING_UNITS`, `NO_MOVEMENT_EDGES`, unit terrain legality, and `PLANAR_CROSSING` aligned as a warning). Canvas drags push a single undo snapshot on `pointerup` with `Ctrl+Z` / `Ctrl+Y` shortcuts.

Export emits `silhouette-map.json` and `coastline-silhouette.svg`:

```json
{
  "viewBox": { "x": 0, "y": 0, "width": 1200, "height": 556 },
  "bbox": { "minLon": -10, "minLat": 30, "maxLon": 40, "maxLat": 48 },
  "projection": "equirectangular",
  "resolution": "50m",
  "svgCoastline": "<svg xmlns=\"http://www.w3.org/2000/svg\" ...>",
  "landMaskGeoJson": { "type": "FeatureCollection", "features": [] },
  "nodes": [
    { "id": "N01", "x": 420, "y": 310, "type": "land", "is_supply_center": true }
  ],
  "edges": [["N01", "N02"]]
}
```

---

## 5. Refreshing Natural Earth Datasets

Re-generate the compacted JSON files and `NOTICE` with Python stdlib only:

```bash
python3 scripts/fetch_natural_earth_studio.py
```
