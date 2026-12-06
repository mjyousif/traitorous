# Territory Names (Full or Abbreviated)

Each player chooses whether territories are shown by their full name ("Budapest", "Mid-Atlantic Ocean") or by its upper-case three-letter province code ("BUD", "MAO"). The choice changes the map, the order panel and press links at once, and it only changes what that player sees.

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
  - **Map**: land names, sea names and the **Name as piece** pills show abbreviations. A sea abbreviation sits at the centre of its sea's name placement, at the same angle, on one line.
  - **Orders panel**: unit cards, order lines ("Defending PAR"), move, support, convoy and retreat targets, and the build and coast menus.
  - **Press**: every linked territory in a message shows as its abbreviation, whatever the writer typed ("Burgundy" reads "BUR").
- With **Full names** on, press shows messages exactly as typed, as it always has: a typed code stays a code.
- The lobby's mini maps carry no names and are unchanged.

---

## The abbreviations

The abbreviation is the territory's existing province code, in capitals: the same code the server, the orders and the order panel's code chips already use (`BUD`, `STP`, `NAF`, `MAO`, `LYO`). There is no separate abbreviation table to keep in step; `provinceAbbreviation` in `frontend/src/data/provinceAbbreviations.ts` returns the code.

---

## How names reach each surface

`App.tsx` builds the table that is shown, `withTerritoryNames(provinces, displayPrefs.territoryNames)`. For full names it is the server's table itself; for abbreviations it is a copy with every `name` replaced, cached per table so memoised children keep the same object. That table goes to `GameWorkspace` and `AppModals`, so everything that reads names through `provinceName(provinces, code)` or `provinces[code].name` follows the choice with no extra props. Game logic (order building, hooks that talk to the server) keeps the server's table.

Sea names take the same path as land names: `MapNamesLayer` draws every named province (land, coast and sea) from `provinces[code].name` at its placement in the map pack's `style.json` (built into the shared layout by `src/map/`), so abbreviations need no sea-specific code. A province type's typography (`style.typography` in the map pack's `style.json`) says how it is set: seas in italic capitals, land in bold. Every full sea name is set at one size (the Eastern Mediterranean's 10.8, both lines of a two-line name), except the narrow Helgoland Bight (8.4), Skagerrak (9.2) and Gulf of Bothnia (8.8). The sea typography also gives one `abbreviationSize` and `abbreviationSpacing`, and with abbreviations on every sea code is set at it. A code shares its full name's placement, but a placement may add an `abbreviationOffset` or `abbreviationAngle` to move or turn only the code (Albania's "ALB", Constantinople's "CON"). Impassable terrain is unnamed. The NC/SC/EC coast tags are SVG snippets in the same `style.json` (`coastTags`).

```mermaid
flowchart LR
    Prefs["useDisplayPrefs<br/>territoryNames"] --> App["App.tsx<br/>withTerritoryNames()"]
    Server["provinces from server"] --> App
    App -->|"shown table"| WS["GameWorkspace / AppModals"]
    WS --> Map["GameMap<br/>land and sea names, pills"]
    WS --> Orders["MacroSidebar<br/>cards, order text, menus"]
    WS --> Press["PressMessageList<br/>province links"]
```

---

## Press links

`splitProvinceRefs` (`frontend/src/utils/pressHelpers.ts`) finds the territories a message names so each can be linked to the map:

- Full names in any case ("burgundy", "Mid-Atlantic Ocean"). They are read through `withFullNames(provinces)`, which hands back the server's table when given the abbreviated copy, so they still match when the reader chose codes.
- Codes in capitals only ("BUR", "MAO"), so ordinary words such as "war" or "bur" are left alone.

A link keeps the text the writer typed, unless the reader chose abbreviations: then it shows the abbreviation from the shown table. `showsAbbreviations(provinces)` tells the two tables apart, so press needs no extra prop.

---

## Invariants

- The choice is a display preference: it never enters `GameState`, orders or any request to the backend. Order and adjudication code always works with province codes.
- Only the table passed to views is changed. `useGameSession`'s `provinces` keeps the server's names.
- An abbreviation is always the territory's existing province code (`provinceAbbreviations.test.ts`).
- Every sea has a name placement, so it has an abbreviated label too (the map-layout tests in `src/map/` check the placements; `MapNamesLayer.test.tsx` checks the abbreviations).

---

## Related docs

- [Display settings menu](../frontend/sidebar-and-controls.md)
- [Display Preferences (`useDisplayPrefs`)](../frontend/state-management.md#display-preferences-usedisplayprefs)
- [Map renderer](../frontend/map-renderer.md)
- [Press & Diplomacy](press-and-diplomacy.md)
