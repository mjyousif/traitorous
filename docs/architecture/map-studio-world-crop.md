# Map Studio: Cropping a Map from the World

Every new map in Map Creator Studio (`/studio`) starts the same way: pick a region of the real world, set its coastline detail, then draw provinces magnetically along rivers, borders, and coastlines (or optionally seed and auto-divide them). This page covers how the crop works, what a saved map keeps of it, and why it all runs in the browser. For the author's view of each stage see [Custom Maps](../guides/custom-maps.md#6-interactive-map--nation-creator-studio-482); for the flag see [Runtime Feature Flags](feature-flags.md).

## Contents
- [1. The Flow](#1-the-flow)
- [2. Why It Runs in the Browser](#2-why-it-runs-in-the-browser)
- [3. World Data & Bundle Isolation](#3-world-data--bundle-isolation)
- [4. From Crop to Coastline](#4-from-crop-to-coastline)
- [5. From Coastline to Provinces & Borders](#5-from-coastline-to-provinces--borders)
- [6. What a Saved Map Keeps](#6-what-a-saved-map-keeps)
- [7. Invariants](#7-invariants)
- [8. Refreshing the World Data](#8-refreshing-the-world-data)

---

## 1. The Flow

```mermaid
flowchart LR
    Crop["Crop<br/>pick a region"] --> Sil["Silhouette<br/>coastline detail & optional seeds"]
    Sil -->|"0 seeds: Continue to Studio"| Borders
    Sil -->|"seeded: Continue to Studio"| Nodes["Nodes"]
    Nodes --> Borders["Borders<br/>magnetic draw & auto-helper"] --> Style["Style"] --> Nations["Nations"] --> Publish["Publish"]
    Library["Maps: open a saved map"] --> Nodes
    Nations -->|"Playtest"| Sandbox["Solo sandbox"] -->|"Back to Studio"| Nodes
```

- `/studio` opens on **Crop**. The later stages stay locked until **Continue to Studio** turns the crop into a new draft. There is no blank canvas, starter map, cloning, terrain generator or file import.
- **Continue** always starts a new map. If the open map has unsaved changes, Studio asks first.
- The crop workspace stays mounted once opened, so its provinces survive going back and forth between the crop and the draft.

---

## 2. Why It Runs in the Browser

Clipping, projection, link generation and border drawing are pure TypeScript in `frontend/src/utils/studio/worldCrop/`.

| Factor | In the browser (chosen) | On the server (`shapely` / `pyproj`) |
| :--- | :--- | :--- |
| **Container** | No new Python dependencies | Heavy C wheels in the single Cloud Run image |
| **Live games** | No geometry work on the game server's event loop | Could block live matches on a single-instance server |
| **Responsiveness** | No round trip while panning, cropping or redrawing | A request for every tweak |
| **Players' download** | Nothing: the code loads only with the lazy Studio route | Nothing, but memory and CPU move to the backend |

---

## 3. World Data & Bundle Isolation

- Public-domain [Natural Earth](https://www.naturalearthdata.com/) layers at 1:110m, 1:50m and 1:10m are stored as compact static JSON in `frontend/public/studio-geo/`: land, lakes, rivers, country borders, state and province borders, and physical barriers (glaciers, mountain ranges and deserts).
- Each layer is fetched when it is first needed and kept for the page's lifetime. The 1:10m files are by far the largest, and load only when that detail is chosen. No tile server or paid map API is used.
- `MapStudioPage`, the crop workspace and the border code are separate chunks behind the Studio route, so players never download them. With `ENABLE_MAP_STUDIO` off the workspace cannot be reached. The static files themselves are not behind the flag: they are public-domain data with nothing of the app's in them.
- The game board, bundled maps and the rules engine know nothing about crops.

---

## 4. From Crop to Coastline

1. **Clip**: land and lakes are clipped to the region with Sutherland-Hodgman, and lines (rivers and borders) with Liang-Barsky.
2. **Project**: a cosine-corrected equirectangular projection centered on the region. The `viewBox` takes the region's own proportions, so there are no empty bars.
3. **Simplify**: Ramer-Douglas-Peucker down to the author's **Vertex Budget**, and lakes are cut out of the land.
4. **Result**: exact vector land polygons that fix the coastline, plus rivers, borders and barriers as reference underlays that also steer the borders.

---

## 5. From Coastline to Provinces & Borders

- **Magnetic border drawing (primary)**: Continuing from **Silhouette** with zero pre-placed nodes opens **Borders** directly with `Draw Land` active over the locked coastline and reference guides (rivers, country borders, state/province borders). As the author clicks anchor points—or clicks and holds to drag a continuous trail of points along their pointer path—an indexed vector graph (`utils/studio/magneticGraph.ts`, `magneticLasso.ts`) snaps the pointer and live-routes segments along nearby existing province borders, coastlines, country/state lines, rivers, and map edges (`Alt` or `Straight` forces straight segments; `Space`, `Shift`, or switching to `Select` pans while preserving placed points). Connecting back to the first point (or releasing a drag on it) clips land/impassable shapes to `landPolygons` (and sea shapes outside `landPolygons`), packs flush against existing provinces (`Flush`) or cuts into them (`Carve`), places markers at `computePolylabel`, and updates touching adjacency links.
- **Optional seed-and-flood helper**: Clicking in **Add Node** during Silhouette (or placing nodes in **Nodes**) tests the point against the land polygons to choose `land` or `sea`.
- **Auto-Generate Helper**: Divides seeded **land** nodes by a weighted flood (Fast Marching) over land cells only, where country borders, state borders, rivers and barriers cost more to cross, then clips each province's area against the exact vector coastline so redrawing borders never moves the coast.
- **Sea** provinces drawn magnetically follow the exact coastline and share water borders directly; auto-generated sea provinces are Voronoi cells drawn beneath the land.
- Islets close to an auto-generated province's shore join it. Land with no province on it, across open water, becomes impassable scenery (trimmed automatically if a land province is later drawn over it).
- **Links** between land provinces come from which areas touch. Sea links come from touching water borders and which sea polygon covers a province's shoreline.
- When the author links two land provinces that do not touch and runs Auto-Generate, the borders are nudged so that they do, provided the land route between them is short. A link over a strait keeps its line on the graph and gets no corridor: otherwise Iberia to Numidia would paint a strip of land right around the Mediterranean.

---

## 6. What a Saved Map Keeps

A saved map stores its finished borders in `geometry.json`, and the choices behind the coastline in `geometry.crop`:

```json
{
  "crop": {
    "bbox": { "minLon": -10, "minLat": 30, "maxLon": 40, "maxLat": 48 },
    "resolution": "50m",
    "maxVertices": 3600,
    "layers": ["rivers", "borders", "admin1"]
  }
}
```

- On opening a map, Studio rebuilds the coastline from `crop` and the world data, so borders can be redrawn in any session or browser. The game never reads `crop`.
- If the world data cannot load, the map still opens and everything but redrawing borders works.
- A map with no `crop` (made before this flow, or built with `scripts/map_cli.py`) opens and can be edited, played and published. Its borders cannot be redrawn, and the Borders stage says so.

---

## 7. Invariants

- **One way in**: a new Studio map starts from a crop. Do not add a second starting point.
- **Only behind the flag**: the crop workspace is rendered only inside `MapStudioPage`, which needs `ENABLE_MAP_STUDIO`.
- **The coastline is locked**: border generation divides land and never changes its outline.
- **No uploads**: Studio stores no file from the author's computer. A map is made of choices (crop, provinces, colors, flag designs), and every one is validated by `backend/domain/`.
- **Deterministic data**: refreshing the world data can shift a rebuilt coastline slightly from a map's saved borders, until those borders are redrawn.

---

## 8. Refreshing the World Data

```bash
python scripts/fetch_natural_earth_studio.py
```

It needs only the Python standard library, and rewrites the JSON files and their `NOTICE`.
