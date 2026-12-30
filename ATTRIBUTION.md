# Attributions & Legal Notices

Traitorous is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0), except where this file says otherwise.

## Contents
- [1. Game Design & Trademark Notices](#1-game-design--trademark-notices)
- [2. Cartography & Map Packs](#2-cartography--map-packs)
- [3. Typography & Fonts](#3-typography--fonts)
- [4. Leader Portraits](#4-leader-portraits)
- [5. Openings](#5-openings)
- [6. Software Libraries & Adjudication Engine](#6-software-libraries--adjudication-engine)
- [7. Vendored Agent Skills](#7-vendored-agent-skills)

---

## 1. Game Design & Trademark Notices
- **Original Game Concept**: The strategic game of *Diplomacy* was created by **Allan B. Calhamer** (1954, first published commercially in 1959).
- **Trademark Notice**: *Diplomacy* is a registered trademark of **Hasbro, Inc.** All rights reserved.
- **Non-Affiliation**: *Traitorous* is an independent, non-commercial fan project and open-source tactical sandbox. It is not affiliated with, authorized by, sponsored by, or endorsed by Hasbro, Inc., Avalon Hill, or Renegade Game Studios.

---

## 2. Cartography & Map Packs

### Europe 1901 (`maps/europe_1901/`): GPL-3.0, from godip
- **Source**: The province geometry (`geometry.json`) and map art (`art/background.svg`, `art/foreground.svg`) are derived from the classical map of [**godip**](https://github.com/zond/godip) by **zond and the godip contributors**: [`variants/classical/svg/map.svg`](https://github.com/zond/godip/blob/master/variants/classical/svg/map.svg).
- **License**: godip is licensed under the [GNU General Public License v3.0](https://www.gnu.org/licenses/gpl-3.0.html) (GPL-3.0), and these files stay under GPL-3.0. Section 13 of the GPLv3 and the AGPLv3 lets them be combined with the AGPL-3.0 code of this project. The pack carries its own [`LICENSE`](maps/europe_1901/LICENSE) (the GPLv3 text) and [`NOTICE`](maps/europe_1901/NOTICE).
- **Changes made here**: the single SVG was split into the 4-layer map pack (geometry, background art, foreground art, style), the art was restyled, province names, units and supply-center stars were placed in `style.json`, borders were edited (including the Finland / St. Petersburg border at Lake Ladoga), and the **Lamplit** and **Pearl** looks (`art/skins/lamplit/`, `art/skins/pearl/`, by `scripts/build_map_looks.py`) and the **Map Table** looks (`art/skins/table/`, `art/skins/table-light/`, by `scripts/build_map_table.py`) are generated from this geometry and art, so they are GPL-3.0 too.
- **Not from godip**: the national flags in `art/flags/` (simple flag designs drawn for this project), the province graph in `nodes.json` (the published rules of the game) and the openings in `openings.json` (see [Openings](#5-openings)).

- **Relief (terrain heights and sea depths)**: the contours and hill shading baked into the Lamplit, Pearl and Map Table looks (and any look that draws `scripts/map_topo.py`'s relief layer) come from the [**Terrain Tiles**](https://registry.opendata.aws/terrain-tiles/) on the Registry of Open Data on AWS (originally **Mapzen**'s elevation tiles). At the zooms used here they are built mainly from **ETOPO1** (global ETOPO1 terrain data: U.S. National Oceanic and Atmospheric Administration) and **SRTM** and **GMTED2010** (terrain data courtesy of the U.S. Geological Survey), with other sources listed in the tiles' [attribution notice](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). The data were resampled and warped onto the board; only the baked art is distributed.
- **Rivers and lakes** in the Map Table looks: **[Natural Earth](https://www.naturalearthdata.com/)** ([`nvkelso/natural-earth-vector`](https://github.com/nvkelso/natural-earth-vector)), **public domain**.
- **Snow** in the Map Table looks (`art/skins/table/snow-spring.webp`, `snow-fall.webp` and `snow-winter.webp`): worked out from snow depth, land height and land cover in **ERA5** (Hersbach, H. et al. (2023), *ERA5 hourly data on single levels from 1940 to present*, Copernicus Climate Change Service (C3S) Climate Data Store (CDS), [DOI 10.24381/cds.adbb2d47](https://doi.org/10.24381/cds.adbb2d47)), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and read from Google's public copy ([ARCO-ERA5](https://github.com/google-research/arco-era5)). It contains modified Copernicus Climate Change Service information; the share of days with snow in each season was averaged over 1940 to 1970, sharpened with the terrain above and warped onto the board. Neither the European Commission nor ECMWF is responsible for any use that may be made of the Copernicus information or data it contains.

### Ancient Greece 431 BCE (`maps/ancient_greece/`)
Built for this project with the `create-map` skill from two open GIS datasets. The art is generated, and nothing is taken from godip. The pack has its own [`NOTICE`](maps/ancient_greece/NOTICE).
- **[Natural Earth](https://www.naturalearthdata.com/)** ([`nvkelso/natural-earth-vector`](https://github.com/nvkelso/natural-earth-vector)), **public domain**: coastlines, islands and rivers (`ne_10m_land`, `ne_10m_minor_islands`, `ne_10m_rivers_lake_centerlines`) and the regional borders around Greece, such as Anatolia (`ne_10m_admin_1_states_provinces`).
- **[geoBoundaries](https://www.geoboundaries.org/)** (`GRC` `ADM3`), **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**: Greece's municipalities, grouped into Classical provinces so that inland borders follow real ridges and watersheds. Source: Runfola, D. et al. (2020), *geoBoundaries: A global database of political administrative boundaries*, PLoS ONE 15(4): e0231866. The boundaries were merged, simplified and projected onto the map's canvas.
- **Art and flags** (`art/background.svg`, `art/foreground.svg`, `art/flags/`): generated from scratch in Python with Shapely from the data above, not traced or copied from any map image. They are licensed under AGPL-3.0 like the rest of the project.

### Studio World Cropper (`frontend/public/studio-geo/`)
- **[Natural Earth](https://www.naturalearthdata.com/)** ([`nvkelso/natural-earth-vector`](https://github.com/nvkelso/natural-earth-vector)), **public domain**: `1:110m`, `1:50m` and `1:10m` land polygons, lakes (`lakes`), rivers/lake centerlines, country boundary lines (`admin_0_boundary_lines_land`), state/province boundary lines (`admin_1_states_provinces_lines`), glaciated areas, and mountain range/desert polygons (`geography_regions_polys` filtered to `Range/mtn` and `Desert`, merged into the glaciated hints files). Feature properties are stripped and coordinates rounded by `scripts/fetch_natural_earth_studio.py` for on-demand loading inside the lazy-loaded Map Creator Studio route. See [`frontend/public/studio-geo/NOTICE`](frontend/public/studio-geo/NOTICE).

### Province adjacency
- Standard province adjacencies and coastal distinctions follow the published rules of the standard game.

---

## 3. Typography & Fonts
All fonts are self-hosted: they come from the [Fontsource](https://fontsource.org) npm packages (`@fontsource-variable/*` and `@fontsource/*`) (`frontend/src/styles/fonts.css`), are bundled into the build and served from the app's own origin. Each package carries the font's license file, which ships in the build's third-party notices (`/third-party-notices/frontend.txt`).

| Font | Designer | License |
| :--- | :--- | :--- |
| Cinzel | Natanael Gama | [SIL Open Font License 1.1](https://openfontlicense.org) |
| EB Garamond | Georg Duffner, Octavio Pardo | SIL Open Font License 1.1 |
| IM Fell English SC | Igino Marini | SIL Open Font License 1.1 |
| Inter | Rasmus Andersson | SIL Open Font License 1.1 |
| JetBrains Mono | JetBrains | SIL Open Font License 1.1 |
| Libre Baskerville | Impallari Type (Pablo Impallari, Rodrigo Fuenzalida) | SIL Open Font License 1.1 |
| Special Elite | Astigmatic | [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) |

---

## 4. Leader Portraits
- The First World War leader portraits players can pick as an account picture (`frontend/public/portraits/`) are **public domain** photographs, except Ferdinand Foch's, which the Nationaal Archief released under **CC0**.
- Each portrait's source page on Wikimedia Commons, author and license are listed in [`frontend/src/data/leaderPortraits.json`](frontend/src/data/leaderPortraits.json).

---

## 5. Openings
- The Spring 1901 openings in `maps/europe_1901/openings.json` are gathered from the Opening Strategy section of the [UK Diplomacy Zine Archive](https://diplomacyzines.co.uk/?page_id=1771) and the [Library of Diplomacy Openings](https://diplom.org/Online/Openings/textversion/) (*The Diplomatic Pouch*). Opening names are the hobby's own, most from Richard Sharp's *Naming the Openings*.
- The data takes facts and ideas from those sources, never their text: every strength, weakness and note is a short summary written for this app, and every opening links the articles it came from, as the archive asks. See [docs/features/openings.md](docs/features/openings.md).

---

## 6. Software Libraries & Adjudication Engine
- **Adjudication engine ([godip](https://github.com/zond/godip))**:
  - Authored by zond and the godip contributors.
  - Licensed under the [GNU General Public License v3.0 (GPL-3.0)](https://www.gnu.org/licenses/gpl-3.0.html). It is used unmodified, as a library of the `godip-bridge` program ([`godip-bridge/`](godip-bridge/)), whose `go.mod` names the version.
- **Diplomacy Adjudicator Test Cases (DATC)**:
  - The tests of `godip-bridge/` play the cases that come with godip, and the test suites in `backend/tests/unit/engine/adjudicator/` reference them. The DATC standards are developed and maintained by **Lucas Kruijswijk** and the international Diplomacy community.
- **Lucide Icons**:
  - Copyright (c) Lucide Contributors.
  - Licensed under the [ISC License](https://github.com/lucide-icons/lucide/blob/main/LICENSE).
- **React & Vite**:
  - Licensed under the [MIT License](https://opensource.org/licenses/MIT).
- **Every other shipped library**: the full list of runtime Python, npm and Go packages, each with its license and license files, is generated at build time and served by the app at `/third-party-notices/backend.txt`, `/third-party-notices/frontend.txt` and `/third-party-notices/godip-bridge.txt`. CI fails on a runtime dependency whose license is not on the allowlist in [`scripts/license_policy.json`](scripts/license_policy.json) (see [Dependency License Check](docs/guides/development.md#dependency-license-check--third-party-notices)).

---

## 7. Vendored Agent Skills
- The `supabase` and `supabase-postgres-best-practices` skills in `.agents/skills/` are copied from [**supabase/agent-skills**](https://github.com/supabase/agent-skills) (recorded in `skills-lock.json`), Copyright (c) Supabase, under the [MIT License](https://github.com/supabase/agent-skills/blob/main/LICENSE). Each skill's folder carries a copy of that `LICENSE`.
