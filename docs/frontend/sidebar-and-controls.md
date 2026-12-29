# Dual Collapsible Sidebars & Tactical Controls

The tactical workspace divides user controls into two specialized, independently collapsible sidebars flanking the interactive European map:

1. **Left Sidebar (`ToolsSidebar.tsx`)**: Diplomatic Standing and Press. Map zoom controls hang off its edge; creator admin tools live in the top bar.
2. **Right Sidebar (`MacroSidebar.tsx`)**: Core gameplay: the active power, phase instructions, unit order drafting, home builds, and turn finalization/adjudication. It also hosts the Hypothetical Mode toggle and swaps itself for a past turn, a press suggestion draft, Hypothetical Mode or an admin tool (see [Right sidebar modes](#right-sidebar-modes)).

```mermaid
flowchart LR
    subgraph Desktop["Desktop (wide)"]
        direction LR
        TH["TopHeader: brand · TurnChronicle + TopBarTurnClock / winner pill · Game Settings · Account"]
        L["ToolsSidebar (left, floats)<br/>Diplomatic Standing · Press"]
        M["GameMap (fills the workspace)"]
        R["MacroSidebar (right, floats)<br/>orders · builds · Finalize / Resolve"]
        TH --- M
        L -. "map-inset-left" .- M
        M -. "map-inset-right" .- R
    end
    subgraph Phone["Phone (compact)"]
        direction TB
        CT["CompactTopBar: ← · ≡ · TurnChronicle · menus"]
        PM["GameMap"]
        DR["≡ drawer = ToolsSidebar variant='drawer'"]
        SH["pull-up sheet = MacroSidebar variant='sheet' in BottomSheet"]
        PS["MobilePressSheet"]
        CT --> DR
        PM --- SH
        SH -- Press --> PS
        DR -- Open Press --> PS
    end
```

Both sidebars default to the same width (`--sidebar-width`, 360px, in `styles/tokens.css`) and collapse to 44px rails (`--sidebar-rail-width`) with quick tool icons and status badges. On desktop, each expanded sidebar can be resized between `310px` and `640px` by dragging its inner edge (`SidebarResizeHandle.tsx`, with double-click or `Enter` to reset to `360px`); widths are stored locally in `localStorage` and exposed as `--left-sidebar-width` / `--right-sidebar-width`.

On a wide screen the sidebars float over the map instead of sitting beside it: the map fills the whole workspace underneath them. Opening or collapsing a sidebar only covers or uncovers the map's edge, so the board never moves or re-fits. The workspace (`GameWorkspace`) marks a collapsed sidebar with `data-left-collapsed` / `data-right-collapsed`, and its stylesheet turns those into `--map-inset-left` / `--map-inset-right` for whatever sits over the map. See [Map under the sidebars](map-renderer.md#map-under-the-sidebars).

Opening a sidebar reveals it rather than re-laying it out: every expanded panel puts its content in `SidebarBody` (`components/ui/`), which holds the sidebar's final width while the `<aside>` animates from the rail, and clips it there. The `<aside>` itself never clips, because the corner toggle hangs outside it. Closing swaps in the rail at once. Only a click on a toggle animates: when the window crosses a breakpoint (the phone layout, or the 1200px and 960px widths that fold a rail by themselves), `useWorkspaceLayout` reports `layoutShifting` and the workspace's `data-layout-shift` turns the sidebar, corner-toggle and camera-bar transitions off until the new widths have painted, so a resize never leaves an open panel mid-animation at the rail's width (#820).

Phones have no rails. The right sidebar becomes a pull-up order sheet and the left one a drawer opened from ≡ in the top bar. See [Phone Game Screen](#phone-game-screen).

## Contents

- [Layout Principles & Anti-Redundancy Rules](#layout-principles--anti-redundancy-rules)
- [Top Bar Display Settings](#top-bar-display-settings)
- [Desktop Top Bar (`TopHeader.tsx`)](#desktop-top-bar-topheadertsx)
- [Phone Top Bar (`CompactTopBar.tsx`)](#phone-top-bar-compacttopbartsx)
- [Phone Game Screen](#phone-game-screen)
- [Reusable Collapsible Section (`CollapsibleSection.tsx`)](#reusable-collapsible-section-collapsiblesectiontsx)
- [Left Sidebar: Chancellery Tools & Intel (`ToolsSidebar.tsx`)](#left-sidebar-chancellery-tools--intel-toolssidebartsx)
- [Right Sidebar: Tactical Command & Orders (`MacroSidebar.tsx`)](#right-sidebar-tactical-command--orders-macrosidebartsx)
- [Right sidebar modes](#right-sidebar-modes)
- [Collapsible Sidebar Rails](#collapsible-sidebar-rails)
- [Keyboard Focus](#keyboard-focus)

---

## Layout Principles & Anti-Redundancy Rules

To prevent interface bloat and preserve a clean, focused tactical workspace, adhere to these UI design invariants:

1. **Authoritative Lobby Navigation**: The clickable brand emblem and title (`TRAITOROUS`) in the top command header is the single authoritative control to return to the match lobby; never add separate "Main Page" or "Home" tab buttons to the header. On phones the ← button at the left of `CompactTopBar` takes this role, because a phone has no tooltip to explain the brand.
2. **Sidebar Collapse & Rail Ownership**: Sidebar expand and collapse actions belong exclusively on the sidebars themselves (`SidebarCornerToggle.tsx`): when expanded, the collapse tab hangs flush off the outer top corner of each desktop `<aside>`; when collapsed, the expand button sits at the top of the `44px` rail (not floating off the edge), with no duplicate expand button at the bottom. Do not introduce top navigation header pill buttons to toggle sidebars. Phones are the exception, because they have no rails: ≡ in the phone top bar opens the tools drawer, and the order sheet's own handle raises and lowers it.
3. **Overlays Keep Clear of the Sidebars**: Anything placed over the map (banners, pills, the turn clock, the coast picker, the floating unit menu) offsets or centres itself with `--map-inset-left` / `--map-inset-right`, never with a width written into its own stylesheet or script. A centred overlay uses `left: calc(50% + (var(--map-inset-left, 0px) - var(--map-inset-right, 0px)) / 2)`.
4. **Camera & Zoom Controls on the Map**: On desktop, `MapCameraBar.tsx` holds the zoom and fit controls (`+`, `-`, `Fit Map`, and **Map options**, which opens `MapOptionsPanel` beside the bar; see [Map Options](../features/map-options.md)), plus the adjacent sidebar's collapse/expand button **only** when placed in a top corner, and is positioned according to the player's **Zoom controls** display preference: **Top left** (default, floating detached at `top: 8px; left: calc(8px + var(--map-inset-left, 0px))` with the left sidebar's collapse/expand button, and moving onto the top of the `44px` left rail when collapsed), **Top right** (floating detached at `top: 8px; right: calc(8px + var(--map-inset-right, 0px))` with the right sidebar's collapse/expand button, and moving onto the top of the `44px` right rail when collapsed), **Bottom left** (floating detached at `bottom: 8px; left: calc(8px + var(--map-inset-left, 0px))`, moving onto the bottom of the `44px` left rail when collapsed, while `SidebarCornerToggle` stays at the top-left of the left sidebar), **Bottom right** (floating detached at `bottom: 8px; right: calc(8px + var(--map-inset-right, 0px))`, moving onto the bottom of the `44px` right rail when collapsed, while `SidebarCornerToggle` stays at the top-right of the right sidebar), or **Hidden** (hides the zoom/fit controls completely while keeping both floating `SidebarCornerToggle` buttons visible). On phones (`compact`), `GameMap` renders vertical 44px touch buttons (`MapZoomControls.tsx`) in the bottom-right corner unless **Hidden** is selected. The Left Tools Sidebar (`ToolsSidebar.tsx`) and its collapsed rail do not duplicate camera controls.
4. **Personal Display Settings Modal**: Both desktop and phones open `DisplaySettingsModal` from the unified top-bar account dropdown (`AccountDropdownMenu.tsx` -> `Display Settings`) from the lobby and from a board, for guests too. See [Display Settings Modal](#top-bar-display-settings).
5. **Tactical Map Legend Purity**: The Tactical Map Legend is strictly a visual guide for map symbology (movement vectors, support rings, convoy anchors, and warning/dislodgement markers). Never embed rulebook mechanics or geography text footnotes (e.g. dual coasts or impassable terrain); interactive modal dialogs and cartographic text handle these directly.


---

## Top Bar Display Settings

![The display settings menu open over the map](images/display-settings-menu.jpg)

`DisplaySettingsModal` renders a two-pane modal window (`DisplaySettingsModal.tsx` on desktop with a left category sidebar, collapsing to a horizontal category tab strip on phones) opened from `AccountDropdownMenu.tsx` whenever a board is open. The three categories are **Interface** (Spacing, Zoom controls, Map, Scrolling on the map, Standings order), **Board Appearance** (Map style, Army and fleet marks, Unit size, Territory names) and **Notifications** (the Sound effects switch, one switch per match event, and when sounds play). Each change applies live to the board behind the modal, and it closes via **Done**, **✕**, clicking the backdrop, or pressing `Escape`.

- **Spacing**: Compact or Normal UI spacing (tightens sidebar padding and switches order cards and past-turn rows to compact one-line rows).
- **Order buttons** (under Compact, shown only while Compact is selected, since only Compact spacing has one-line order rows): Symbols (default: shield, arrow, crosshair, anchor; trash and arrow in retreats) or Letters (`H`, `M`, `S`, `C`, and `R`, `D` in retreats) on the one-line order rows of Compact spacing. Normal cards keep their icon and word either way. `GameWorkspace` hands the choice to `OrderTypeTabs` through `macro/orderButtonsContext.ts`, so the panel's layers in between take no prop; each button keeps its `aria-label` in both modes.
- **Territory names**: Full names ("Budapest") or the existing upper-case province codes ("BUD", "MAO"; see [Territory Names](../features/territory-names.md)). `App.tsx` passes `withTerritoryNames(provinces, …)` to `GameWorkspace` and `AppModals`, so the map labels (land and sea names), the order panel and the press province links all follow it. Press still links a full name or code typed in a message; with abbreviations on, every link shows the code, otherwise links read as typed.
- **Theme**: Default, Frutiger Aero or 1901, each previewed with sample buttons. It restyles the app and the pieces, never the map (see [Themes](../features/themes.md)).
- **Map style**: the looks of the map on screen, as picture tiles in each look's own colours (`MapLookSettings.tsx`), under Board Appearance. Any of them goes with any theme (see [Map Looks](../features/map-looks.md)).
- **Army and fleet marks**: Swords and ship, Tank and warship, or A and F letters (with a theme's own marks first under 1901 or Frutiger Aero), as a radio group of picture tiles (`UnitMarkTiles.tsx`), each an army and a fleet with that mark. Every choice is on show, so nothing floats over the pane and one click picks a mark.
- **Piece preview** (`PiecePreviewCard.tsx`, beside the mark tiles on desktop and above them on a phone): a small stretch of board (an army on Venice's centre, Trieste's empty centre, a fleet in the Adriatic) drawn with the map's own `MapPiece` and `SupplyStar` and the same star and name rules as the map, in the territory names setting. It shows the chosen marks; picking a tile applies at once, so the preview and the board behind the dialog change together.
- **Unit size**: a slider from 75% to 200% in steps of 5 (default 155%), with the value and a **Reset** button (`UnitSizeSlider.tsx`). It applies to every piece style and to a theme's own pieces, and, by a third as much, to the order lines, arrows and badges, and the piece preview follows it.
- **Zoom controls**: Top left (default), Top right, Bottom left, Bottom right, or Hidden (hides the zoom controls while keeping the floating sidebar collapse buttons).
- **Map**: the map options (`MapOptionsFields`, the same list as the panel under Fit Map): **Smooth zoom**, on by default, eases the zoom buttons and Fit Map between zoom levels. See [Map Options](../features/map-options.md).
- **Footer note**: "Saved in this browser. Other devices keep their own settings." Display settings are never saved to the account (see [Display Settings](../features/display-settings.md#how-choices-are-saved)).

### Top Bar Administrator Menu (`AdminSettingsMenu.tsx`)

Shown to the game creator (`isGameCreator`) inside the top-bar `Game Settings` dropdown (`GameSettingsMenu.tsx` -> `Administrator` -> `AdminSettingsOptions`):

- **`Edit Board`** (`data-testid="btn-toggle-direct-edit"`): toggles interactive Direct-Edit Mode on the map (`AdminDirectEditSidebar.tsx`).
- **`Turn and Clock Settings`** (`data-testid="btn-open-admin-console"`): opens `AdminTurnClockSidebar.tsx` in the right sidebar for Revert to Past Turn (`TurnControlTab`), Adjust Game Clock & Season, and, in a multiplayer match, the Turn Clock and Clock Lengths cards (`PhaseClockSection`).
- **`Exit Admin Mode`** (`data-testid="btn-exit-admin-mode"`): appears whenever an admin mode is active (asking for confirmation if board edits are staged).

The previews render with the real `MapPiece`, so they always match the map. These settings only affect this player's own view.

---

## Desktop Top Bar (`TopHeader.tsx`)

On a wide screen the header is `TopHeader.tsx`. `AppHeader.tsx` picks it (or `CompactTopBar` on a phone) and hands both the same shared `TopHeaderProps` data and handlers, keeping no state of its own:

- **Left**: the brand, which goes back to the lobby. Where the turn readout leaves no room for the title (an upright tablet), only the emblem shows.
- **Center**, only on a board: the unified fixed-width turn chronicle and history viewer (`TurnChronicle.tsx`), then `TopBarTurnClock` in a multiplayer match (showing `"No clock"`, `"Paused"`, `"Ready Up"` / `"Ready"`, or the live countdown timer next to the season/year and expanding into a dismissable `PhaseTimerWidget` popover on click). Sandboxes have no clock, so `useTurnClockProps` returns nothing outside a multiplayer match. Once there is a winner, the `X WINS` pill takes the clock's place (`TopHeader` and `CompactTopBar` both render the clock only when `!winner`), and clicking it reopens `GameOverModal`. While in Hypothetical Mode the chronicle is tinted green and its dropdown lists the hypothetical turns under a "Hypothetical" divider above "Match History". The top bar shows no order errors or warnings: the order sidebar on the right already lists them on each unit card.
  - The chronicle shows the `‹` and `›` step arrows beside the calendar phase `IconSelectDropdown` menu (chevron-free, e.g. `"Spring 1901 Movement"`). While viewing a past turn, a compact yellow revert-icon button sits inside the right edge of the dropdown box so no top-bar elements shift.
  - Before the first phase resolves, the history controls stay disabled. While viewing a past turn, `HistoryLockBar` inside `HistoryTurnPanel.tsx` provides multi-select `Nations` and `Actions` filter chips directly above the resolved order log; entering an admin mode (`Edit Board` or `Turn and Clock Settings`) returns to the live turn and locks the chronicle controls until admin mode exits.
- **Right**: the icon-only top-bar menus:
  - **`Game Settings` (`GameSettingsMenu.tsx`, shown while on a board)**: renders an amber flask icon on a sandbox board (draft or saved) or a crown icon in a multiplayer game; opens with a `Game Settings` header, `[flag] game name` (for saved sandboxes and live games; omitted on a draft), and a type line showing `[flask] Local sandbox`, `[flask] Saved sandbox`, or `[crown] Live game`; holds `Copy game link` (multiplayer, for players and spectators: copies `/game/<id>`, never a passcode, and reads `Link copied` for a moment), `Administrator` (for the game creator, opening `AdminSettingsOptions` with a `Back` button), `Save Sandbox` / `Save as New Sandbox` (on a sandbox, opening `SaveSandboxModal`; `Save as Sandbox` in a live game), `Reset Sandbox` (on a sandbox, resetting the board to Spring 1901), `Delete Sandbox` (saved sandboxes only), `Return to Previous Game` (Solo Sandbox, when entered after viewing a game), and `Surrender` (for an active non-surrendered multiplayer seat).
  - **Notification bell (`NotificationBell.tsx`, signed in only)**: a ghost bell with a floating amber `CountBadge` of unread notices (`9+` above nine) from `notificationStore`; it opens `/notifications` (`NotificationsPage`) and is marked `aria-current="page"` there. The account menu also has a **Notifications** item with the same count, for signed-in players. See [In-app Notifications](../features/notifications-and-sound.md#in-app-notifications).
  - **Account & Display (`AccountDropdownMenu.tsx`, user icon)**: opening it shows the player's distinct full name (if set), `@username`, and email at the top in primary font and larger text; followed by `My Profile` (when signed in, routing to `/profile`); `Account Settings` (when signed in, routing to `/settings` — `AccountSettingsPage.tsx`, while `GuestUsernameSetup.tsx` on the lobby landing handles first-time username onboarding); `Statistics` (for everyone, guests included, routing to the public `/stats` page, `GlobalStatsView`); `Privacy Policy` and `Terms of Service` (for everyone, opening `/privacy` and `/terms` in a new tab); `Display Settings` (on every screen, closing the dropdown and opening `DisplaySettingsModal`); then `Switch Game` with the current game shown inline as subtext (expanding a list of all current games the user is involved in, marking the current game); and `Sign Out` (or `Sign In / Register` for guests) at the bottom.

---

## Phone Top Bar (`CompactTopBar.tsx`)

In the compact layout (see [Responsive & Layout Specifications](styling-and-themes.md#responsive--layout-specifications)) the header becomes one `52px` row reusing the shared top-bar pieces, drawn from the same `--topbar-*` tokens as the wide bar; its icon actions are `IconButton`s (`←` and `≡` `emphasis="ghost"`, search `neutral`, the winner and Map Studio buttons `gold`):

- **Left**: in a game, a `←` button back to the lobby, then `≡`, which opens the [tools drawer](#phone-game-screen). In the lobby, the brand.
- **Center**, in a game: the shared `TurnChronicle.tsx` in a two-line compact layout (`Spring 1901` over `Movement`), keeping step arrows, the dropdown turn picker, and the Back to live button inline without a duplicate map pill. Once someone has won, an icon-only gold `Crown` button (`data-testid="game-over-pill"`) sits beside it to reopen `GameOverModal`.
- **Right**: the shared `GameSettingsMenu` (when on a board, including the sandbox actions, `Save as Sandbox` in a live game, `Administrator` with red active indicator, and `Surrender`), the shared `NotificationBell` (signed in only, and off the board: on a board the bar has no room beside the turn chronicle, so the account menu's trigger carries the unread count instead and its **Notifications** item opens the page; on `/notifications` the bar shows `←` and the title `Notifications`), and `AccountDropdownMenu` (`My Profile`, `Account Settings`, `Display Settings`, `Switch Game`, Sign In / Sign Out). Order problem counts stay on the sheet peek's `StatusBadge` and finalization check, matching desktop.

---

## Phone Game Screen

In the compact layout the game screen is the map, with everything else layered over it. Both sidebars reuse their desktop pieces through a `variant` prop rather than being copied.

### Order sheet (`BottomSheet.tsx`, `MacroSheet.tsx`)
- **Stops**: peek, half and full (`utils/sheetHelpers.ts`). It starts at peek every time a game opens. Drag the handle and let go to settle on the nearest stop, or flick to go one stop further. A tap or the keyboard steps peek → half → full → peek. It only slides when it moves between stops, never when it is measured or the screen rotates.
- **Peek**: the active power, unit/SC/unconfirmed counts, `StatusBadge`, and a single action row holding `Finalize` + `Resolve` (solo) or `Press` with unread badge (`mobile-press-toggle`, multiplayer). A spectator's peek holds the Watching bar (flags, Claim and Leave on one row) and `Press`, with no Finalize.
- **Locked peek**: on a past turn or a suggestion's board, the peek looks as the desktop panel does: the status row and Finalize are `inert` and dimmed, while the lock bar and `Press` stay at full strength. The dimming matches any `inert` element inside the peek (`data-history-locked`), never only its direct children, so moving a control into a wrapper keeps it greyed. The `press` E2E scenario checks Finalize's computed opacity on the phone.
- **Sandbox and Hypothetical Mode**: the sheet is `HypotheticalSidebar variant="sheet"` instead of `MacroSheet` (every power's units grouped by nation, filters, Resolve Phase), so there is no power switcher. `SheetPowerSwitcher` is still in `macro/` but `MacroSidebar` passes `canSwitchPower={false}`.
- **Body**: `PhaseContext`, the `Clear All Orders` utility bar (`macro-sheet-utility-bar`, which also holds **Openings** on Spring 1901), and the builds and unit cards (or the openings list in their place). Opening an opening's row scrolls only the sheet body to show it. While the sheet is lowered the body is off screen and `inert`.
- **Spacer**: the sheet leaves a spacer as tall as its peek, so the map ends where the peek begins and the phone camera fits the map that is actually visible.

### Tools drawer (`ToolsSidebar variant="drawer"`) & Dedicated Press Sheet (`MobilePressSheet.tsx`)
- ≡ in the top bar opens the Tools drawer over the game area, below the top bar, so ≡ can close it again. Tapping the backdrop or pressing Escape also closes it, and focus goes back to ≡. While the drawer or the Press sheet is open, the map and the order sheet behind it are `inert` (`CoveredContext`, read by `BottomSheet`), so Tab cannot reach a control the player can't see.
- It shows the same Standings section as the desktop sidebar (the Hypothetical Mode toggle is in the order sheet's header). In a match with Press, it shows a full-width `Open Press & Diplomacy` launcher button (and tapping any power's envelope in Standings opens Press directly to that thread) instead of cramming Press inside the 320px drawer.
- `MobilePressSheet.tsx` opens full-width and full-height (`dvh`-aware for on-screen keyboards) from either the sheet peek's `Press` button or the drawer, rendering `PressSection variant="sheet"` with inline `PressRecipientBar` chips (`[Public]` + each power with unread badges), horizontally scrolling channel tabs, expanded message history, and composer. Both overlays stay mounted while closed (`inert`) so animations persist; press drafts live in `pressStore`.

### Docked unit bar and the map
- Selecting a unit or a build slot, on the map or by tapping a card's header, opens one full-width bar at the bottom of the map. It holds the unit's order buttons (44px), a Cancel button and the current step ("Tap a green province to Move"). The coast picker takes its place while it is open. It can't be dragged.
- Tapping order-type tabs (`Hold`, `Move`, `Support`, `Convoy`, etc.) inside the open sheet keeps the sheet open so players can finish drafting orders inline with native `<select>` pickers without the sheet dropping to `peek`.
- While the bar is up the sheet drops to its peek, so the bar and the provinces to tap stay in view (`onDockedBarChange`).
- The camera pans just enough to keep what was selected clear of the bar (`keepPointInView`), and restores the prior camera when the bar closes unless the player manually panned or zoomed in the meantime.
- The selected card lights up its provinces, the way hovering a card does on desktop. Raising the sheet while a unit is selected brings its card to the top of the list.

### Turn history
Turn history uses the same `TurnChronicle.tsx` control in `CompactTopBar` (with full-width dropdown items styled in `@layer compact`). The order sheet shows the `"Viewing …"` bar (`HistoryLockBar`) in the peek, `Nations` / `Actions` filters in the sheet body (`HistoryTurnPanel.tsx`), and nothing on the map can be picked up while viewing a past turn. Tapping any past-turn order or territorial change row inside the sheet pins it on the map and drops the sheet back to `peek`, showing a compact summary bar (`HistoryPeekSelection`) with a clear (`×`) button so players can inspect the highlighted move on the unobstructed map.

### Turn clock
In a multiplayer match without a winner, `TopBarTurnClock` sits to the right of `TurnChronicle`'s phase dropdown in both `TopHeader` and `CompactTopBar`, showing `"No clock"` (when untimed), `"Paused"` (when paused), `"Ready Up"` / `"Ready"` (one-click ready toggle when player-paused, turning green with a checkmark when ready), or the live countdown timer until clicked, when it expands into a dismissable popover containing `PhaseTimerWidget` (auto-opening during the phase-length vote) along with multiplayer `Resolution Progress`. Readied-up powers also display a green checkmark on Diplomatic Standing. An amber dot on the trigger means the real clock is running behind Hypothetical Mode.

---

## Reusable Collapsible Section (`CollapsibleSection.tsx`)

Every sidebar panel section shares one header and border style through `CollapsibleSection`. A section can fold shut or be static with the same header (Standings and Press are non-collapsible), and its toggle exposes `aria-expanded` and `aria-controls`. A header may carry a badge (zoom percentage, unit count, the `ACTIVE` pill) that stays visible while folded.

---

## Left Sidebar: Chancellery Tools & Intel (`ToolsSidebar.tsx`)

`ToolsSidebar` keeps the header (`CHANCELLERY TOOLS`, plus a close button in the phone drawer), the corner collapse toggle, and the drawer's focus and Escape handling. Hypothetical Mode is no longer here: its toggle is in the order panel's header (see [Right sidebar modes](#right-sidebar-modes)). Each section (`StandingsSection` and `PressSection`) is its own component under `components/tools/` and receives only the props it reads; `PressSection` stretches to fill the remaining height at the bottom of the sidebar. Desktop zoom controls (`MapCameraBar.tsx`) hang off the left sidebar's upper-right edge, and phone zoom buttons (`MapZoomControls.tsx`) sit in the bottom-right corner; Administrator controls live in the top-bar Game Settings menu, not in this sidebar.

### 1. Great Powers Diplomatic Standing
- Lists all 7 Great Powers (Austria-Hungary, England, France, Germany, Italy, Russia, Turkey) with their authentic World War I (1901–1918) SVG flags, toggleable sorting (`By Score` vs `Default`), dynamic numeric ranking (1–7), player names in multiplayer, national colors, controlled Supply Centers, and surviving units (including dislodged units awaiting retreat).
- **Standings order** (`DisplaySettingsModal` -> `Interface`):
  - **By Score** (default): Dynamically sorted by victory points (Supply Centers descending, tiebreak by unit count descending, including dislodged units awaiting retreat, then canonical order), with numeric ranks `1`–`7` on the left of each flag.
  - **Default**: Standard canonical order (`ALL_POWERS`: France, England, Germany, Italy, Austria, Russia, Turkey) with flush flags.
- **Player Names**: in multiplayer each row shows the claimed commander's full name without truncation, or `(Open)` if unclaimed.
- **Flags**: each power is drawn with its 1901–1918 flag as an SVG (`PowerFlag`), never an emoji.
- **Turn History Synchronization**: When viewing a past turn, the scoreboard shows that turn's Supply Center counts, unit counts and ranking (using post-edit ownership and units on `"Admin"` snapshots) and hides live-turn draft/finalized/surrender marks.
- **Rows are not buttons.** The panel is titled `Diplomatic Standing` on every board, sandboxes included, and clicking a row selects nothing: in a sandbox or Hypothetical Mode the right sidebar lists every power's units at once, and the map always draws every power's orders there.
- **Multiplayer Mode (Outside Hypothetical Mode)**: Displays diplomatic status (Orders Finalized or Civil Disorder). A power still drafting has no mark; the row's tooltip says so.

### 4. Press (`tools/PressSection.tsx`)
Shown under Diplomatic Standing in a multiplayer match (never in a sandbox). Its pieces are in `tools/press/`. A spectator (watching without a seat, `power` null) gets `tools/press/SpectatorPress.tsx` instead: the public box alone, read-only, with "You are watching: only the players can send press." where the composer would be. It has no conversation chips or recipient letters, because the server sends a spectator nothing but public press, though spectators can preview any public order suggestions on the map.

- **Conversations** (`PressChannelTabs`): a chip for the public box, and one per private thread (the flags of the other powers in it), each with its unread count. Anonymous messages are posted in the conversation they were written in.
- **Messages** (`PressMessageList`): the picked conversation, oldest first, with a divider wherever the turn changes. An anonymous message shows a mask and "Anonymous"; the player's own shows "You" with an "anonymously" tag. A signed message from another power, public or private, also names its player after the country (`France · Alice`), taken from the seat's current holder in the game summary; an empty seat, an anonymous author and the player's own messages show no name.
- **Province links**: a province named in a message, by its code in capitals (`BUR`) or its full name in any case (`Burgundy`), is a link. Hovering lights it on the map; clicking keeps it lit, and on a phone also closes the drawer.
- **Recipients are picked on the standings**: in a match with press, every other country's Diplomatic Standing row has a letter button on its right (`PressPickButton` in `StandingsSection`). Clicking it lights it and adds that country to the next message's recipients; clicking again takes it off. Nothing lit is the public box and lit countries are the thread of exactly those powers. A country with no player cannot be picked, the player's own row has no button, and the buttons go away once the player has surrendered. Each button carries the unread count of the player's one-to-one thread with that country. The picked countries live in `pressStore`, which is how the two sections share them. Picking a country opens the Press section if it was folded. Every row's status slot keeps the button's height (`--press-pick-height`, taller on the phone), so the player's own row, which shows at most a status tag such as the `N ⚠` order problem count, lines up with the rest.
- **Composer** (`PressComposer`): the message field (Enter sends, Shift+Enter is a new line), a mask button that posts anonymously in the open conversation, and Send. In a one-to-one conversation the mask sends a backchannel note: it lands in the other player's receive-only **Backchannel** inbox (a separate chip in `PressChannelTabs`), not in your signed thread. There is no help text: a line appears under the field only when something stops the message being sent (surrendered, too long). Where the message goes is still read to screen readers with the field.
- **Order suggestions**: in public press (signed or anonymous), a signed private thread, or a one-to-one anonymous backchannel, during any active phase (`Movement`, `Retreats`, or `Adjustments`), the composer has a lamp button (`press-suggest`) beside the mask. It starts suggest mode and the phone closes the drawer to show the map. The player then orders allowed units or build slots on the map the usual way: any power in public press, thread members in a signed private thread, or recipient-only in an anonymous backchannel (their real orders are never touched). The draft is listed in the right sidebar (`SuggestionDraftSidebar`, or in the pull-up bottom sheet on a phone), where an order can be taken off or the whole draft discarded, and it goes out with the next message, which then needs no text. An unfinished order blocks Send, and switching channels or toggling into an anonymous group thread discards the draft so it cannot reach anyone it was not written for. A message that carries a suggestion shows a compact card under its text (`PressSuggestionCard`): "<Power> has sent you suggested orders." with **View** (**Hide** while shown), which loads the orders onto the map and lists them in the right sidebar, and, when it holds orders for the viewer's own units or build slots, **Use orders** (`suggestionStore.adopt`), which copies those into their real orders (one atomic batch, nothing finalized, still editable). The sender is not told. Both buttons work only during the turn the message was sent in and while the live board is on screen. Afterwards the card says which turn it was for, and its **View** (`suggestion-show-past`) opens that turn in the turn selector and draws the suggestion on that turn's board instead of the orders actually given (`useSuggestionBoard`'s `history` option, #668). It is read-only and offers nothing to use; the lock bar reads "Viewing France's suggestion, Spring 1901 Movement" and its **Back to live** returns to the live turn, while the pill's close leaves the turn selector on that turn, showing what was really ordered. It is disabled while the turn is not in the turn selector's list, and moving the selector to another turn closes it. Editing a received suggestion and sending it back stamps the new message with `reply_to_id`, and `PressMessageList` draws a reply link above it that scrolls to the original. While a suggestion has the board the order sidebar is locked with the bar a past turn uses ("Viewing France's suggestion", **Back to live**), and a pill on the map (`map/hud/SuggestionPill`) says what is shown, offers **Use these orders** for a received one, and closes it.
- **Unread**: a conversation is marked read only while its list is actually on screen (the section open, the drawer open, and the list scrolled into the sidebar's view). Read marks are kept per game and seat in `localStorage`, counted in the player's own message numbers.
- **Game over**: nothing is revealed (private threads stay private, anonymous authors stay hidden) and press can still be sent. Only the suggestion lamp goes away, since suggestions need a live phase.
- A surrendered player can read but not write.

### 5. Sandbox Scenario Management & Saving
- Hypothetical Mode lives in the right sidebar (see [Right sidebar modes](#right-sidebar-modes)).
- **Scenario Management & Saving**: Accessed from the top-bar `Game Settings` menu on a sandbox board (`Save Sandbox` on a draft, `Save as New Sandbox` on a saved one, opens `SaveSandboxModal.tsx` to save the board to the account, promoting a draft in place and copying anything else; `Reset Sandbox` resets the board to Spring 1901; `Delete Sandbox` on a saved one; `Return to Previous Game`). In a live game the same entry reads `Save as Sandbox` and copies the board as the player may see it into a new saved sandbox (see [Opening a Sandbox](../features/sandbox-and-hypothetical-mode.md#opening-a-sandbox)). The lobby's **New Sandbox** button opens the same modal and copies the default board.

### 6. Interactive Direct-Edit Mode & Administrator Controls (Game Creator Only)
- **Top Bar Administrator Menu (`AdminSettingsMenu.tsx`)**: Room creators access `Edit Board`, `Turn and Clock Settings`, and `Resolve Turn` from `Game Settings -> Administrator` in the top bar on both desktop and phones. `Resolve Turn` prompts `ConfirmModal` before calling `POST /api/adjudicate` and, in multiplayer matches, records an `AdminActionLogEntry` that triggers `AdminActionWarningModal` for other players.
- **Turn and Clock Settings (`AdminTurnClockSidebar.tsx`)**: Repurposes the right sidebar (or phone bottom sheet) for turn and clock arbitration (`TurnControlTab`: Revert to Past Turn with snapshot dropdown and Adjust Game Clock & Season). In a multiplayer match (`hasTurnClock`) it adds `PhaseClockSection`: the clock's state in one line, a Running / Paused / Off switch (Running starts or resumes it, opening a new vote in Movement; Off asks first), a Time left picker with a stage-aware button (End Vote & Set Time, Unpause & Set Time, Set Time Left), −5/−1/+1/+5 min nudges on a running clock, Runs out at (separate date and time boxes on a full-width row, so the native pickers stay on screen; the time pickers reset when the turn changes), and Clock Lengths (three vote options, the second and third of which may be left empty to offer fewer, a Retreats & Adjustments length, and vote seconds). Every length is a `DurationPicker`: a whole-number box and a min / hours / days unit. A saved length opens in the biggest unit it divides into (2880 → 2 days). Every number box is a `WholeNumberInput`, a text box that keeps only digits, with the numeric keypad on phones. See [Turn Clock: Host Overrides](../features/turn-clock.md#host-overrides).
- **Interactive Direct-Edit Mode (`useAdminDirectEdit.ts`, `AdminTileInspector.tsx`)**:
  - Suppresses the green/amber/purple reachability and province highlights on the map.
  - Clicking any province or unit opens `AdminTileInspector` (floating on desktop, docked on phones), allowing the host to reassign Supply Center ownership, spawn or modify a unit (`Power`, `A`/`F`, split coast), relocate a unit anywhere on the board without adjacency checks, set its order, or destroy it.
  - All edits stage locally (`stagedUnits`, `stagedOwnership`, `stagedOrders`) and update the map immediately without network requests until committed via the Staged Diff Bar (`Apply All Changes` -> `POST /api/admin/board-edit` with `expected_revision` optimistic concurrency check, or `Discard Changes`).
  - Leaving Direct-Edit Mode or the live board with unapplied staged edits prompts `ConfirmModal`.
- **Per-Participant Warning Modal (`AdminActionWarningModal.tsx`)**: Whenever an admin action modifies a match, participants receive `AdminActionWarningModal` (live via WebSocket or on first load) and acknowledge via `POST /api/admin/acknowledge`. Consecutive admin actions within the same turn are consolidated into a single `"Admin"` phase entry in `TurnChronicle`.

### 7. Turn History (`TurnChronicle.tsx`)
- Both desktop and phone top bars share `TurnChronicle.tsx`: `‹`, `›`, the turn dropdown (with a directional turn-switch text animation), and an icon-only `Back to live` button to the right when viewing a past turn.
- **‹ [turn] ›**: steps through, or picks from, the resolved phases (newest first in the menu, after the current turn). **Back to live** appears beside it whenever a past turn is viewed.
- A past turn shows on the map as it began, with every nation's orders coloured by how they resolved: green arrows succeeded, red dashed ones bounced with a "BOUNCED" label, and broken supports carry "CUT". Past winters show the builds that were ordered. Nothing can be selected or ordered on it.
- **Nations & Actions filter chips**: `Nations` (AUS … TUR) and `Actions` (`Hold`, `Support`, `Convoy`, `Move` on Movement turns; `Build`, `Disband`, `Waive` on Winter Adjustments turns, exported from `TurnHistorySelector.tsx`) sit left-justified under a regular-weight `Filters` heading inside `HistoryTurnPanel.tsx` / `HistoryLockBar`, each with a right-side `X` button to clear active selections. Selecting nations and/or actions filters both the map orders/build tokens and the right sidebar's past-turn movement/adjustment log (while `Nations` also filters territorial change entries and shading; stepping into a different phase resets `Actions` cleanly).
- While a past turn is on show, the right sidebar (`HistoryTurnPanel.tsx`) replaces live-turn controls with a scrolling container holding the `"Viewing [turn]"` banner (no redundant `"Back to live"` button since `TurnChronicle` already provides one) and the `Filters` section (`Nations` + `Actions` rows) above the log: when any province or supply center changed ownership on that turn, a dedicated `"Territorial Changes"` section appears first at the top (marking supply centers with the map's `<SupplyStar />`), separated from the unit orders/adjustments section below it. Compact row rendering (`compactOrders`) is implemented and preserved behind a hidden toggle (`SHOW_COMPACT_TOGGLE`) pending relocation to Display Settings. Each row renders the player's selected `unitMark` piece icon beside the province name (grouped by nation without verb badges or item counts). Mousing over or clicking any row highlights its unit, involved provinces, and order arrow on the map while dimming unrelated orders. While previewing a Press move suggestion on the live board, the right sidebar keeps the dimmed `inert` lock (with its `"Back to live"` button and without filter chips) instead. Entering Hypothetical Mode, opening the admin console or switching games returns to live. A turn resolving does not move the player off what they are looking at.
- The data comes from `GET /api/history` and `GET /api/history/{index}` through `useTurnHistory`. In Hypothetical Mode it also reads the private copy's own history (`sandboxGameId`, served to the seat holder only) and lists those turns first under a green "Hypothetical" divider, styled green in `HistoryTurnPanel` too. When viewing a past hypothetical turn in Hypothetical Mode (not a real Match History turn) or any past turn in a solo/saved sandbox, `HistoryLockBar` renders **Edit from here** (`btn-edit-from-here`) on both desktop and phone to rewind to that turn (`POST /api/sandbox/rewind`).

---

## Right Sidebar: Tactical Command & Orders (`MacroSidebar.tsx`)

`MacroSidebar` derives the phase flags, the powers the match is waiting on and the consensus card text, and computes one `OrderProgress` (the power's units, blocking issues, supply center count, builds and disbands owed, confirmed counts). It passes that, plus a few flat props, to the pieces in `components/macro/` and arranges them for the desktop panel, the collapsed rail or the phone sheet. The pieces are shared across all three layouts, so fix a number or label in the piece that draws it, not in a per-layout copy. The panel is, top to bottom: a power header (crest, counts, status badge, phase instruction box, past-turn bar), the home build slots in winter plus one card per unit (order-type tabs, then the parameter selects for that type, with issues and the simulation strip), and a footer (Clear All, then Finalize or Unlock, then Resolve or the consensus card). The footer is a fragment because the sheet's CSS styles its buttons as direct children of `.macro-sheet-controls`. The collapsed rail's `<aside>` stays in `MacroSidebar` so collapsing keeps one element and the width transition plays.

**Picking an order type opens the order, it does not fill it in.** Choosing Move, Retreat, Support or Convoy on a card sends an order with no destination, supported unit or convoyed army, the way the map's unit menu waits for a click. The card shows blank selects (`Move to…`, `Retreat to…`), and no arrow is drawn. A default would look like an order the player meant. Until they pick, the server's validator reports it (`Missing Destination`, `Missing Retreat Destination`, `Incomplete Support Order`) and the adjudicator leaves the unit holding (or disbands it in Retreats). Hold and Disband are complete at once. Picking the convoyed army fills the convoy's destination with the place that army is already ordered to move, when the fleet can carry it there; otherwise the destination stays blank (`To…`) rather than taking the first option. Only orders the client can see count, so a foreign army (masked to HOLD) leaves it blank. The Move destination is the same hover-aware dropdown as the Support and Convoy selects (and the compact row's), so hovering a province in the menu previews it on the map; only the retreat select and the phone's native selects are plain `<select>`s.

**Compact rows keep a warning folded away.** Setting **Spacing** to **Compact** in Display Settings (`Interface`) draws unit order cards and Winter build slots as one-line rows across Movement, Retreats, and Adjustments. A row with a warning and no error (`data-compact="true"` with `data-status="warning"`) glows amber like the warning box itself, and a ⚠ button at its end (`btn-unit-warning-toggle`, `aria-expanded`, "Show warning"/"Hide warning") opens and closes the warning's explanation under the row. It starts closed, the state is local to the card, and the button stops the click so it never selects or deselects the unit. Errors still show their explanation at once, as do info notes; detailed cards are unchanged.

**Adjustment headers stay in view.** During Winter Adjustments, the `HOME BUILDS` and `DISBAND UNITS` headers are sticky inside the scrolling card list (`DISBAND UNITS` carries the power's unit and supply-center counts via `macro-unit-counts`, e.g. `17 Units • 17 SCs`). Normal Movement and Retreat phases omit a list header above the unit cards. A compact row is 40px tall.

Pieces must not be defined inside `MacroSidebar`: a component defined in a render is a new type each time and remounts its subtree, which drops select focus.

**Watching without a seat.** When `spectator` is set (from `useSpectate`), the panel lists the units of the power on screen as compact read-only rows under `macro/SpectatorBar.tsx` instead of the past-turn bar. The bar holds a flag per power (picking one changes only this screen, never the shared `active_power`), **Claim** for that power while its seat is free, and **Leave**. The list is `inert` but not dimmed (`data-spectating`), there is no Clear All and no footer, and the phone sheet's peek has no Finalize. Every order a spectator is sent is masked to `HOLD`, so the unconfirmed count is not shown. Compact order cards follow the Spacing display setting (`uiSpacing`); there is no separate switch, and `lib/storageMigration.ts` deletes the old `traitorous_compact_orders` key on load.

### 1. Header & Phase-Aware Instructions
- The header shows the active nation's short name (matching the left standings), and a status badge only when in `Civil Disorder`. A surrendered seat's panel is read-only like a spectator's: compact rows with no live order buttons, a map that takes no orders, and a disabled footer button reading **Units in Civil Disorder** (**Civil Disorder** in the phone sheet).
- **Winter Adjustments**: Summarizes build allowances (`+X` home builds allowed, `Y/X` assigned) or disband requirements (`-X` units required to disband). A power owed builds with every home centre occupied is told so, and a power that finalized with disbands unpicked is told that the game will choose them.
- **Units lost**: a red notice (`unit-loss-notice`) names each unit the last phase took without the player ordering it, and stays until the next phase resolves.
- **Retreats**: Prompts for retreat destinations or disbands. Until the player picks, a dislodged unit's card reads `NO ORDER · Disbands unless it retreats` and neither button is pressed: the server's default DISBAND (`is_explicit: false`) is what happens if nobody acts, not a choice.

### 2. Header Actions (`Clear`, `Openings` & `Propose draw`)
- **"Clear"** (`btn-clear-all`): Resets every order of the power to its phase default (units hold, dislodged units disband, build slots blank) and withdraws its finalization via `POST /api/orders/clear-all`. Sits as an icon-only button right-aligned in the `PowerHeader` row next to `Openings` on both desktop and phones. Clicking it replaces the header row with a full-width **Clear All** / **Cancel** confirmation (temporarily hiding the power flag/name and `Openings` button). Focus moves to Cancel; Cancel, Clear All, or Escape put the header back. The question never times out, but `MacroSidebar` keys the button by season and phase, so it closes when the turn moves on.
- **"Openings"** (`btn-openings`, Spring 1901 Movement only, for a seat or a sandbox power): sits as an icon-only button right-aligned in the `PowerHeader` row beside `Clear` on both desktop and phones, and in the header of the all-nations sidebar (`HypotheticalSidebar`) in Hypothetical Mode and a sandbox. Clicking it swaps the Orders Roster for the power's book openings (`macro/OpeningsList.tsx`, state in `macro/useOpeningsPanel.ts`), most played first, each with its approach tag and against/with flags. Picking a row shows its strengths, weaknesses and sources and draws it on the map like a received move suggestion (read-only, pill on the map, the order panel not locked); **Use these orders** (`opening-use`) sends it as the player's orders and returns to the roster. See [Spring 1901 Openings](../features/openings.md).
- **"Propose draw"** (`draw-propose-btn`, live multiplayer match for an active seat, or while a draw proposal is on the table): sits as an icon-only handshake button in `PowerHeader` (and `MacroSheet`) beside `Openings` and `Hypothetical Mode`. Clicking it replaces the right sidebar (or phone sheet) with `DrawSidebar` (`macro/DrawSidebar.tsx` + `macro/DrawSection.tsx`) using a blue header bar modeled after `HypotheticalSidebar`, where the player picks draw partners to reach at least half the supply centers and submits **Propose draw** or clicks **Cancel** / exit to return to orders. When a proposal is on the table, the handshake button highlights amber (`data-proposed="true"`) and opens the proposal status (Accept / Decline / Withdraw).

### 3. Orders Roster
- **Unit search & Army/Fleet filter (`UnitListFilterBar.tsx`)**: A search bar (`Search units…`) and `All | Army | Fleet` segmented toggle at the top of the unit list filter cards by province name/code or unit type. (`HypotheticalSidebar` and `SuggestionDraftSidebar` use `SuggestionDraftFilters` instead: a full-width search above `Nations` chips and `Units` (`Army` / `Fleet`) chips; selecting both unit chips clears to neither.)
- **Home builds (Winter)**: vacant home centers for a power owed builds, each drawn like a unit card (`BuildSlotCard`): the piece it will build in the player's unit marks (faint until a build is chosen), the province name, a pill on the right (`Build Army`, `Build Fleet (NC)`, `Waived`), and `Army`, `Fleet` (one per coast on a split-coast centre) and `Waive` tabs (`BuildChoiceTabs`, theme toggles marked by `data-active`, with icons or letters on a compact row as for unit tabs). The server waives every unordered slot, because a build only happens if it is ordered, but that default WAIVE is shown as unordered (no active tab, no pill) until the player picks Waive (`isChosenWaive`), as a dislodged unit's default DISBAND is.
- **Unit cards**: each unit renders its `unitMark` icon from Display Settings (`UnitTypeIcon.tsx`), title-case order tabs (`Hold`, `Move`, `Support`, `Convoy`, or icon-only buttons right-aligned in Compact spacing, which show `H`/`M`/`S`/`C` letters instead when the player picks Letters under the Compact spacing option, with contextual selects below when needed), contextual selects populated only with valid reachable provinces and convoy routes, inline DATC errors/warnings from the validator, and simulation feedback (advances, bounces, cut supports). Clicking empty space in the unit list deselects the selected unit.

### 4. Sticky Action Footer & Consensus Resolution
- **"Finalize Orders" (`POST /api/finalize`)**: Submits orders. Opens `SanityCheckModal.tsx` if warnings or unconfirmed moves exist.
- **Consensus Auto-Adjudication (Multiplayer)**: In multiplayer matches, turns advance automatically once all required active powers finalize their orders. A power with no decision to make, such as one owed builds with every home center occupied, is not waited for, and a retreat or adjustment phase no player is involved in passes by itself. Non-creator players see the real-time consensus status (`Resolution Progress: X/Y Finalized`, `Waiting on: [Powers]`, or `Waiting for Players`) inside the expanded `TopBarTurnClock` / `PhaseTimerWidget` popover rather than in the order footer.
- **"Resolve Phase" / "Resolve Retreats & Advance" / "Resolve Adjustments & Advance" (`POST /api/adjudicate`)**:
  - In a solo or saved sandbox: `HypotheticalSidebar`'s **Resolve Phase** commits moves and advances the season/phase.
  - In Multiplayer Hypothetical Mode: **Resolve Phase** steps the ephemeral branch forward (`draftGameId`) so players can inspect multi-turn outcomes without mutating the real game.
  - In Multiplayer Mode (Outside Hypothetical Mode): Restricted to the **Game Creator** via the **Game Settings -> Administrator -> Resolve Turn** option (`btn-admin-resolve-turn`) in the top bar on both desktop and phones, rather than in the order footer. Prompts `ConfirmModal` before calling `POST /api/adjudicate`, and logs an `AdminActionLogEntry` so other participants receive `AdminActionWarningModal`. Unauthorized non-creator calls return `403 Forbidden`. Once a power has won, the option is disabled.

---

## Right sidebar modes

`MacroSidebar` decides what the right sidebar (or the phone sheet) shows, in this order. Each mode is its own component in `components/macro/`, and each keeps the one `<aside>` so collapsing still animates.

```mermaid
flowchart TD
    Start([MacroSidebar render]) --> A{admin mode?}
    A -- "Edit Board" --> DE[AdminDirectEditSidebar]
    A -- "Turn and Clock Settings" --> TC[AdminTurnClockSidebar]
    A -- no --> C{collapsed desktop panel?}
    C -- yes --> Rail[CollapsedRail]
    C -- no --> H{past turn on show?}
    H -- yes --> HT["HistoryTurnPanel<br/>Viewing turn · filters · resolved log"]
    H -- no --> S{writing a press suggestion?}
    S -- yes --> SD["SuggestionDraftSidebar<br/>draft grouped by nation"]
    S -- no --> D{proposing or viewing a draw?}
    D -- yes --> DR["DrawSidebar<br/>partner picker / active proposal"]
    D -- no --> X{"sandbox board, or<br/>Hypothetical Mode?"}
    X -- yes --> HY["HypotheticalSidebar<br/>Testing turn · every power · Resolve Phase<br/>(Save / Exit icons in Hypothetical Mode)"]
    X -- no --> N["Normal order panel<br/>PowerHeader · UnitOrderList · OrderFooter<br/>(MacroSheet on a phone)"]
    N -. spectator .-> SP["SpectatorBar + read-only rows, no footer"]
```

- **Hypothetical Mode toggle**: in a multiplayer match (not for a spectator, and not once the game is over) the `Eye` button `btn-toggle-sandbox` sits in `PowerHeader` (and `MacroSheet`) to the right of **Openings**. Inside the mode, `HypotheticalSidebar`'s header (`Testing <Turn>`) has an icon-only **Save** (opens `SaveSandboxModal` for the branch) and **Exit** (`LogOut`) button. In a solo or saved sandbox the same sidebar is shown without Save or Exit; saving a solo sandbox stays in the top bar's Game Settings.
- **While a suggestion or opening is shown** on the live board (not being written), the normal panel stays but is locked with the past-turn bar ("Viewing France's suggestion", **Back to live**).
- In a multiplayer branch, Finalize, Unlock, Surrender and the Admin Console wait until the player exits (`requireRealBoard`).

---

## Collapsible Sidebar Rails

Desktop only. When either sidebar is collapsed:
- **Left Tools Rail (44px)**: The corner collapse toggle (`SidebarCornerToggle`, hidden only when the zoom controls sit in the top-left corner) and, in a match with press, a Press button (`tools-rail-press-btn`) with the unread count, which expands the sidebar. Zoom controls stay in `MapCameraBar` beside the rail.
- **Right Tactical Rail (44px)**: Houses collapse toggle and warning badge when tactical issues exist (or admin mode crest when in Direct-Edit / Turn & Clock Settings).

### 8. Version Revision Badge (`VersionBadge.tsx`)
- Sits in the main lobby footer (`LobbyView.tsx`).
- Displays the build revision as a 7-character SHA (`rev <sha>`, `parseBuildRevision().short` in `utils/buildRevision.ts`) with one-click clipboard copy and a link to the commit on GitHub. The app never shows, announces or copies the full hash: the tooltip, the screen-reader labels and the copied text all use the short one, and the full hash appears only in the link's URL. CI stamps the full 40-character `github.sha`, so the badge must shorten it: shown whole, it ran off a phone's screen and let the lobby drag sideways (#712). On a phone the badge can also shrink with an ellipsis and the footer links wrap, so no stamp can widen the page.

---

## Keyboard Focus

Focus is always on something the player can see. These rules keep it there, and the `keyboard` E2E scenario plays them on desktop and phone:

- **Dialogs** (`Modal`, through `useModalFocus`): opening one focuses its card, or the field that takes focus itself. Tab and Shift+Tab stay inside the topmost dialog, and closing it returns focus to what had it before. A new dialog gets this from `Modal`; it adds only its `aria-labelledby`.
- **Menus and popovers** (`useDismissableLayer`): one closes when focus moves outside it, without pulling focus back. A menu item that closes its own menu calls `returnFocusToTrigger` first, so a dialog it opens has the trigger to return to.
- **Dropdowns** (`IconSelectDropdown`): Enter, Space and the arrow keys open the list with the current choice focused, typing jumps to a name, and a pick returns focus to the dropdown.
- **Buttons that remove or disable themselves** (`useFocusHandoff`): as it is pressed, the button names its successor, which takes focus once it is on the page and enabled. Draw and Hypothetical Mode hand over to the exit button of the panel they open and back, Finalize to Orders Finalized, and the turn arrows to each other at either end of the history.
- **Transitions**: a control that takes focus as its sheet slides in must not transition `all`. That also animates the inherited `visibility`, and the browser refuses to focus a hidden element.
