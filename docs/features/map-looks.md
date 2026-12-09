# Map Looks

A map can ship more than one look: the same provinces, placements and rules drawn with different art and colours (for `europe_1901`: Classic and Lamplit). The look follows the player's [Theme](themes.md): each look names the themes it is drawn for, so the 1901 theme draws Europe in Lamplit and the Default and Frutiger Aero themes in Classic. The look never changes the game, and two players in one match can see different looks.

## Contents

- [User-facing behavior](#user-facing-behavior)
- [What a look is](#what-a-look-is)
- [Europe's looks](#europes-looks)
- [How a look reaches the map](#how-a-look-reaches-the-map)
- [Invariants](#invariants)
- [Related docs](#related-docs)

---

## User-facing behavior

- There is no separate look setting. **Theme** sits at the top of the **Board Appearance** tab of **Display Settings** (top bar account menu), on desktop and phone alike, and picking a theme restyles both the app and the map.
- A map draws the look that names the player's theme (`themes`), else its default look (`defaultSkin`), else its own art and style. A map with no look for the 1901 theme simply stays in its default.
- The theme saves like every other display preference: on the device at once, then to the account (see [Display Preferences](../frontend/state-management.md#display-preferences-usedisplayprefs)).
- Switching to a theme with another look keeps the board on screen and swaps the new look in once it has loaded. If it cannot load, the board stays in the look it had.
- The lobby's mini maps take the colours of the look the theme draws.

---

## What a look is

A look is an entry in the pack's `manifest.json` under `skins` (`MapSkinDef`):

| Key | Meaning |
| :--- | :--- |
| `id` | `^[a-z][a-z0-9_-]{0,31}$`, unique within the map. The loaded pack records it in `activeSkin`. |
| `name` | The look's name (1 to 40 characters). |
| `themes` | The interface themes (`DisplayPrefs.theme` ids, for example `"1901"`) that draw the map in this look. A theme may be named by only one look of a map. |
| `art` | Optional `defs`, `background`, `overlay` and `foreground` slots, each an `ArtLayerRef`. A slot the look sets replaces the pack's art for that slot; a slot it leaves out keeps the pack's. Look art lives under the pack's `art/` folder (for example `art/skins/lamplit/background.webp`) and is served by the same `/api/maps/{map_id}/art/...` route. |
| `style` | Optional patch over `style.json`: `theme`, `typography` (per province type) and `powers` (per power). Each entry is merged key by key over the pack's value. Province placements (`provinces`) and `coastTags` cannot be patched, so every look shares one layout. |

`defaultSkin` names the look for every theme no look names. Without it, the pack's own art and style are the default. A map has at most 8 looks.

```json
"skins": [
  { "id": "classic", "name": "Classic" },
  {
    "id": "lamplit",
    "name": "Lamplit",
    "themes": ["1901"],
    "art": { "background": { "kind": "image", "asset": "art/skins/lamplit/background.webp" } },
    "style": { "theme": { "seaFill": "#1b1611" }, "powers": { "FRANCE": { "fillColor": "#3f5d66" } } }
  }
],
"defaultSkin": "classic"
```

---

## Europe's looks

`europe_1901` ships two looks: **Classic** for the Default and Frutiger Aero themes (`defaultSkin`), and **Lamplit** for the 1901 theme.

| Look | Paper and sea | Borders and coast | Territory | Names | Order arrows |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Classic | `art/background.webp` (2× raster baked from `art/background.svg` with the `#Shape` coastline shadow) and `style.json`, unchanged | `art/foreground.svg` in black ink | The game colours, tinted | Libre Baskerville | The standard arrows |
| Lamplit | The 1901 theme's umber desk: umber land, near-black sea with coast rings, a gilt graticule, and baked paper grain/vignette (`background.webp` from `background.svg`) | The theme's gold ink, hand-drawn and simplified (`foreground.svg`) | Lighter muted hues for the dark paper, tinted and hatched | EB Garamond (the 1901 theme's body font) in the theme's ivory, with a dark halo | Chalk: each power's colour mixed toward cream, hand-drawn, no halo |

- Only the territory fill changes colour (`fillColor` and `pattern`). Each power's `color`, `lightBg` and flag stay the same in every look, so pieces, sidebar flags and standings read the same whichever look a player picks.
- Lamplit takes its colours from the 1901 theme's palette (`styles/theme-1901.css`: surfaces, gold, ivory), so the board and the panels around it read as one desk. Its fonts are self-hosted with the app's other fonts (`styles/fonts.css`). The theme's other faces were measured for the names too: IM Fell English SC and Special Elite (the theme's telegram face) have many-node glyphs that made Firefox's renderer work about a quarter to a third harder on every zoom and drag, while EB Garamond costs no more than Classic's Libre Baskerville.
- **Two-slot pattern for every pack and look (#621):** author art as SVG using canonical slot filenames (`background.{svg,webp}`, `foreground.svg`). Under the province fills (`background`), ship a 2× WebP image baked from that SVG (including blurs, gradients, paper grain, and vignette). Over the fills (`foreground`), keep filter-free live SVG so lines stay crisp at any zoom. Avoid full-board translucent `overlay` textures—a separate RGBA overlay layer cuts Firefox no-GPU frame rates by 30–35%, whereas baking grain into `background.webp` shows through translucent fills at zero compositing cost.
- `scripts/build_map_looks.py` (invoked directly or via `python scripts/map_cli.py bake-art --all`) builds `maps/europe_1901/art/` deterministically:
  - **Classic**: rasterizes `art/background.svg` (applying the `#Shape` coastline CSS) into `art/background.webp`, keeping `art/background.svg` as the source and `art/foreground.svg` as live SVG.
  - **Lamplit** (`art/skins/lamplit/`): writes `background.svg` (sea, coast rings, land, graticule), composites the deterministic paper grain and vignette into `background.webp` at twice the map's size, and writes `foreground.svg` (hand-drawn borders and a sub-pixel simplified coastline).
  - Rasterization runs through `scripts/rasterize_svg.mjs` using the frontend's Playwright with Chrome (`deviceScaleFactor: 2`) and saves WebP via Pillow (`quality=82, method=6, RGB`). The script needs `numpy`, Pillow and the frontend's Playwright with Chrome, which the app does not; rebuilding with no change to the script or classic art produces byte-identical files.
- `map_validator.py` rejects any live SVG `<filter>` (`LIVE_SVG_FILTER`) and warns on un-baked SVG backgrounds (`SVG_BACKGROUND_ART`), full-board overlays (`OVERLAY_ART_PERF`), and oversized foregrounds (`LARGE_FOREGROUND_SVG`). Every line in `foreground.svg` is hand-drawn once by a smooth displacement field that depends only on position, so a border still meets the coastline it ends on, and every ink is opaque, pre-blended with the paper, since a translucent outline is drawn in pieces inside a group of its own.
- The looks' colours, fonts and arrows are the `style` patches in `manifest.json`, so they can be tuned without rebuilding the art.

---

## How a look reaches the map

```mermaid
flowchart LR
    Prefs["useDisplayPrefs<br/>theme"] -->|setMapTheme| Store["mapPackStore"]
    Device["localStorage copy"] -->|read at start| Store
    Store -->|"fetchMapPack(mapId, theme)"| Loader["mapPackLoader"]
    Loader -->|"resolveSkin, applySkinArt, applySkinStyle"| Pack["LoadedMapPack<br/>activeSkin"]
    Pack --> Map["GameMap, MiniMap, flags, names"]
```

- The map pack store reads the device's saved theme when it starts, so the first load is already in the right look, and `useDisplayPrefs` hands it every later change (`setMapTheme`, beside writing `data-theme`). A theme change refetches only the maps whose look it changes.
- `fetchMapPack(mapId, theme)` resolves the look (`resolveSkin`: the look whose `themes` hold the theme, else `defaultSkin`, else none), replaces the art slots it sets and lays its style patch over `style.json` (`src/map/mapSkins.ts`) before building the pack, so everything downstream (fills, borders, names, flags, the mini maps) reads the look through `useMapPack()` with no extra props. The loaded pack records the look it was built with in `activeSkin`.
- Each theme's pack is cached separately (keyed by map id and theme), so switching back is instant.
- In production the backend reads map packs from `public.map_packs`, which each deploy fills from `maps/` (`scripts/seed_maps.py`). The row keeps the looks in its `skins` and `default_skin` columns (`upsert_map_pack` writes them, `manifest_from_row` reads them back), and art under `art/skins/` is uploaded with the rest of the pack's art. A row saved before those columns existed reads as a map with no looks.
- The backend checks every look when it reads a manifest (`domain/map_skins.py`, `check_skins`): a theme named by two looks, a patch key the style layer does not have, a power or province type the map does not define, or a value the style layer would refuse makes the manifest unreadable (`InvalidMapAssetError`).

---

## Invariants

- A look follows the player's theme, a display preference. It never enters `GameState`, orders, or any request to the backend other than fetching the map's files.
- Every manifest field a look needs must reach `public.map_packs`: local dev, the tests and E2E read `maps/` straight from disk, so only the Supabase round trip (`test_supabase_map_store.py`, `test_postgrest_live_map_packs.py`) shows a field production drops.
- A look changes art and style only, never placements, nodes, geometry or rules, so every look of a map shares one layout and one game.
- **Two-slot art rule:** author pack and look art as SVG using canonical filenames (`background.{svg,webp}`, `foreground.svg`); ship the static `background` under province fills as a built 2× WebP image (`kind: "image"` with blurs/grain baked in), keep `foreground` borders and coastlines as filter-free live SVG (`kind: "svg"`), and avoid full-board `overlay` layers.
- A theme is only a request to a map: a map with no look for it shows its default look.
- The Map Studio works on a map's own art and style. A Studio bundle carries no looks (`StudioMapBundle` drops them), so a copied pack never points at look art it does not have.

---

## Related docs

- [Map Renderer](../frontend/map-renderer.md): how the pack's layers are drawn.
- [Custom Maps guide](../guides/custom-maps.md): the pack format, including `skins`.
- [Themes](themes.md): the interface themes that pick a map's look.
- [State Management](../frontend/state-management.md#display-preferences-usedisplayprefs): how display preferences load and save.
