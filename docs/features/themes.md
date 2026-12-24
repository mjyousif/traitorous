# Interface Themes

Each player picks how the app around the map looks: **1901** (the default — a dark umber Edwardian desk), **Slate** (dark slate with brass accents) or **Frutiger Aero** (glossy sky-blue glass). A theme changes only what that player sees, and adding one is a stylesheet, not a code change.

## Contents

- [User-facing behavior](#user-facing-behavior)
- [How a theme reaches the screen](#how-a-theme-reaches-the-screen)
- [Invariants](#invariants)
- [Related docs](#related-docs)

---

## User-facing behavior

- **Frutiger Aero is behind a flag** (`ENABLE_AERO_THEME`, off by default in production). While it is off, Theme offers only 1901 and Slate, and a player who had picked Aero sees 1901; their saved choice is kept and comes back when the flag is on. See [Frutiger Aero Behind a Flag](../architecture/feature-flags.md#frutiger-aero-behind-a-flag).
- The choice is **Theme**, at the top of the Board Appearance tab of Display Settings, with sample buttons drawn in each theme. It works the same on desktop and on a phone.
- The theme also picks how the map is drawn: the 1901 theme draws Europe as the Map Table, a dark relief map, and lets the player pick its light version or the older Lamplit under **Map**; Frutiger Aero draws it in Pearl (pearl land with vivid country colours and baked relief and shimmer, to go with the bubble pieces), and Slate in Classic (see [Map Looks](map-looks.md)).
- 1901 and Frutiger Aero also bring their own pieces: 1901 painted wooden Kriegsspiel blocks with a field gun or a dreadnought, Frutiger Aero clear soap bubbles with a palm tree or a dolphin inside. Their rings, badges, banners and arrows change to match (ink and brass, glass and glow). With those themes Display Settings shows the theme's pieces in place of the Slate disc piece. The theme's pieces carry its own marks unless the player picks other Army and fleet marks for them (swords and ship, tank and warship, or letters, inked in ivory on a block and in the power's colour in a bubble) (see [Theme Pieces & Markers](../frontend/map-renderer.md#theme-pieces--markers)).
- It is saved like every other display preference: in this browser only (see [Display Preferences](../frontend/state-management.md#display-preferences-usedisplayprefs)).
- A theme restyles the top bar, the sidebars and order panel, the map's zoom bar and floating controls, buttons, tabs, cards, fields, badges, dialogs, press and the toast. The map itself keeps the map pack's colours.
- **1901** goes furthest: brass-plate, leather and sealing-wax buttons, letterpress order tabs, rubber-stamp status badges, a wax seal pressed onto the turn footer's Finalize, dialogs as cream letters in sepia ink, every corner cut nearly square, the lobby's featured game mounted in a double brass frame, and press messages and the toast as typewritten telegrams.

---

## How a theme reaches the screen

```mermaid
flowchart LR
  P["Display Settings → DisplayPrefs.theme"] --> H["&lt;html data-theme&gt;"]
  H --> T["styles/theme-&lt;id&gt;.css<br/>palette + component tokens"]
  T --> C["shared components<br/>(Button, ToggleButton, Card, TextInput,<br/>StatusBadge, Modal, sidebar, HUD, top bar)"]
  T --> S["surfaces: a dialog (letter),<br/>a press message or the toast (telegram)<br/>may get a palette of their own"]
  T --> L["theme-bridge.css<br/>leftover one-off shades follow the palette"]
```

- A theme package is one file, `frontend/src/styles/theme-<id>.css`. It sets the palette and the tokens each shared component reads. Everything a component draws (colour, border, shadow, font, decoration) comes from those tokens; a caller sets only layout.
- A surface (`data-surface="letter"` on every dialog, `"card"` on the top bar's menus, `"telegram"` on press messages and the toast) may get a palette of its own, and every control inside follows.
- The mechanics, the token families and the tests that hold them are in [Styling & Themes](../frontend/styling-and-themes.md#theme-packages).

---

## Invariants

- The Slate theme keeps the pre-theme slate look. Every token's base value in `theme-default.css` is the exact value the app originally used, and changes are checked by comparing computed styles against `main`.
- A theme never enters `GameState` or reaches the backend; it is a display preference like piece style.
- A theme with pieces of its own always wins over the player's piece style. Its marks are a separate choice (`themeUnitMark`, the theme's own by default), shared by every theme with pieces and kept apart from Slate's `unitMark`, so neither choice changes the other. Only `boardPieces` (`utils/themePieces.ts`) decides what the board draws.
- Theme pieces take marks, never another theme's or the player's body: a new theme brings one body that draws any `UnitMarkGlyph`, and a new mark costs nothing extra on theme pieces.
- No component stylesheet holds a colour literal (`styles/themeLiterals.test.ts`), so nothing stays the same colour in every theme.
- Every theme package declares its tokens on surfaces too (`styles/themeSurfaces.test.ts`), or Default's would win inside every dialog.

---

## Related docs

- [Styling & Themes](../frontend/styling-and-themes.md#theme-packages)
- [Display Preferences](../frontend/state-management.md#display-preferences-usedisplayprefs)
