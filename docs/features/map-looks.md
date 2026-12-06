# Map Looks

A map can ship more than one look: the same provinces, placements and rules drawn with different art and colours (for `europe_1901`: Classic today, with Survey and Lamplit planned). Each player picks the look they see, as a display preference. The look never changes the game, and two players in one match can see different looks.

## Contents

- [User-facing behavior](#user-facing-behavior)
- [What a look is](#what-a-look-is)
- [How a look reaches the map](#how-a-look-reaches-the-map)
- [Invariants](#invariants)
- [Related docs](#related-docs)

---

## User-facing behavior

- **Map look** sits at the top of the **Board** tab of **Display Settings** (top bar account menu), on desktop and phone alike. It lists the looks of the map that is open, and is hidden while that map has only one.
- The choice is kept per map: picking a look for Europe leaves every other map in its own default look.
- It saves like every other display preference: on the device at once, then to the account (see [Display Preferences](../frontend/state-management.md#display-preferences-usedisplayprefs)).
- A map the player never picked a look for shows the map's default look (`defaultSkin`). A saved look the map no longer has also falls back to the default.
- Switching looks keeps the board on screen and swaps the new look in once it has loaded. If it cannot load, the board stays in the look it had.
- The lobby's mini maps take the colours of the look the player picked for that map.

---

## What a look is

A look is an entry in the pack's `manifest.json` under `skins` (`MapSkinDef`):

| Key | Meaning |
| :--- | :--- |
| `id` | `^[a-z][a-z0-9_-]{0,31}$`, unique within the map. This is what a player's choice stores. |
| `name` | What the Display Settings list shows (1 to 40 characters). |
| `art` | Optional `defs`, `background`, `overlay` and `foreground` slots, each an `ArtLayerRef`. A slot the look sets replaces the pack's art for that slot; a slot it leaves out keeps the pack's. Look art lives under the pack's `art/` folder (for example `art/skins/survey/background.svg`) and is served by the same `/api/maps/{map_id}/art/...` route. |
| `style` | Optional patch over `style.json`: `theme`, `typography` (per province type) and `powers` (per power). Each entry is merged key by key over the pack's value. Province placements (`provinces`) and `coastTags` cannot be patched, so every look shares one layout. |

`defaultSkin` names the look players see until they pick one. Without it, the pack's own art and style are the default. A map has at most 8 looks.

```json
"skins": [
  { "id": "classic", "name": "Classic" },
  {
    "id": "survey",
    "name": "Survey",
    "art": { "background": { "kind": "svg", "asset": "art/skins/survey/background.svg" } },
    "style": { "theme": { "seaFill": "#a7b7b9" }, "powers": { "FRANCE": { "fillColor": "#2f5a94" } } }
  }
],
"defaultSkin": "classic"
```

`europe_1901` currently has one look, `classic`, which is the pack's own art and style unchanged.

---

## How a look reaches the map

```mermaid
flowchart LR
    Prefs["useDisplayPrefs<br/>mapLooks: { mapId: lookId }"] -->|setMapLookChoices| Store["mapPackStore"]
    Device["localStorage copy"] -->|read at start| Store
    Store -->|"fetchMapPack(mapId, lookId)"| Loader["mapPackLoader"]
    Loader -->|"resolveSkin, applySkinArt, applySkinStyle"| Pack["LoadedMapPack<br/>activeSkin"]
    Pack --> Map["GameMap, MiniMap, flags, names"]
```

- `DisplayPrefs.mapLooks` holds the player's choice for each map, cleaned by `sanitizeMapLooks` (`utils/mapLookPrefs.ts`) like every other saved preference.
- The map pack store reads the device's copy when it starts, so the first load is already in the chosen look, and `useDisplayPrefs` hands it every later change (`setMapLookChoices`).
- `fetchMapPack(mapId, lookId)` resolves the look (`resolveSkin`: the chosen one, else `defaultSkin`, else none), replaces the art slots it sets and lays its style patch over `style.json` (`src/map/mapSkins.ts`) before building the pack, so everything downstream (fills, borders, names, flags, the mini maps) reads the look through `useMapPack()` with no extra props. The loaded pack records the look it was built with in `activeSkin`.
- Each look is cached separately (keyed by map id and look), so switching back is instant.
- The backend checks every look when it reads a manifest (`domain/map_skins.py`, `check_skins`): a patch key the style layer does not have, a power or province type the map does not define, or a value the style layer would refuse makes the manifest unreadable (`InvalidMapAssetError`).

---

## Invariants

- A look is a display preference. It never enters `GameState`, orders, or any request to the backend other than fetching the map's files.
- A look changes art and style only, never placements, nodes, geometry or rules, so every look of a map shares one layout and one game.
- A saved look is only a request: a map that lacks it shows its default look.
- The Map Studio works on a map's own art and style. A Studio bundle carries no looks (`StudioMapBundle` drops them), so a copied pack never points at look art it does not have.

---

## Related docs

- [Map Renderer](../frontend/map-renderer.md): how the pack's layers are drawn.
- [Custom Maps guide](../guides/custom-maps.md): the pack format, including `skins`.
- [State Management](../frontend/state-management.md#display-preferences-usedisplayprefs): how display preferences load and save.
