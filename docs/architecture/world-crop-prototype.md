# World Crop & Silhouette-First Map Maker Prototype

Architectural note for the decoupled **Natural Earth Region Cropper & Silhouette-First Map Maker** prototype located inside Map Creator Studio (`/studio` → **World Crop** tab).

## Contents
- [1. Client-Side vs. Server-Side Decision](#1-client-side-vs-server-side-decision)
- [2. Decoupling & Bundle Isolation](#2-decoupling--bundle-isolation)
- [3. Silhouette-First Pipeline](#3-silhouette-first-pipeline)
- [4. Authoring Handoff & Output Contract](#4-authoring-handoff--output-contract)
- [5. Refreshing Natural Earth Datasets](#5-refreshing-natural-earth-datasets)

---

## 1. Client-Side vs. Server-Side Decision

**Decision: Client-side clipping, projection, simplification, and classification in pure TypeScript (`frontend/src/utils/studio/worldCrop/`) with zero new npm or Python runtime dependencies.**

| Factor | Client-Side (Chosen) | Server-Side (`FastAPI` + `shapely` / `pyproj`) |
| :--- | :--- | :--- |
| **Container & runtime footprint** | Zero new Python deps; keeps the single Cloud Run image (`--max-instances 1`) lean. | Adds heavy C wheels (`GEOS`, `PROJ`, `shapely`, `pyproj`) to `pyproject.toml` and `Dockerfile`. |
| **Live game server safety** | Zero CPU-bound geometry work on the game server's event loop. | Risk of blocking concurrent live match requests on a single-instance server. |
| **Interactive responsiveness** | Instant pan/zoom, bounding-box clipping, point-in-polygon classification, and Voronoi preview with no round-trip latency. | Network round-trip on every crop/re-projection/preview tweak. |
| **Main bundle impact** | **0 bytes** added to the game client: `MapStudioPage` and `WorldCropWorkspace` are `React.lazy`, and GeoJSON files live in `frontend/public/studio-geo/` and load only when World Crop opens (`1:50m` only on demand). | Also 0 bytes on client JS, but shifts memory and CPU pressure to the backend. |
| **Reuse of existing code** | Reuses `d3-delaunay` and `segmentsCross` (`utils/studio/planarGraph.ts`) already shipped in the frontend. | Would duplicate planar checks or add an RPC contract between editor and server. |

---

## 2. Decoupling & Bundle Isolation

- The live game client (`GameMap.tsx`), `maps/europe_1901/`, and the core adjudicator (`backend/engine/`) are untouched and remain 100% map-agnostic.
- Public-domain Natural Earth vector files (`1:110m` and `1:50m` land, rivers/lake centerlines, `admin_0_boundary_lines_land`, and glaciated areas) are stored as property-stripped, coordinate-rounded static JSON under `frontend/public/studio-geo/`.
- `useNaturalEarthData` fetches each layer on demand and caches it at module scope. No external tile servers or paid map APIs are used.

---

## 3. Silhouette-First Pipeline

1. **Clip (`geoClip.ts`)**:
   - Polygon rings (outer + holes) are clipped against `[minLon, minLat, maxLon, maxLat]` with Sutherland-Hodgman 2D polygon clipping.
   - Polylines (rivers, country borders) are clipped with Liang-Barsky segment clipping, splitting into separate chains when leaving and re-entering the box.
2. **Project & Normalize (`geoProject.ts`)**:
   - Projects clipped lon/lat coordinates using a local projection centered on the bounding box:
     - **Albers Equal Area Conic** (default) with standard parallels at 1/6 and 5/6 of the latitude span, falling back to cosine-corrected Equirectangular near the equator (`|sin(phi1) + sin(phi2)| < 1e-4`).
     - **Equirectangular** corrected by `cos(centerLat)`.
   - Fits the projected bounding-box boundary uniformly (preserving aspect ratio) into the fixed `viewBox` (`0 0 1200 900`).
3. **Simplify (`geoProject.ts`)**:
   - Applies Ramer-Douglas-Peucker simplification via binary search on epsilon (`enforceVertexBudget`) so coastline vertex count stays within the selected budget while keeping at least 3 vertices per non-degenerate ring.
4. **Separated Outputs (`silhouetteGeometry.ts`)**:
   - **Map Art / Coastline Layer (`svgCoastline`)**: Filter-free standalone `<svg viewBox="0 0 1200 900">` with water `<rect>` and `<path fill-rule="evenodd">`.
   - **Land/Water Mask (`landMaskGeoJson` + `landPolygons`)**: GeoJSON `FeatureCollection` of land polygons in `viewBox` coordinates for downstream point-in-polygon checks and Voronoi clipping.
   - **Optional Reference Underlays**: Clipped rivers, country borders, and physical barrier hints (glaciated areas + `Range/mtn` and `Desert` polygons merged from `geography_regions_polys`, clearly separated as suggested impassable hints).

---

## 4. Authoring Handoff & Output Contract

After generating a silhouette, the workspace hands off directly to `SilhouetteAuthorCanvas` on the exact `viewBox`:
- Clicking in **Add Node** runs `classifyPointInLandMask` (ray-casting respecting polygon holes) to assign `land` or `sea`.
- Selected nodes can be manually overridden to `land`, `sea`, or `impassable`, and `land` nodes toggle `is_supply_center`.
- Physical barrier hint zones (glaciers, major mountain ranges, and deserts) can be optionally accepted as `impassable` nodes.
- **Draw Edge** and node moves reuse `segmentsCross` from `utils/studio/planarGraph.ts` to block crossing adjacencies with a visual flash.
- **Voronoi Province Preview** renders `d3-delaunay` cells clipped via SVG `<clipPath>` (land/impassable) and `<mask>` (sea) so cells hug real coastlines.
- **Send to Studio Draft** (`studioHandoff.ts`, dynamically imported on click) maps prototype IDs to unique 3-character DATC-safe codes, auto-promotes sea-adjacent `land` nodes to `COAST`, rasterizes the clipped land mask (+ `impassable` node zones) into Studio's `TerrainMaskGrid`, runs `synthesizeBordersForDraft` in Mode C (`mask-edge-locked`), commits the draft, and jumps straight to **Manual → Borders**.

Export emits a clean JSON bundle (`silhouette-map.json`) and standalone coastline SVG (`coastline-silhouette.svg`):

```json
{
  "viewBox": { "x": 0, "y": 0, "width": 1200, "height": 900 },
  "bbox": { "minLon": -10, "minLat": 30, "maxLon": 40, "maxLat": 48 },
  "projection": "albers",
  "resolution": "110m",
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
