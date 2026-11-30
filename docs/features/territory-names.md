# Territory Names (Full or Abbreviated)

Each player chooses whether territories are shown by their full name ("Budapest", "Mid-Atlantic Ocean") or by an upper-case three-letter abbreviation ("BUD", "MID"). The choice changes the map, the order panel and press links at once, and it only changes what that player sees.

## Contents

- [User-facing behavior](#user-facing-behavior)
- [The abbreviations](#the-abbreviations)
- [How names reach each surface](#how-names-reach-each-surface)
- [Press links](#press-links)
- [Invariants](#invariants)
- [Related docs](#related-docs)

---

## User-facing behavior

- The toggle is **Territory names** in the top bar's account menu, under **Display Settings**: **Full names** (the default) or **Abbreviations**. It works the same on desktop and in the phone menu.
- The choice is saved like every other display preference: on the device at once, then to the account (see [Display Preferences](../frontend/state-management.md#display-preferences-usedisplayprefs)).
- With **Abbreviations** on:
  - **Map**: land names, sea names and the **Name as piece** pills show abbreviations. Sea abbreviations sit at the centre of where the full name was set, at the same angle.
  - **Orders panel**: unit cards, order lines ("Defending PAR"), move, support, convoy and retreat targets, and the build and coast menus.
  - **Press**: every linked territory in a message shows as its abbreviation, whatever the writer typed ("Burgundy" reads "BUR").
- With **Full names** on, press shows messages exactly as typed, as it always has: a typed code stays a code.
- The lobby's mini maps carry no names and are unchanged.

---

## The abbreviations

Most abbreviations are the province code in capitals. The seas whose common abbreviation differs from the code are listed in `ABBREVIATION_OVERRIDES` in `frontend/src/data/provinceAbbreviations.ts`:

| Sea | Code | Shown |
| :--- | :--- | :--- |
| Gulf of Lyon | `LYO` | `GOL` |
| Mid-Atlantic Ocean | `MAO` | `MID` |
| North Atlantic Ocean | `NAO` | `NAT` |
| Norwegian Sea | `NWG` | `NRG` |
| Tyrrhenian Sea | `TYS` | `TYN` |

Every other territory, including St. Petersburg (`STP`), North Africa (`NAF`) and Denmark (`DEN`), shows its code.

---

## How names reach each surface

`App.tsx` builds the table that is shown, `withTerritoryNames(provinces, displayPrefs.territoryNames)`. For full names it is the server's table itself; for abbreviations it is a copy with every `name` replaced, cached per table so memoised children keep the same object. That table goes to `GameWorkspace` and `AppModals`, so everything that reads names through `provinceName(provinces, code)` or `provinces[code].name` follows the choice with no extra props. Game logic (order building, hooks that talk to the server) keeps the server's table.

The sea names on the map are fixed SVG text, so they get their own path: `getSharedMapNamesSvg(style, territoryNames)` returns either the original markup or `abbreviateSeaNames(...)` of it, built once at load.

```mermaid
flowchart LR
    Prefs["useDisplayPrefs<br/>territoryNames"] --> App["App.tsx<br/>withTerritoryNames()"]
    Server["provinces from server"] --> App
    App -->|"shown table"| WS["GameWorkspace / AppModals"]
    WS --> Map["EuropeMap<br/>land names, pills"]
    WS --> Orders["MacroSidebar<br/>cards, order text, menus"]
    WS --> Press["PressMessageList<br/>province links"]
    Prefs -->|"territoryNames"| Seas["MapNamesLayer<br/>getSharedMapNamesSvg()"]
```

---

## Press links

`splitProvinceRefs` (`frontend/src/utils/pressHelpers.ts`) finds the territories a message names so each can be linked to the map:

- Full names in any case ("burgundy", "Mid-Atlantic Ocean"). They come from the map data as well as the table, so they still match when the table holds abbreviations.
- Codes and abbreviations in capitals only ("BUR", "MID", "GOL"), so ordinary words such as "war" or "mid" are left alone.
- Full names are tried before codes, so "Mid-Atlantic Ocean" is one link and is not cut short at "Mid".

A link keeps the text the writer typed, unless the reader chose abbreviations: then it shows the abbreviation from the shown table. `showsAbbreviations(provinces)` tells the two tables apart, so press needs no extra prop.

---

## Invariants

- The choice is a display preference: it never enters `GameState`, orders or any request to the backend. Order and adjudication code always works with province codes.
- Only the table passed to views is changed. `useGameSession`'s `provinces` keeps the server's names.
- Every territory has exactly one abbreviation of three capital letters, and no abbreviation is another territory's code (`provinceAbbreviations.test.ts`).
- Every sea named on the map has an abbreviated label (`provinceAbbreviations.test.ts` checks `SEA_NAME_TEXT_IDS` against the shared sea SVG).

---

## Related docs

- [Display settings menu](../frontend/sidebar-and-controls.md)
- [Display Preferences (`useDisplayPrefs`)](../frontend/state-management.md#display-preferences-usedisplayprefs)
- [Map renderer](../frontend/map-renderer.md)
- [Press & Diplomacy](press-and-diplomacy.md)
