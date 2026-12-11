# Display Settings

Display Settings let each player choose how the app and the board look to them: spacing, where the zoom buttons sit, the theme, how pieces are drawn and how big, territory names, the order of the standings and which events play a sound. A choice changes only that player's screen. It never enters a match's state or reaches the game server, so two players in one match can see the same board drawn quite differently. This page covers the whole menu and how choices are saved. Some settings have pages of their own, linked below.

## Contents

- [What the Player Sees](#what-the-player-sees)
- [Every Setting](#every-setting)
- [How Choices Are Saved](#how-choices-are-saved)
- [Invariants](#invariants)
- [Not Yet](#not-yet)
- [Related Docs](#related-docs)

## What the Player Sees

**Display Settings** is in the account menu whenever a board is open. It opens a dialog with three categories (a sidebar on a wide screen, tabs on a phone):

- **Interface**: Spacing (and Order buttons under Compact), Zoom controls, Map, Standings order.
- **Board Appearance**: Theme, Piece style, Army and fleet marks, Unit size, Territory names, with a small piece preview.
- **Notifications**: Sound effects, a switch per kind of event, and when sounds play.

Every change applies to the board behind the dialog at once. A status line says where the choice is saved: "Saved to your account", or "Saved on this device. Sign in to keep it across devices". The controls are described in [Sidebar & Controls](../frontend/sidebar-and-controls.md#top-bar-display-settings).

## Every Setting

| Setting | Choices (default first) | What it changes | More |
| :--- | :--- | :--- | :--- |
| Spacing | Normal, Compact | Sidebar padding; Compact draws order cards and past-turn rows as one-line rows | [Orders](orders-and-finalizing.md) |
| Order buttons | Symbols, Letters | The order-type buttons on Compact rows (shield, arrow… or `H`, `M`, `S`, `C`) | Shown only under Compact |
| Zoom controls | Top left, Top right, Bottom left, Bottom right, Hidden | Where the zoom and Fit Map buttons sit on a wide screen; Hidden removes them (phones too) | [Map Renderer](../frontend/map-renderer.md#pan--zoom-engine) |
| Map | Smooth zoom on/off | The map options, the same list as the panel under Fit Map | [Map Options](map-options.md) |
| Standings order | By Score, Default | Standings sorted by centres and units with ranks, or in the standard order of the Great Powers | |
| Theme | Default, Frutiger Aero, 1901 | The app's look, and which of a map's looks is drawn | [Themes](themes.md), [Map Looks](map-looks.md) |
| Piece style | Star seat, Classic, Compact pieces, Command flags, Name as piece | How a unit is drawn on the map | [Map Renderer](../frontend/map-renderer.md#piece-styles--layouts) |
| Army and fleet marks | Swords and ship, Tank and warship, NATO symbols, A and F letters | The mark on each piece, and the unit icons in the order panel | |
| Unit size | 100%, from 75% to 200% in steps of 5 | Every piece, and by a third as much the order arrows and badges | |
| Territory names | Full names, Abbreviations | Map labels, the order panel and press links | [Territory Names](territory-names.md) |
| Sound effects | On, Off; a switch per event; Always or Only in a background tab | Chimes for direct messages, public and anonymous press, turns, clock votes and host actions | [Notifications & Sound](notifications-and-sound.md) |

- **A theme with pieces of its own wins.** The 1901 theme draws blocks and Frutiger Aero draws bubbles, whatever Piece style says. Their Army and fleet marks dropdown offers the theme's own marks (the default) and the four marks above; that choice is saved apart from the Default theme's, so switching themes keeps both.
- **The piece preview** shows the option under the pointer in either dropdown before it is picked: a stretch of board with an army on a supply centre, an empty centre and a fleet at sea, drawn with the map's own pieces.
- **Phones** use the same settings. Spacing and the piece settings apply there too; the phone's zoom buttons sit in the bottom-right corner unless Hidden is picked.

## How Choices Are Saved

Display settings belong to the browser, not the account (#724). Several of them (spacing, unit size, zoom controls) suit one screen and not another, and keeping a second copy on the account let devices, tabs and app versions overwrite each other.

```mermaid
sequenceDiagram
    participant P as Player
    participant H as useDisplayPrefs
    participant LS as localStorage<br/>traitorous_display_prefs
    participant T as Other tabs
    participant SB as Supabase Auth<br/>user_metadata (old copy)

    P->>H: change a setting
    H->>H: apply at once
    H->>LS: merge in the changed setting
    LS-->>T: storage event, they apply it
    Note over H,SB: Sign-in on a browser with nothing saved (once)
    H->>SB: read the copy older versions saved
    alt the account has one, and nothing was chosen meanwhile
        SB-->>H: prefs
        H->>LS: apply and store them
    else no copy, a failed read, or a newer choice here
        H->>H: keep what this browser has
    end
```

- **In this browser only.** Every change is written to `localStorage` at once, and nothing is written to the account or the game server. Whoever uses the browser (a guest or any account) shares the same settings, and signing in, out or into another account changes nothing. The dialog says "Saved in this browser. Other devices keep their own settings."
- **Only the changed setting is written.** It is merged into what is saved, so a tab that has not yet heard of another tab's choice, or an older version that does not know a newer setting, cannot put back a stale copy of the rest. Saved settings a version does not know are kept.
- **Open tabs follow each other** through the `storage` event, and clearing site data puts them back on the defaults.
- **The account's old copy is carried over once.** Older versions also saved the settings to Supabase Auth `user_metadata.display_prefs`. When someone signs in on a browser with nothing saved, that copy is read and stored here, so existing players keep their look. A failed read or a choice made while it was loading leaves the browser as it is.
- **Everything read back is checked.** The player can edit both stores, so every value passes through `sanitizeDisplayPrefs`, which replaces any value it does not recognise with the default and keeps the unit size in range. A version that renames a value maps the old name here, the one place to migrate.

### What is stored where

| Key | Where | Belongs to |
| :--- | :--- | :--- |
| `traitorous_display_prefs` | `localStorage` | This browser: every display setting |
| `traitorous_sidebar_widths` | `localStorage` | This browser: desktop sidebar widths |
| `traitorous_compact_orders` | `localStorage` | Unused: `MacroSidebar` always follows the Spacing setting |
| `traitorous_press_read_*` | `localStorage` | One game and power; cleared when the account is deleted |
| `user_metadata.display_prefs` | Supabase Auth (and the session's copy of it) | Old copy, read only for the carry-over; nothing writes it |
| `traitorous_display_prefs_<userId>` | `localStorage`, local demo mode only | The same old copy for demo accounts; cleared when the account is deleted |

## Invariants

- **Display preferences change only what one player sees.** They never enter `GameState` or reach the FastAPI backend.
- **Display settings are saved in the browser only.** Nothing writes them to the account; the account's old copy is only read, once, for the carry-over.
- **Writes merge only the changed settings** into what is saved, never the whole object.
- **Everything read from `localStorage` or `user_metadata` goes through `sanitizeDisplayPrefs`.**
- **Every piece style shares one layout**, built from the map pack's `style.json`, and everything that draws or measures a piece applies the player's unit size.

## Not Yet

- **A colour scheme option for the map** (#677), to take the yellow-brown sheen off the board so white areas look like paper, is requested, not built. It would likely sit in Map Options.
- **A show/hide orders toggle** (#670) would belong here too.
- **Clearing the account's old copy** (`user_metadata.display_prefs`), once the carry-over has had a release or two to run. It also rides in every access token until then.
- **Opt-in sync between devices**, if players ask for it, backed by an owner-only table rather than `user_metadata`.

## Related Docs

- [Themes](themes.md), [Map Looks](map-looks.md), [Map Options](map-options.md), [Territory Names](territory-names.md), [Notifications & Sound](notifications-and-sound.md): the settings with pages of their own.
- [Sidebar & Controls](../frontend/sidebar-and-controls.md#top-bar-display-settings): the dialog's controls.
- [Map Renderer](../frontend/map-renderer.md#piece-styles--layouts): how piece styles and unit size are drawn.
- [State Management](../frontend/state-management.md): `useDisplayPrefs` among the App hooks.
