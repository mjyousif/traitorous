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

- **A theme with pieces of its own wins.** The 1901 theme draws blocks and Frutiger Aero draws bubbles, whatever Piece style and marks say. The saved choices are kept for when the player goes back to the Default theme.
- **The piece preview** shows the option under the pointer in either dropdown before it is picked: a stretch of board with an army on a supply centre, an empty centre and a fleet at sea, drawn with the map's own pieces.
- **Phones** use the same settings. Spacing and the piece settings apply there too; the phone's zoom buttons sit in the bottom-right corner unless Hidden is picked.

## How Choices Are Saved

```mermaid
sequenceDiagram
    participant P as Player
    participant H as useDisplayPrefs
    participant LS as localStorage<br/>traitorous_display_prefs
    participant SB as Supabase Auth<br/>user_metadata

    P->>H: change a setting
    H->>H: apply at once
    H->>LS: save on this device (marked unsaved for the account)
    H-->>SB: save to the account after a short pause, or at once when the page is hidden (signed in)
    H->>LS: clear the unsaved mark once the account has it
    Note over H,SB: On sign-in or account switch
    H->>SB: read the account's choice
    alt read failed
        H->>H: keep the device's choice, upload nothing ("failed")
    else account has a choice
        SB-->>H: prefs
        H->>LS: apply and store them
    else account is empty, the device's copy is marked unsaved for this account, or the player changed something while waiting
        H->>SB: upload the device's choice
    end
```

- **On the device first.** Every change is written to `localStorage` straight away, so a guest keeps their choice on that browser.
- **Then to the account.** A signed-in player's choice is saved to their Supabase Auth `user_metadata` after a short delay, so clicking through options sends one request, not one per click. It never goes to the game server.
- **Before the account has it.** Until the delayed save lands, `traitorous_unsaved_display_prefs` names the account the device's copy is ahead of, and hiding or leaving the page (`pagehide`, `visibilitychange`) sends the waiting save at once. A reload in that window would otherwise bring back the account's older choice.
- **Signing in** loads the account's choice. An account with none takes the device's, and a change made while the read was in flight, or one marked unsaved for this account, wins over what the account held.
- **Everything read back is checked.** Both stores can be edited by the player, so every value passes through `sanitizeDisplayPrefs`, which replaces any value it does not recognise with the default and keeps the unit size in range.

## Invariants

- **Display preferences change only what one player sees.** They never enter `GameState` or reach the FastAPI backend.
- **Everything read from `localStorage` or `user_metadata` goes through `sanitizeDisplayPrefs`.**
- **A failed account read is never treated as "no saved value"**, because the upload that follows would overwrite the player's choice.
- **The unsaved mark names one account.** A device change is pushed only to the account it was made under, never onto another account that signs in on the same browser.
- **Every piece style shares one layout**, built from the map pack's `style.json`, and everything that draws or measures a piece applies the player's unit size.

## Not Yet

- **A colour scheme option for the map** (#677), to take the yellow-brown sheen off the board so white areas look like paper, is requested, not built. It would likely sit in Map Options.
- **A show/hide orders toggle** (#670) would belong here too.

## Related Docs

- [Themes](themes.md), [Map Looks](map-looks.md), [Map Options](map-options.md), [Territory Names](territory-names.md), [Notifications & Sound](notifications-and-sound.md): the settings with pages of their own.
- [Sidebar & Controls](../frontend/sidebar-and-controls.md#top-bar-display-settings): the dialog's controls.
- [Map Renderer](../frontend/map-renderer.md#piece-styles--layouts): how piece styles and unit size are drawn.
- [State Management](../frontend/state-management.md): `useDisplayPrefs` among the App hooks.
