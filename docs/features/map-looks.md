# Map Looks

A map can ship more than one look: the same provinces, placements and rules drawn with different art and colours. The player can pick any of them, whatever their [Theme](themes.md). Until they do, the map matches the theme: 1901 draws Europe as the Map Table, Frutiger Aero as Pearl and Slate as Classic. The look never changes the game, and two players in one match can see different looks.

## Contents

- [User-facing behavior](#user-facing-behavior)
- [What a look is](#what-a-look-is)
- [One colour for each country](#one-colour-for-each-country)
- [Europe's looks](#europes-looks)
- [Painted land](#painted-land)
- [Relief layer](#relief-layer)
- [How a look reaches the map](#how-a-look-reaches-the-map)
- [Invariants](#invariants)
- [Related docs](#related-docs)

---

## User-facing behavior

- **Map style** in **Display Settings**, Board Appearance (top bar account menu), on desktop and phone alike, shows every look of the map as a picture tile, for the board the player came from (the default map from the lobby). A map with fewer than two looks has nothing to choose, so the group is left out.
- The first tile, **Match theme**, is what every player starts with: the map changes with the theme. Any other tile stays when the theme changes, and the theme then restyles only the app and the pieces.
- A map draws the player's pick (`DisplayPrefs.mapLook`) when it has that look, else the first look that names the theme (`themes`), else its default look (`defaultSkin`), else its own art and style. A pick from another map is kept and ignored, so it comes back with that map.
- A look made only for a theme that is switched off (Pearl, while [`ENABLE_AERO_THEME`](../architecture/feature-flags.md#frutiger-aero-behind-a-flag) is off) is not offered, except to a player who had already picked it.
- The theme and the pick save like every other display preference: in this browser only (see [Display Preferences](../frontend/state-management.md#display-preferences-usedisplayprefs)).
- Switching to another look keeps the board on screen and swaps the new look in once it has loaded. If it cannot load, the board stays in the look it had.
- The lobby's mini maps and the preview in Display Settings take the colours of the look the player sees. On a look with [painted land](#painted-land) a mini map fills each country with the colour of its edge, since the dim middle alone would look dull at that size. A thumbnail leaves out the look's background art, so the look's `seaBackdrop` (the art's open-sea colour) stands in under the sea wash; a look without one keeps the mini map's own sage. Impassable land, which the board shows in the look's art, takes the look's `impassableFill` (and its stripe colour) on a thumbnail; without one it keeps the mini map's pale stone.

---

## What a look is

A look is an entry in the pack's `manifest.json` under `skins` (`MapSkinDef`):

| Key | Meaning |
| :--- | :--- |
| `id` | `^[a-z][a-z0-9_-]{0,31}$`, unique within the map. The loaded pack records it in `activeSkin`. |
| `name` | The look's name (1 to 40 characters). |
| `themes` | The interface themes (`DisplayPrefs.theme` ids, for example `"1901"`) the look is made for. A map matched to a theme uses the first look that names it. A look that names none is still offered. |
| `art` | Optional `defs`, `background`, `overlay`, `foreground`, `light`, `borders`, `snowSpring`, `snowFall` and `snowWinter` slots, each an `ArtLayerRef` (the last five are for [painted land](#painted-land)). A slot the look sets replaces the pack's art for that slot; a slot it leaves out keeps the pack's. Look art lives under the pack's `art/` folder (for example `art/skins/lamplit/background.webp`) and is served by the same `/api/maps/{map_id}/art/...` route. |
| `style` | Optional patch over `style.json`: `theme` and `typography` (per province type). Each entry is merged key by key over the pack's value. Province placements (`provinces`), `coastTags` and the countries (`powers`) cannot be patched, so every look shares one layout and one set of countries. |

`defaultSkin` names the look for every theme no look names. Without it, the pack's own art and style are the default. A map has at most 8 looks.

```json
"skins": [
  { "id": "classic", "name": "Classic" },
  {
    "id": "lamplit",
    "name": "Lamplit",
    "themes": ["1901"],
    "art": { "background": { "kind": "image", "asset": "art/skins/lamplit/background.webp" } },
    "style": {
      "theme": {
        "seaFill": "#1b1611",
        "countryTones": { "land": { "lightness": 0.25, "keep": 0.44, "chroma": 0.75 } }
      }
    }
  }
],
"defaultSkin": "classic"
```

---

## One colour for each country

A map gives each country one colour, `powers.<P>.color` in `style.json`, and a country is that colour in every look. A look cannot change it. It can only say how light and how colourful its countries are drawn, with one rule for all of them, in `theme.countryTones`:

| Tone | What it draws | Without it |
| :--- | :--- | :--- |
| `land` | The land | The colour itself |
| `edge` | The land along its border, for `landPaint` and `territoryWash` | The land's colour |
| `arrow` | Move arrows | The colour itself |

- A tone is `{ lightness, keep, chroma }`. The result is as light as `lightness` plus `keep` times how light the colour was (0 is black, 1 white), and `chroma` times as colourful, in the same hue. A small `keep` brings light and dark countries close together, so no country shouts; a large one keeps them apart.
- The sums are in [Oklab](https://bottosson.github.io/posts/oklab/), where equal steps look equal. A colour more vivid than a screen can show is dulled until it fits. `utils/countryTones.ts` works them out once, when a map loads.
- Pieces and the marks beside a country's name are always the colour itself. Lines on the app's dark panels use it too, lifted if it is too dark to see there (`uiColor`), the same in every look.
- Maps saved before this carried more colours for each country (`fillColor`, `borderColor`, `lightBg` and others). They still load, and those are ignored.

Europe's colours are in [Great Power Color Palette](../frontend/styling-and-themes.md#great-power-color-palette).

---

## Europe's looks

`europe_1901` ships **Classic** for the Slate theme (`defaultSkin`); **Map Table**, **Map Table, light** and **Lamplit** for the 1901 theme, Map Table first; and **Pearl** for the Frutiger Aero theme.

| Look | Paper and sea | Borders and coast | Territory | Names | Order arrows |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Classic | `art/background.webp` (2× raster baked from `art/background.svg` with the `#Shape` coastline shadow) and `style.json`, unchanged | `art/foreground.svg` in black ink | Each country's colour itself, at 62% over the paper | Libre Baskerville | The standard arrows |
| Map Table | A political map on a dark table: countries in flat colour with only a hint of the real terrain (mountains, rivers and lakes at an eighth of their strength), on a plain deep blue sea, a little lighter along the coast. Painted in Python (`build_map_table.py`), no `background.svg` | Gold where two powers meet, thin black inside a country, pale blue lines with a glow between seas | [Painted](#painted-land): each country's colour is strongest along its border and dark inside, with its name faintly across its land. A light touch of each season's own snow | EB Garamond in ivory with a strong dark halo: supply centres in bold capitals, other provinces in semibold upper and lower case, a little larger, seas in spaced italic capitals on a curve | As Lamplit's |
| Map Table, light | The same map in daylight: pale land, a grey-blue sea, unowned land in earth colours so that it never passes for snow | Dark brown where two powers meet, thin tan inside a country, white between seas | The same, in light colours. | The same, in dark brown | Deep colours with a pale halo |
| Lamplit | The 1901 theme's umber desk: umber land in soft terrain relief (real hill shading lit from around the north-west, high ground lifted toward ivory, no land contours), a sounded sea (slate shallows over a near-black ocean, the sea floor faintly shaded, engraved brass water-lining and the 200 m shelf line) with coast rings, a gilt graticule, and an even paper tooth, all running to every edge of the board with no vignette (`background.webp` from `background.svg` plus `map_look_relief.py`) | The theme's gold ink, hand-drawn and simplified (`foreground.svg`), heavy enough that the border between two provinces of one power still shows through its tint (#812) | An atlas wash: each country's colour glows along its frontier and fades into dark, muted land, like the hand-tinted borders of an old atlas | EB Garamond (the 1901 theme's body font) in the theme's ivory, with a dark halo | Chalk: each power's colour mixed toward cream, hand-drawn, no halo |
| Pearl | Made for the Aero theme's soap-bubble pieces: pearl-white land with a faint iridescent film and a rainbow rim at every coast, on a deep glossy blue sea with a glare and sparkles. Baked over it, so it shows through the fills: the real relief in white and navy (hill shading and contours every 500 m), a pearl shimmer (soap-film sheen, fine grain, sparkles; lighter on the sea) and a glaze (a bright band under each north shore, a dark lip on the south, a glossy rim and diagonal window reflections). Painted in Python (`map_look_pearl.py`), no `background.svg` | Blue-grey ink, hand-drawn (`foreground.svg`) | Each country's colour made vivid, like candy, at 65%, untextured, so the baked texture breaks them up | Libre Baskerville in deep navy with a white halo; sea names pale blue | The standard arrows |

- Lamplit's land has three parts: a dark tint (the `land` tone at `defaultFillOpacity`), a brighter wash along the frontier (the `edge` tone, drawn by `theme.territoryWash`) and the relief showing through both.
- Lamplit takes its colours from the 1901 theme's palette (`styles/theme-1901.css`: surfaces, gold, ivory), so the board and the panels around it read as one desk. Its fonts are self-hosted with the app's other fonts (`styles/fonts.css`). The theme's other faces were measured for the names too: IM Fell English SC and Special Elite (the theme's telegram face) have many-node glyphs that made Firefox's renderer work about a quarter to a third harder on every zoom and drag, while EB Garamond costs no more than Classic's Libre Baskerville.
- **Two-slot pattern for every pack and look (#621):** author art as SVG using canonical slot filenames (`background.{svg,webp}`, `foreground.svg`). Under the province fills (`background`), ship a 2× WebP image baked from that SVG (including blurs, gradients, paper grain, and vignette). Over the fills (`foreground`), keep filter-free live SVG so lines stay crisp at any zoom. Avoid full-board translucent `overlay` textures—a separate RGBA overlay layer cuts Firefox no-GPU frame rates by 30–35%, whereas baking grain into `background.webp` shows through translucent fills at zero compositing cost.
- `scripts/build_map_looks.py` (invoked directly or via `python scripts/map_cli.py bake-art --all`) builds `maps/europe_1901/art/` deterministically:
  - **Classic**: rasterizes `art/background.svg` (applying the `#Shape` coastline CSS) into `art/background.webp`, keeping `art/background.svg` as the source and `art/foreground.svg` as live SVG.
  - **Lamplit** (`art/skins/lamplit/`): writes `background.svg` (sea, coast rings, land, the 200 m sounding, graticule), composites the terrain relief of `map_look_relief.py` (hill shading, sea depth tint and floor shading, water-lining, seeded paper tooth; uniform to the board's edges, #811) into `background.webp` at twice the map's size, and writes `foreground.svg` (hand-drawn borders and a sub-pixel simplified coastline).
  - **Pearl** (`art/skins/pearl/`): `map_look_pearl.py` paints the land, sea and texture with numpy (seeded) at one cell per map unit, scales them to twice the map's size and saves `background.webp`; `foreground.svg` is made like Lamplit's in Pearl's ink. It needs no browser.
  - The shared helpers (path parsing, the wobble, rasterizing, the land mask, province centroids and `foreground_svg`) are in `scripts/map_art.py`.
  - Rasterization runs through `scripts/rasterize_svg.mjs` using the frontend's Playwright with Chrome (`deviceScaleFactor: 2`) and saves WebP via Pillow (`quality=82, method=6, RGB`). The script needs `numpy`, Pillow, `contourpy`, the frontend's Playwright with Chrome and (the first time) the network for the terrain tiles, none of which the app needs; rebuilding with no change to the script or classic art produces byte-identical files.
- `scripts/build_map_table.py` (`uv run scripts/build_map_table.py`) paints both Map Tables; its parts are in `scripts/map_table/`. It uses the fit of [`map_topo.py`](#relief-layer) with zoom 7 tiles, Natural Earth's rivers and lakes (none of the reservoirs dammed after 1901), and thirty years of ERA5 weather records for the snow. The first run downloads about 500 MB into the terrain cache; later ones take about two minutes and change no byte.
- **Shared relief layer (`scripts/map_topo.py`)**: one height and sea-depth field for `europe_1901`, which any look can draw through a `TopoInk` on its `Look` (contour colour, widths, levels in metres, index-line spacing, shading colours and strength, optional sea soundings). Lamplit paints it as soft relief and a sounded sea (`map_look_relief.py`); Pearl reads the same `TopoField` and draws its own white-and-navy shading and contours. See [Relief layer](#relief-layer).
- `map_validator.py` rejects any live SVG `<filter>` (`LIVE_SVG_FILTER`) and warns on un-baked SVG backgrounds (`SVG_BACKGROUND_ART`), full-board overlays (`OVERLAY_ART_PERF`), and oversized foregrounds (`LARGE_FOREGROUND_SVG`). Every line in `foreground.svg` is hand-drawn once by a smooth displacement field that depends only on position, so a border still meets the coastline it ends on, and every ink is opaque, pre-blended with the paper, since a translucent outline is drawn in pieces inside a group of its own.
- The looks' tones, fonts and arrows are the `style` patches in `manifest.json`, so they can be tuned without rebuilding the art.
- A texture meant to break up strong fills (Pearl's) is baked into `background.webp` and the fills kept translucent enough (65%) for it to show, rather than drawn in an `overlay` over them: the overlay looked the same at 80% fills but costs Firefox without a GPU 30–35% of its frame rate (#621).

---

## Painted land

Most looks tint the background art through see-through province shapes. That mutes the art, and the browser blends the tints again on every frame. A look with `theme.landPaint` has its land painted instead, once, whenever land changes hands:

```mermaid
flowchart LR
    Owners["owners on the board<br/>+ the season"] --> Paint["landPaint.ts<br/>(canvas)"]
    Sea["background art<br/>sea and unowned land"] --> Paint
    Light["light art<br/>relief, hard light"] --> Paint
    Snow["snow art<br/>one for each season"] --> Paint
    Paint --> Board["one opaque picture<br/>under clear province shapes"]
    Tiles["light/&lt;column&gt;-&lt;row&gt;.webp<br/>loaded when zoomed in"] --> Close["sharper squares<br/>of what is on screen"]
    Paint --> Close
```

- **What it needs**: `theme.landPaint`, an image `background` and an image `light`. Without either picture the look keeps its plain tints. `borders` and the snow art are optional, and nothing here is particular to Europe: see [Give a map several looks](../guides/custom-maps.md#give-a-map-several-looks).
- **What is painted**: each power's `land` tone, turning to its `edge` tone along the edge of its land (`washWidth`); its name across its largest stretch of land (`nameInk`, fitted by `countryNames.ts`); a shadowed groove under each border between two owners (`grooveInk`); then the `light` art over all of it in hard light, where mid grey changes nothing. Land nobody holds is painted the same way in the look's neutral colours.
- **Provinces become clear hit areas** (`ProvincesLayer`). Clicks, highlights, hatching and past-turn stripes work as in any look and draw over the picture. When a province differs from the picture for longer than a turn takes to paint, and while a board is edited by hand, it shows its owner as a plain tint.
- **A turn changes the land in one fade** (`FadingPicture`). The board keeps the last turn's land, borders and close-ups until the new picture is ready, usually a fraction of a second, and the new one then comes up over it, land, snow and all. Pieces and orders do not wait. After `WAIT_MS` without a picture the provinces show plain tints meanwhile, which fade out as it comes in. There is no fade for a player whose system asks for less motion.
- **Snow** (`snowInk`) lies where the art for the turn's season says (`snowSpring`, `snowFall`, `snowWinter`), on the live board or a past turn, tinted by the country under it. The art comes from how often the ground really was white from 1940 to 1970, around the middle of April, October and January: in spring the north, the Alps, the Caucasus and eastern Turkey; in fall only high mountains and Iceland; in winter most of the board, but not North Africa or Turkey's coasts. A board downloads its own season's snow and, once it is painted, the next season's, so a turn does not wait for it. A season without art has no snow.
- **Close-ups**: `light.tileSize` says the light also comes twice as sharp, in squares that many map units wide, named by column and row beside the whole picture. Once the map lies still at more than `CLOSE_UP_PIXELS` screen pixels to a map unit, `useCloseUps` paints the squares on screen and lays them over the board. Nothing sharper is loaded before that.
- **Borders** (`borders` art, `LandBordersLayer`) are one path for each pair of land provinces (`data-between="BUR MAR"`), inked by `theme.landBorders`: `inside` one country, `unowned`, or `front`, several strokes over each other. `foreground` holds the coast and the borders between seas, which never change.
- **If the browser cannot paint**, the provinces keep their plain tints over the background art. A picture that fails to load is tried twice more. Painting goes on while the tab is in the background. The last few pictures are kept, so paging through past turns does not paint them again.

---

## Relief layer

The terrain under a look is measured, not drawn by hand. `scripts/map_topo.py` builds it once per bake, and every look that sets a `topo` ink draws the same ground its own way, so the 1901 desk and any other theme's look show one Europe.

```mermaid
flowchart LR
    Tiles["AWS Terrain Tiles<br/>zoom 5, about 5 km a pixel<br/>(cached on disk)"] --> Warp
    Anchors["ANCHORS: each province's<br/>real place ↔ its board centroid<br/>+ island anchors"] --> Warp["thin-plate spline<br/>board point → real point<br/>refined by coast matching"]
    Warp --> Field["TopoField<br/>height 0..1, metres, depth 0..1"]
    Mask["board land mask<br/>(classic land + islands)"] --> Field
    Field --> Contours["contours_svg<br/>(in background.svg)"]
    Field --> Shade["map_look_relief.relief_image<br/>(Lamplit's baked relief)"]
    Field --> Pearl["map_look_pearl.relief<br/>(Pearl's baked texture)"]
```

- **Data**: the AWS Open Data Terrain Tiles (Mapzen "terrarium" PNGs) at zoom 5, tiles x 14–20 and y 6–13 (Iceland to the Caspian, the Sahara's edge to the North Cape). The bake downloads them once into `TERRAIN_TILE_CACHE` (default `~/.cache/traitorous-terrain`); nothing from them is committed except the baked art. Attribution is in `ATTRIBUTION.md`.
- **Fitting it to the board**: the board's Europe is bent so every province is clickable, so the real terrain is bent to match. `ANCHORS` pairs each province's area centroid on the board (from `geometry.json`) with the real place the province stands for, and `ISLAND_ANCHORS` adds islands no province holds (Iceland, Ireland, Corsica, Sardinia, Sicily, Crete, Cyprus and others). A smoothed thin-plate spline through those pairs places each province roughly. Then the coasts are matched: each stretch of the board's coast is paired with the nearest real coast that faces the same way (so the far shore of a strait never counts), each real coast with the nearest board coast, and the spline is fitted again through the anchors and those pairs, five times with a shrinking reach (`COAST_REACH`). This took the land on which the board and the real map disagree from about 17% to about 8%; most of the rest is the far east, past the tiles, and the White Sea. The fit takes a minute or two, so it is cached beside the tiles, keyed by everything it depends on. The board's own land mask still decides what is land: real relief that falls in the board's sea is dropped, board land the real coast does not reach takes the height of the real land around it, and the ground fades to sea level within a few map units of the board's coast. The board's own edges are never a coast (`land_mask` copies each edge row and column from the one inside it), so the relief runs to the edge of the board with no fade, false shore or streaks (#811). Board points past the tiles' edge take the depth of the real sea beside them at sea (open ocean, `OFF_TILES_DEPTH`, when none is near) and the surrounding (or typical lowland) height on land, so the edge of the data leaves no seam.
- **Heights**: `height` is 0..1 (`elevation_to_height`: 200 m ≈ 0.15, 1000 m ≈ 0.45, 4000 m ≈ 0.95) so lowland hills still get a contour; `metre_levels(step)` gives contour levels in real metres. Hill shading reads true `metres` with a fixed vertical exaggeration, so plains stay flat and only real slopes catch the light. `depth` is 0..1 down to 5000 m (`sounding_levels`).
- To tune the fit, edit `ANCHORS` / `ISLAND_ANCHORS` or the coast-matching constants and rebake; a check that overlays the warped real coastline on the board's land is the quickest way to see a misplaced anchor.

---

## How a look reaches the map

```mermaid
flowchart LR
    Prefs["useDisplayPrefs<br/>theme, mapLook"] -->|setMapTheme| Store["mapPackStore"]
    Device["localStorage copy"] -->|read at start| Store
    Store -->|"fetchMapPack(mapId, theme, look)"| Loader["mapPackLoader"]
    Loader -->|"resolveSkin, applySkinArt, applySkinStyle"| Pack["LoadedMapPack<br/>activeSkin"]
    Pack --> Map["GameMap, MiniMap, flags, names"]
```

- The map pack store reads the device's saved theme and pick when it starts, so the first load is already in the right look, and `useDisplayPrefs` hands it every later change (`setMapTheme`, beside writing `data-theme`). A change refetches only the maps whose look it changes.
- `fetchMapPack(mapId, theme, look)` resolves the look (`resolveSkin`: the player's pick if the map has it, else the first look that names the theme, else `defaultSkin`, else none; the backend's `find_skin` agrees), replaces the art slots it sets and lays its style patch over `style.json` (`src/map/mapSkins.ts`) before building the pack, so everything downstream (fills, borders, names, flags, the mini maps) reads the look through `useMapPack()` with no extra props. The loaded pack records the look it was built with in `activeSkin`, and keeps the style without the look's changes in `packStyle`, which the tiles in Display Settings draw the other looks from.
- Each look's pack is cached separately (keyed by map id, theme and pick), so switching back is instant.
- In production the backend reads map packs from `public.map_packs`, which each deploy fills from `maps/` (`scripts/seed_maps.py`). The row keeps the looks in its `skins` and `default_skin` columns (`upsert_map_pack` writes them, `manifest_from_row` reads them back), and everything under `art/`, close-up squares included, is uploaded with the rest of the pack's art. A row saved before those columns existed reads as a map with no looks.
- The backend checks every look when it reads a manifest (`domain/map_skins.py`, `check_skins`): a patch key the style layer does not have, a power or province type the map does not define, or a value the style layer would refuse makes the manifest unreadable (`InvalidMapAssetError`).

---

## Invariants

- A look follows the player's pick and theme, both display preferences. It never enters `GameState`, orders, or any request to the backend other than fetching the map's files.
- Every manifest field a look needs must reach `public.map_packs`: local dev, the tests and E2E read `maps/` straight from disk, so only the Supabase round trip (`test_supabase_map_store.py`, `test_postgrest_live_map_packs.py`) shows a field production drops.
- **Painted land stays cheap to move**: the painted board and its close-ups are opaque images, nothing see-through covers the whole board, and coast and borders are drawn in short solid pieces (`splitLongStrokes`). A live filter, a blend mode or a long unbroken stroke would bring back the work the painting saves.
- Every close-up square a look's `tileSize` promises is in the pack (`test_map_skins.py`), since the browser works out their names.
- A look never changes a country's colour or flag, only how light and how colourful its land and arrows are (`test_map_skins.py`).
- Every look keeps its powers apart: piece colours at least ΔE00 20 from each other, land fills at least 12 from each other and 8 from neutral land and sea (`powerColors.test.ts`).
- A look changes art and style only, never placements, nodes, geometry or rules, so every look of a map shares one layout and one game.
- **Two-slot art rule:** author pack and look art as SVG using canonical filenames (`background.{svg,webp}`, `foreground.svg`); ship the static `background` under province fills as a built 2× WebP image (`kind: "image"` with blurs/grain baked in), keep `foreground` borders and coastlines as filter-free live SVG (`kind: "svg"`), and avoid full-board `overlay` layers. A look painted in code (Pearl, Map Table) bakes to the same 2× WebP, with its script as the source in place of `background.svg`. The see-through snow art is only ever painted from, never laid on the board.
- A theme is only a request to a map: a map with no look for it shows its default look.
- The Map Studio works on a map's own art and style. A Studio bundle carries no looks (`StudioMapBundle` drops them), so a copied pack never points at look art it does not have.

---

## Related docs

- [Map Renderer](../frontend/map-renderer.md): how the pack's layers are drawn.
- [Custom Maps guide](../guides/custom-maps.md): the pack format, including `skins`.
- [Themes](themes.md): the interface themes that pick a map's look.
- [State Management](../frontend/state-management.md#display-preferences-usedisplayprefs): how display preferences load and save.
