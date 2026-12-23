# Styling, Themes & Cartographic Design

The visual styling is defined in the `*.module.css` file beside each component (see [Component Stylesheets](#component-stylesheets-css-modules)) and in `frontend/src/styles/`, ordered by the cascade layers in `frontend/src/styles/index.css` (see [Stylesheet Layers](#stylesheet-layers)). It adopts an authentic, military war-room aesthetic inspired by turn-of-the-century European cartography, antique brass fittings, and parchment maps.

## Contents

- [Stylesheet Layers](#stylesheet-layers)
- [Component Stylesheets (CSS Modules)](#component-stylesheets-css-modules)
- [Brand Mark & Favicon Assets](#brand-mark--favicon-assets)
- [Theme Packages](#theme-packages)
- [Great Power Color Palette](#great-power-color-palette)
- [Typography & Hierarchy](#typography--hierarchy)
- [Fonts](#fonts)
- [Responsive & Layout Specifications](#responsive--layout-specifications)

---

## Stylesheet Layers

`src/styles/index.css` is the only place the cascade order is written: `@layer base, components, compact;`. It then imports each sheet into a layer, so a later layer wins over an earlier one whatever the specificity:

| Layer | Holds | File |
| :--- | :--- | :--- |
| `base` | App-wide tokens, the reset and page defaults, the shared `@keyframes`, `.compact-only` | `styles/tokens.css`, `styles/base.css` |
| `components` | The wide layout (desktop and tablets) | The `@layer components` block of every `*.module.css` |
| `compact` | The phone layout | The `@layer compact` block of every `*.module.css` |

- `main.tsx` imports `styles/index.css` first. Vite orders CSS by first import, and the minifier drops the `@layer` line once the blocks already come in order. A sheet imported before it is either unlayered (and beats everything) or, if it opens `@layer compact` or `@layer components`, fixes that layer's rank first. Order still decides ties inside one layer.
- **Nothing may be unlayered.** Unlayered rules beat every layer.
- Because `compact` outranks `components`, a phone rule now beats a wide rule that is *more specific* than it. A wide `:hover` rule used to beat a plain phone rule (specificity), and no longer does. Where that was the look, the phone rules restate the state: e.g. the `.phase-timer-collapse` hover in `PhaseTimerWidget.module.css`. Phone rules that are not scoped by `[data-layout='compact']` (the `.compact-*` family, the shell height, the `(hover: none)` rule) now also beat every wide rule on desktop. Check a change by comparing every element's box and computed style, plus forced `:hover` and `:focus`, between `main` and your build.
- `.compact-only` is in the lowest layer, so a component rule that sets `display` on the same element beats it. Give such an element no `display` rule of its own.
- `@keyframes` are found by name from any layer, but a CSS module renames the keyframes it names. A module that uses one from `base.css` writes `animation: 2s infinite global(pulse-live)`, with the name last: `:global(...)` there is a syntax error.
- `tokens.css` holds the app-wide design tokens: layout sizes (`--sidebar-width` 360px, `--sidebar-rail-width` 44px — which `GameWorkspace.module.css` turns into `--map-inset-left` / `--map-inset-right`), font stacks (`--font-sans`, `--font-display`, `--font-mono`), the neutral/surface/border/brass/semantic color palette, shared z-index layers (`--z-map-timer` through `--z-modal-blocking`), border radii (`--radius-xs` through `--radius-pill`), transitions, and elevation scrims/shadows. Feature-only custom properties stay in their own stylesheet (`--chip-color` in `TurnHistorySelector.module.css`, `--docked-bar-h` set from script by the map). The page itself is `--surface-page` (`#14171c`) behind `--text-ivory` (`#f1ede4`) text in Inter.

---

## Component Stylesheets (CSS Modules)

A component's styles live in a `Foo.module.css` beside `Foo.tsx`, throughout `src/components/`. There is no global component stylesheet: the shell, loading screen and error screen live in `src/App.module.css`, and only the tokens, base rules and keyframes stay in `src/styles/`.

- **Layers in the file.** The wide rules sit in `@layer components { ... }` and the phone overrides in `@layer compact { :global([data-layout='compact']) .x { ... } }`, both in the same file. Nothing is unlayered.
- **Names.** Write kebab-case classes in the CSS and read them as camelCase: `.sanity-modal-card` is `styles.sanityModalCard` (`css.modules.localsConvention: 'camelCaseOnly'` in `vite.config.ts`). Join several with `cx()` from `utils/cx.ts`.
- **State.** A state or variant is a `data-*` attribute the module styles with `[data-active='true']`, `[data-status='errors']`, `[data-variant='primary']`, not a modifier class. Tests assert the attribute (`toHaveAttribute('data-active', 'true')`), and find elements by role, text or `data-testid`, never by class: a module class name is hashed.
- **A module owns its classes.** To style another component from outside, pass a `className` (or `classNames`) prop (`BrandEmblem` takes the phone bar's smaller size that way, `PowerFilterChips` takes `className`/`chipClassName`, and `IconSelectDropdown` takes `classNames` so `TurnChronicle` can style its trigger and menu) or put the rule in that component's module. Two modules never rely on the order they load in: a rule that must beat another module's rule uses a more specific selector (`button.admin-mode-card` over `.display-option-card`, `button.enter` over `Button.module.css`) or sits in the same file after it.
- **Shared pieces.** `Button` (`components/ui/Button.tsx` + `Button.module.css`) provides `primary`, `secondary`, `danger`, `danger-soft`, and `ghost` action buttons with 44px compact targets; `SegmentedControl` (`components/ui/SegmentedControl.tsx` + `SegmentedControl.module.css`) provides `toggle` (`aria-pressed`) and `tabs` (`role="tablist"`) pill tracks across `gold`, `sky`, and `neutral` tones; `CountBadge` (`components/ui/CountBadge.tsx` + `CountBadge.module.css`) and `StatusBadge` (`components/ui/StatusBadge.tsx` + `StatusBadge.module.css`) share the amber unread pills and campaign urgency badges; `Spinner` (`components/ui/Spinner.tsx` + `Spinner.module.css`) provides the shared spinning `Loader2` indicator (and `spinIconClass` for spinning icons via `@keyframes spin` in `styles/base.css`); `IconSelectDropdown` (`components/ui/IconSelectDropdown.tsx` + `IconSelectDropdown.module.css`) and `PowerFlagDropdown` (`components/ui/PowerFlagDropdown.tsx`) handle custom icon dropdowns and native `<select>` fallback (`useNative`); `Scrollbars.module.css` provides `.thin` dark scrollbars (`scrollbarStyles.thin`); `FormField.module.css` holds `.field`, `.errorAlert`, and `.inputWithIcon` / `.inputIcon` shared by the lobby forms, `SaveSandboxModal`, `AuthModal`, and `GuestUsernameSetup`; `HeaderPopover.module.css` holds the top-bar trigger, panel geometry, animations, menu list, divider, item and back button shared by `AccountDropdownMenu` and `GameSettingsMenu`; `DisplaySettings.module.css` holds the option cards that `DisplaySettingsOptions` and `AdminSettingsOptions` share; `BrandEmblem` the gold badge holding the field-gun logo (`BrandMark`, drawn from `public/favicon.svg`); `LobbySection.module.css` and `LobbyFormCard.module.css` the section and card frames shared by the lobby panels.

### The Map

The map's styles are split by owner, so no module names another module's hashed class.

- **State on the SVG.** The camera hook and `GameMap` put the map's state on the `<svg>` as attributes: `data-map-panning` and `data-map-dragging` (set from script by `useMapGestures`, the second only once a drag passes its threshold) and `data-map-relocating` (an Edit Board unit is being moved). The layers that react read them with an attribute selector, `:global([data-map-dragging='true']) .units-layer`, in their own module (`UnitsLayer`, `ProvincesLayer`, `UnitToken`), and `GameMap.module.css` styles the canvas itself. `.units-layer`, `.map-unit-token` and the province paths never need `GameMap`'s class.
- **Layer order and class names.** The SVG layers keep their order in `GameMap.tsx`. A layer with no rule of its own (`supply-centers-layer`, `build-tokens-layer`, `tactical-vectors-layer` and so on) keeps a plain label class. The coastline halo is `.authentic-background-layer :global(#Shape)` in `StaticLayers.module.css`, because `#Shape` comes from the generated map markup. Pieces are drawn by `MapPiece` with SVG attributes, so the piece styles need no stylesheet.
- **Unit tokens.** `UnitToken` carries `data-selected`, `data-hovered` and `data-locked` (a unit the viewer cannot command), each `'true'` or `'false'`. `BuildTokensLayer` shares `UnitToken.module.css`.
- **Province paths.** `data-move` is `incompatible` or `compatible` while Edit Board relocates a unit, and the cursor follows it.
- **HUD menus.** `map/hud/FloatingMenu.module.css` holds the look that the unit menu, the build menu and the Edit Board tile inspector share (header, title, close button, mode buttons, hint) and the docked bar. `UnitMenu`, `BuildMenu` and `CoastPicker` add `docked-bar` on a phone and `data-docked="true"`. The menu being dragged has `data-dragging="true"`, set from `useUnitMenuPlacement`. A mode button's state is `data-state="active"` or `"hold"`. `CoastPicker.module.css` and `MapZoomControls.module.css` hold the rest.
- **`IconSelectDropdown`.** Located in `components/ui/IconSelectDropdown.tsx`, its own module holds the base look (and native `<select>` fallback via `useNative`) and its state is `data-open`, `data-disabled`, `data-compact`, and `data-selected`. A caller restyles it through `classNames` (`root`, `trigger`, `leading`, `value`, `valueText`, `menu`, `option`, `native`) and writes a selector that is more specific than the base one (an ancestor class, or `button.x` / `select.x`), because two modules never rely on the order they load in: `OrderParameterControls`, `UnitMacroCard`, `TurnControlTab`, `TurnChronicle` do.
- **Tests.** Unit tests and E2E find the menus by `data-testid` (`unit-floating-menu`, `unit-docked-bar`, `floating-menu-header`, `floating-close-btn`, `floating-menu-hint`, `coast-picker`, `game-workspace`) and the zoom buttons by role (`group` named "Map zoom").

### Leftovers and the CSS guard

- **Shell and screens.** `src/App.module.css` holds the app shell, the loading and error screens and the phone-wide rule that gives inputs, selects and textareas `16px` text (so iOS does not zoom in on focus).
- **Sidebar parts.** `components/ui/SidebarChrome.module.css` holds what the sidebars, mobile sheets/drawers, and collapsed rails share: the floating `<aside>` shell (`sidebarShell` with `data-side="left" | "right"`, `data-expanded`, `data-collapsed`), the dark panel header (`panelHeader`, `panelHeaderTitle`, `panelHeaderIcon`, `panelCloseBtn`), the collapse toggle (`sidebarCollapseToggleBtn`), and the rail button, divider, spacer and expand chevron. `CollapsibleSection.module.css` holds the section (its state is `data-open`, and its toggle has `data-testid="sidebar-section-toggle"`), `VersionBadge.module.css` the build badge, and `MacroSidebar.module.css` the footer that holds Finalize and Resolve.
- **The guard.** `styles/cssGuard.test.ts` (run by `npm test`) fails when a `.css` file under `src/` is neither in `styles/` nor a `*.module.css`, when a `*.module.css` has a rule outside an `@layer components` or `@layer compact` block, when a `*.module.css` writes `:global(.<class>)` for a class not defined in `styles/*.css`, when a `*.module.css` declares a width `@media` query or a raw numeric `z-index >= 10` without `var(--z-...)`, when any stylesheet uses `backdrop-filter` (see [No backdrop blur](#no-backdrop-blur)), or when a `styles/` sheet other than `index.css` is not imported into `base` with `layer(base)` in `index.css`. Unlayered rules beat every layer, so each of those would break the cascade order.

### Modals

`components/modal/Modal.tsx` is the shell every dialog uses: `Modal` (the dimmed backdrop and the card), `ModalCloseButton` and `ModalFooter`.

- `scrim` picks how the backdrop dims the page: `standard`, `raised` (the game-over notice), `emphatic` (surrender) or `blocking` (`ConfirmModal`, above every other modal).
- No scrim blurs what is behind it: see [No backdrop blur](#no-backdrop-blur).
- On a phone the card fits the visible height (`max-height: calc(100dvh - 24px)`) and scrolls (`phone` says what the card does: `scroll` by default, `fit` for a card whose body scrolls on its own like the sanity check, `none` for leaving the card alone; `GameOverModal` uses `phone="scroll"` with its own `@layer compact` tab/button rules), footers stack into full-width 44px buttons with the main action on top, and close buttons are 44px square. These rules are in `Modal.module.css`, not repeated per dialog.
- `onBackdropClick` is a click on the dimmed area; `isolateClicks` (on by default when there is one) keeps clicks inside the card from reaching the page behind it.
- `onEscape` wires a capture-phase `window` `keydown` (`Escape`) listener using a stack so only the topmost dismissible modal handles `Escape` and calls `stopPropagation()`. Modals omit `onEscape` while submitting/saving or when acknowledgement is mandatory (`AdminActionWarningModal`). The browser's Back and Forward (`popstate`) call `onEscape` on every open dialog, so none is left over the page they lead to. That listener is captured too, so it runs before `useGameRoute` and never dismisses a confirmation asked while leaving.
- Each dialog's own module styles what is inside. The saved-sandbox dialog (`SaveSandboxModal`) uses `modal/PromptDialog.module.css`.
- The card is a `letter` surface (`data-surface="letter"`, see [Theme Packages](#theme-packages)), its corners follow `--modal-radius` (each dialog writes `var(--modal-radius)` or `calc(var(--modal-radius) - 2px)`), and `Modal.module.css` lays `--modal-paper` over the dialog's own colour.

### No backdrop blur

No stylesheet uses `backdrop-filter`. A browser drawing without a GPU (Firefox with hardware acceleration off, for one) redraws every blurred box on the CPU, from whatever lies behind it. Measured in Firefox 161 with acceleration off at 1440×900:

| | With the blurs | Without |
| :--- | :--- | :--- |
| Open Display Settings | 144–152 ms, then a 127–218 ms freeze in 3 runs of 4 | 45–53 ms, no freeze |

A dialog was still slow to open after its own scrim stopped blurring, because the map's blurred overlays (the rail buttons, the camera bar, the unit popup) sat under it and were redrawn too. Dim with a dark, mostly opaque background instead: the scrims are 70–82% opaque and the map overlays 82–96%, so the blur barely showed. `styles/cssGuard.test.ts` fails on any `backdrop-filter`.

### Nothing painted around the map

Without a GPU, Firefox redraws everything under and over the board for every frame of a pan or zoom, even what the board hides. CSS gradients and blurred `box-shadow`s are the slow things to redraw, so none sits under or over the map:

- **The desk** (the map container's background: wood grain, plank seams, a vignette, a dark inset shadow and a brass line) and **the shadow inside the frame** (`MapFrame`, over the board) are painted once into images by `components/map/desk/` and shown as background images. `useBakedBackground` paints again only when the element's size or the device pixel ratio settles on a new value. `deskPainting.ts` reproduces the CSS they replaced: a canvas shadow's `shadowBlur` is the same Gaussian as a CSS blur radius, and the vignette's stops are blended in premultiplied alpha first, because a canvas blends plain colours and came out lighter.
- **A theme's page backdrop** (`--page-backdrop` on `html`, `body` and `#root`) is turned off while the board is open (`base.css`, `:has([data-map-viewport])`), since the board covers it.

Pan, zoom, and panning at 3x zoom on the sandbox board, 1440×900 at a device pixel ratio of 1.25, frames per second (`scripts/bench_map_camera.mjs`, see [Measuring Map Pan and Zoom](../guides/development.md#measuring-map-pan-and-zoom)):

| Firefox 161, hardware acceleration off | Before | After |
| :--- | :--- | :--- |
| Classic look (default theme): pan / zoom / pan at 3x | 18 / 22 / 13 | 204 / 153 / 81 |
| Lamplit look (1901 theme): pan / zoom / pan at 3x | 12 / 15 / 9 | 130 / 83 / 87 |

Chrome, with and without a GPU, and Firefox with one were already fast and are no slower. The map art itself was not the cost: hiding the Classic background art changed nothing.

---

## Brand Mark & Favicon Assets

The logo is one drawing, `frontend/public/favicon.svg`: a shaded `64×64` 1900s field gun in black iron on wooden wheels, with a dark outline so it reads on both light and dark backgrounds. It is hand-edited, not generated, and every place the logo appears draws that file:

- **Browser tab**: `favicon.svg` itself, and `frontend/public/favicon.ico`, a 16×16 and 32×32 PNG-in-ICO fallback rendered from it.
- **Top bar crest**: `BrandEmblem` (`frontend/src/components/ui/`) puts `BrandMark`, an `<img>` of `/favicon.svg`, on the gold badge, on the desktop top bar and the phone top bar.
- **Home screen**: `frontend/public/apple-touch-icon.png`, 180×180, the logo on the gold badge over `--surface-page` (`#14171c`).
- **Installed app**: `frontend/public/manifest.webmanifest`, linked from `index.html`, makes the site installable as a standalone app (no browser bar) that opens on the lobby (`start_url` `/`), with `theme_color` and `background_color` set to `--surface-page`. Its icons are `icon-192.png` and `icon-512.png` (the gold badge on a transparent ground) and `icon-maskable-512.png` (full-bleed gold with the logo inside the central 80% safe zone, so Android launchers can crop it to any shape). There is deliberately no service worker and no offline mode: the game needs the server, and a caching worker could serve a stale build against a newer API. `webAppManifest.test.ts` checks the link, the fields and every icon's real size.
- **Link previews**: `frontend/public/og-image.png`, the 1200×630 OpenGraph / Twitter card with the badge and the `TRAITOROUS` Cinzel wordmark.

To regenerate `favicon.ico`, `apple-touch-icon.png`, the manifest icons, and `og-image.png` after editing `favicon.svg`:

```bash
cd frontend
node scripts/generate-brand-assets.mjs
```

---

## Theme Packages

A player picks a theme in Display Settings (Board Appearance tab, since it also picks the map's look; see [Map Looks](../features/map-looks.md)). The choice is `DisplayPrefs.theme`, and `useDisplayPrefs` writes it on `<html>` as `data-theme`, so portalled modals and toasts follow it. Themes cover the app around the map (#560). A theme reaches the app two ways: through the palette tokens in `tokens.css`, which every stylesheet reads, and through the component tokens of shared components. The palette alone only half-restyles a screen, because feature stylesheets still mix the tokens into their own looks. So the redesign moves everything with a visual identity onto shared components, one kind at a time (buttons first, then panels, fields, menus and badges), with the Default theme left pixel-identical at each step.

```mermaid
flowchart LR
  P["Display Settings → DisplayPrefs.theme"] --> H["&lt;html data-theme='1901'&gt;"]
  H --> T["styles/theme-1901.css<br/>[data-theme='1901'] { palette, --button-* }"]
  D["tokens.css + theme-default.css<br/>:root { every token }"] --> B
  T --> B["Button.module.css<br/>reads only var(--button-*)"]
  T --> F["feature *.module.css<br/>layout, palette tokens"]
```

- **A package is one file.** `styles/theme-<id>.css` sets tokens under `[data-theme='<id>']`, and `index.css` imports it into `base` after `theme-default.css`. To add a theme, add that file, its id to `THEMES` and its label to `THEME_LABELS` in `utils/displayPrefs.ts`, and any web font to `styles/fonts.css` (an `@fontsource` package, never a font CDN: see [Fonts](#fonts)). No component changes.
- **The palette.** `tokens.css` holds the Slate base palette under `:root, [data-theme='slate']`. A theme package overrides the palette tokens it needs (Aero a light sky palette, 1901 dark umber and cream) and may set `--page-backdrop`, which `base.css` paints behind the app. Tokens built from the palette (`--gold-gradient`, `--gold-tint`) are declared on every `[data-theme]` scope, so they follow the scope's palette. Feature stylesheets name a colour by token, never by literal, wherever a token holds that exact value; `rgba()` of a token is written `color-mix(in srgb, var(--token) N%, transparent)`.
- **The base sets every token.** `theme-default.css` matches `:root`, `[data-theme='slate']` and `[data-surface]` (see Surfaces below), so another package overrides only what it changes. A token set to `initial` is unset, and the component then uses the CSS property's own default: inherited for fonts, letter spacing and `text-shadow`, none for shadows and filters.
- **Scoped previews.** The selectors are plain `[data-theme]`, not `:root[data-theme]`, so any element can carry one. The theme picker draws each option's sample buttons inside its own `data-theme` span.
- **How `Button` reads them.** Each variant copies `--button-<variant>-*` into private `--_*` slots, and a hover token a theme leaves out falls back to the resting one. Properties the default never set (`position`, `box-shadow`, `text-shadow`, `letter-spacing`, the `::before` decoration and the hover shadow or filter) are in `:where(.button)` rules with zero specificity, so a caller's `className` still wins over them. Shared tokens cover font, size, weight, padding, radius, the disabled and pressed state, and the `::before` decoration layer (a gloss strip in Frutiger Aero, stitching in 1901). A full-width turn-footer `confirm` button reads `--button-confirm-footer-decor` first (unset in Default, so it falls back to `--button-confirm-decor`), since only it has room at its edge for a decoration such as 1901's wax seal; the small icon-only confirm buttons never get it.
- **Variants name a role, not a look.** `Button` has `primary`, `secondary`, `danger`, `danger-soft`, `ghost`, and for the turn footer `confirm` (Finalize), `caution` (Finalize with warnings), `confirmed` (Orders Finalized, often a disabled status, so its disabled opacity stays 1) and `neutral` (Resolve phase). A caller sets only layout and size (`button.x` selectors in its module, which outrank `.button` without depending on load order); every colour, border, shadow and font comes from the theme. A look the variants don't cover becomes a new variant with tokens in every package, never a caller override.
- **The other primitives follow the same pattern.** Each reads only its own tokens, which `theme-default.css` sets to the exact values the app used before, and each leaves layout and size to the caller:
  - `ToggleButton` (`--toggle-*`): one choice in a row of side-by-side choices, such as the unit card's Hold / Move / Support tabs, the lobby's Countries open chips, and the turn history's All and action filters (its nation chips stay flags). A `tone` of `warning` (Retreat) or `danger` (Disband) picks the chosen look's `--toggle-<tone>-*` set.
  - `IconButton` (`--icon-button-*`): a square icon action (the order panel's Clear all, Openings, Draw and Hypothetical, the sidebar banners' exit buttons). A `tone` (`neutral`, `danger`, `info`, `success`, `gold`, `warning`, `overlay`) names one colour and its ink; rest, hover, pressed (`pressed` sets `aria-pressed`) and `emphasis="solid"` tint it by shared mixes (`--icon-button-*-mix`), so a theme restyles them all with a few tokens. Sizes `xs`/`sm`/`md`/`lg` are 22/26/28/36 px wide; on the phone `xs` is 28 px, `sm` and `md` are 40 px and `lg` is `--touch-target`, and every size reaches the touch target around itself without growing its row.
  - `Panel` (`--panel-*`): a section of a page (a lobby section, the join card, a game browser). `tone="inset"` is a dashed well inside one (`--panel-inset-*`, the lobby's empty states), and `tone="featured"` the panel a page leads with, framed by the `--hero-*` tokens. `padding` is `none`, `sm` or `md`. A list item inside a panel is a `Card`.
  - `Card` (`--card-*`): a raised list item, such as a unit card, with `selected`, `hovered` and an `accent` stripe. `--card-well-*` and `--card-chip-bg` are for insets drawn inside one.
  - `TextInput` (`--input-*`): a single-line text box, such as the unit search.
  - Sidebar chrome (`--sidebar-*`, in `SidebarChrome.module.css` and the banner and footer bands of the order panel): background, edges, header, banner, footer, title ink and the small edge controls. `--sidebar-bg` must be one colour, because Default's `--hud-bg` mixes it with `color-mix()`.
  - Map HUD (`--hud-*`): what floats over the map, such as the zoom bar (`MapCameraBar`), the sidebar corner toggle and the rail buttons. Background, border, shadow, ink, the hovered and pressed button, and the separators.
  - Top bar (`--topbar-*`): the bar (the phone's `CompactTopBar` too), its title, the turn arrows and phase picker (`--topbar-control-*`, `--topbar-step-*`), and the clock and search buttons (`--topbar-button-*`).
  - `SegmentedControl` (`--segmented-*`): the track, the options, hover, and the chosen option for each tone (`gold`, `neutral`, `sky`).

  - `StatusBadge` (`--badge-*`): the badge's shape, ink and border, the `urgent` (your move) and `done` (finished) colours, and font, text transform, transform, shadow and mask for a theme that wants more than a pill (1901's askew rubber stamp, its ink made uneven by a noise mask).
  - Paper (`--modal-paper`, `--press-message-paper`, `--toast-paper`, `--popover-paper`): a background image a theme lays over a dialog, a press message, the toast or a top-bar menu. `none` in Default.
  - Shape (`--corner-scale`, in `tokens.css`): every eased corner, on the `--radius-*` scale or written in a component as `calc(Npx * var(--corner-scale))`, is multiplied by it. Default is `1`; 1901 sets `0.25`. Pills and circles don't scale. A new component with a pixel corner writes it the same way; `cssGuard.test.ts` fails on any other pixel corner in a `*.module.css`.
  - The featured panel and the lobby's loading box (`--hero-radius`, `--hero-border`, `--hero-divider`, `--hero-shadow`; `Panel.module.css`, `LobbyPlaceholders.module.css`).
  - Top-bar menus (`--popover-*`, `HeaderPopover.module.css`): the menu's corners on desktop and phone, a rule over each list of entries and one under each entry, and the entries' corners. No theme sets them yet; they are the hooks for a themed menu. Each entry is a `MenuItem` (`components/ui/MenuItem.tsx`), coloured by `--menu-item-*`: ink, icon and trailing ink, hover, and a `danger` tone (Surrender, and the Administrator entry while an admin mode is on, which also shows `active`). A leading icon is passed as `icon` or as the first child; `href` makes the row a link.
  - Order kinds (`--order-*`): the colour of each kind of order (hold, move, support, convoy, build, retreat, disband) on an order card's verb tag, the build card's stripe, badge and picked Army/Fleet choice (`--order-build-choice-*`), and the unit icon of a dislodged or disbanding unit. Script reads them through `ORDER_COLOR` in `utils/orderHelpers.ts`. Hold, move, build and disband are set to palette tokens, so they follow each theme's palette; support, convoy, retreat and the build choice are fixed shades. Order tags carry white text, so a theme whose palette token is too pale for that sets the order token itself (1901's `--order-move`). Alongside them, `--history-group-phase` / `--history-group-admin` colour the turn history's groups and `--admin-panel-stripe` marks a host-only panel.
  - Charts (`--chart-*`): the plot background, gridlines, axis labels and the victory line and its label in the supply-center timeline.

  Status colours that used to be inline styles (the orange Retreat and red Disband) are now tones, so a theme reaches them too.
- **Surfaces.** An element marked `data-surface` may get a palette of its own: the `Modal` card is a `letter`, the top bar's menus (`AccountDropdownMenu`, `GameSettingsMenu`) are `card`s, and press messages and the toast are `telegram`s. A theme writes `[data-theme='<id>'] [data-surface='letter'] { … }` with palette tokens (and plain properties such as `color`, `font-family` or `text-transform` for the surface itself), and every component inside follows, since they all read tokens. 1901 makes dialogs cream writing paper in sepia ink and telegrams typewritten capitals on a buff form; its top-bar menus stay dark umber until a `card` surface palette is added. A token that refers to another (`--toggle-ink: var(--text-muted)`) is worked out where it is declared, so every package declares its tokens on surfaces too: `theme-default.css` on `[data-surface]`, a theme on `[data-theme='<id>'], [data-theme='<id>'] [data-surface]`. `styles/themeSurfaces.test.ts` fails when a package leaves that out. Slate gives no surface a palette of its own.
- **The theme bridge.** Feature stylesheets not yet built from shared components had one-off colours. Each became a `--legacy-<role>-<hex>` token in `styles/theme-bridge.css`: Default keeps the exact literal, and every other theme points it at the nearest Default palette token of the same role (surface, border or ink), so the leftovers follow that theme's palette, surfaces included, with no work from the theme author. Don't add or edit a `--legacy-*` token: move the look onto a shared component with its own tokens, or onto the semantic palette token it stands for, and delete the legacy one. Retiring one may shift Default by a shade on purpose (the other themes already render the semantic token); such a PR says so and lists the expected `compare_styles` diffs, and a structural PR that keeps the same look stays pixel-identical.
- **Accent ink and fixed board shades.** `--ink-on-accent` is the dark ink on a bright accent fill (an amber count badge, a gold selected chip), and `--violet-strong` a violet fill under white ink; every package sets both. `--board-placeholder-bg` / `-ink` paint a board thumbnail before its image loads and are the same in every theme, since they stand in for the board.
- **No colour literals.** `styles/themeLiterals.test.ts` fails on a colour literal in a component's `*.module.css` outside a custom property's value. Black and white are allowed, and the map's stylesheets (the board, its pieces and the mini map) are exempt, since they draw in the map pack's colours. It checks TypeScript too: a colour a component sets in script (an inline style, an SVG `fill`, a value handed to a child) is written as a token string such as `'var(--order-move)'`, never a quoted literal. Besides the map exemptions, the map pack loader (`src/map/`), Studio components and helpers (which handle map colours as data), the power colours in `utils/powerHelpers.ts` and Display Settings' sample piece are exempt.
- **The ratchets.** A ratchet (`src/test/ratchet.ts`) holds each file to the count of something a theme can't reach that it had when the migration began: a file may lose them, never gain them, and when one drops you lower (or delete) its baseline entry in the same change, or the test fails.
  - `components/ui/rawButtons.test.ts` (`rawButtons.baseline.json`): hand-made `<button>` elements. The primitives themselves (`components/ui/`) are not counted, since that is where raw elements belong.
  - `styles/themeRatchets.test.ts` (baselines in `styles/ratchets/`): `var(--legacy-*)` uses; `button.<class>` rules that restyle a button (anything beyond layout: a colour, border, padding or font belongs in a primitive's variant, size or token); and literal `min-height: 40px` / `44px` phone touch heights outside `components/ui`. It also fails when `theme-bridge.css` defines a legacy colour nothing uses.
- **Shipped packages.** `default` (today's look), `aero` (muted glossy glass pills) and `1901` (a dark umber desk with engraved brass, oxblood sealing wax and gilt-tooled leather, rubber-stamp badges, dialogs as letters and press as telegrams, set in EB Garamond and IM Fell English SC, with Special Elite on telegrams).

---

## Great Power Color Palette

Each Great Power's colours come from the map pack's `style.json` (`powers.<POWER>`), used for province fills, unit tokens, crests and order vectors. The standard map's values:

| Power | Adjective | Primary Color | Fill Color | Border Color | Light Background |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **France** | French | `#34789e` | `#6aa9c9` | `#215473` | `rgba(52, 120, 158, 0.16)` |
| **England** | British | `#1b3f8a` | `#24488f` | `#0f2556` | `rgba(27, 63, 138, 0.18)` |
| **Germany** | German | `#36312b` | `#7d756b` | `#1f1c18` | `rgba(54, 49, 43, 0.18)` |
| **Italy** | Italian | `#2f6e49` | `#5da177` | `#1e4d31` | `rgba(47, 110, 73, 0.16)` |
| **Austria** | Austrian | `#9c3333` | `#c96565` | `#6e1f1f` | `rgba(156, 51, 51, 0.16)` |
| **Russia** | Russian | `#74356f` | `#83507e` | `#4c1f48` | `rgba(116, 53, 111, 0.16)` |
| **Turkey** | Ottoman | `#b88328` | `#d9aa55` | `#825a14` | `rgba(184, 131, 40, 0.16)` |

Power colours must stay apart: `frontend/src/map/powerColors.test.ts` fails when two powers' piece colours are closer than ΔE00 20, two territory fills (in every map look) closer than 12, or a fill closer than 8 to the map's neutral land or sea (#550).

---

## Typography & Hierarchy

- **Font Family**: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif.
- **Monospace Code/Provinces**: "JetBrains Mono", Menlo, Monaco, Consolas, monospace (used for 3-letter province codes and symbolic order strings).
- **Cartographic Overlines**: `uppercase`, letter spacing `0.08em`, font-weight `600` (used for section headers and pre-flight badges).
- **Map Labels**: Libre Baskerville. Province names sit at the placements in the map pack's `style.json` (at up to `16px` with a parchment halo, `.map-province-name`). Sea names use italic capitals, sized to fit inside their zone clear of coastlines and dashed borders, and star markers show supply centers. The map-layout tests in `src/map/` enforce this.

---

## Fonts

Every web font is served from the app's own origin, never from a font CDN: a CDN such as Google Fonts would receive each visitor's IP address before any consent (#592).

```mermaid
flowchart LR
    Var["@fontsource-variable/* packages<br/>(variable woff2 + LICENSE)"] -->|"@font-face written in the file<br/>Latin + Latin Extended"| Fonts["styles/fonts.css"]
    Static["@fontsource/* packages<br/>(static woff2 + LICENSE)"] -->|"@import"| Fonts
    Fonts -->|"@import layer(base)"| Index["styles/index.css"]
    Index -->|"vite build: hashed /assets/*.woff2"| Dist["dist/"]
    Vite["vite.config.ts preloadFonts()"] -->|"&lt;link rel=preload&gt;<br/>Inter, Cinzel (Latin)"| Html["dist/index.html"]
    Lock["package-lock.json"] -->|"check_licenses.py (OFL-1.1, Apache-2.0)"| CI["Dependency Licences job"]
    Lock -->|"third-party-notices.mjs"| Notices["/third-party-notices/frontend.txt"]
```

- Inter, Cinzel, JetBrains Mono, Libre Baskerville and EB Garamond are variable fonts from `@fontsource-variable`: the same files Google Fonts serves, so one file holds every weight and text measures exactly as it did when the fonts came from Google (the Classic look's name placement relies on the widths in `data/mapTextMetrics.ts`). The static `@fontsource` instances are a few tenths of a percent wider, so don't swap them in. `styles/fonts.css` writes these `@font-face` rules itself, pointing at the packages' woff2 files, because the packages name the families `"Inter Variable"` and so on. IM Fell English SC and Special Elite are static, one weight each, and are imported from `@fontsource`.
- Only the Latin and Latin Extended subsets ship; a character outside them (Cyrillic, Greek) falls back to the next font in the family's stack. Each face has `font-display: swap` and a `unicode-range`, so the browser downloads a file only when text on the page needs it.
- The families are the ones a stylesheet or map pack names: Inter, Cinzel and JetBrains Mono (`tokens.css`), Libre Baskerville (the Classic and Pearl map looks' names), and EB Garamond, IM Fell English SC and Special Elite (the 1901 theme and its Lamplit look). A custom map pack that names another family gets the browser's fallback.
- `preloadFonts()` in `vite.config.ts` adds a `preload` link for the default theme's two first-paint files (Inter for body text and Cinzel for the header's wordmark, Latin subset). The build fails if either file is missing, so renaming one means updating the pattern.
- The CSP allows fonts and stylesheets from `'self'` only (`font-src 'self'`, `style-src 'self' 'unsafe-inline'`, `backend/main.py`).
- To add a font: `npm install @fontsource-variable/<family>` (or `@fontsource/<family>` if Google has no variable version), add its Latin `@font-face` rules or imports to `styles/fonts.css`, credit it in `ATTRIBUTION.md`, and run `uv run python scripts/check_licenses.py check`. The licence check and the shipped third-party notices pick the package up from `package-lock.json`.

---

## Responsive & Layout Specifications

The app has two layouts. `useCompactLayout()` (`hooks/useCompactLayout.ts`) decides which one applies from a single media query, `COMPACT_LAYOUT_QUERY = '(max-width: 767px), (max-height: 500px)'`. The second half catches phones held sideways. `App.tsx` writes the answer on the shell as `data-layout="compact"` or `data-layout="wide"`.

- **Wide (desktop and tablets)**: the original layout, styled by the `@layer components` blocks.
  - Header: a `60px` row with the brand, the turn, Game Settings, display settings and the account.
  - Workspace: the Left Tools Sidebar (`290px`, or a `44px` rail), the map (`flex: 1`), and the Right Tactical Sidebar (`360px`, between `340px` and `380px`, or a `44px` rail). Mid-width / tablet viewports auto-collapse the sidebars (`< 1200px` left collapsed; `< 960px` both collapsed) via `useWorkspaceLayout` so the map stays unobstructed without changing wide desktop (`>= 1200px`).
- **Compact (phones)**: every phone rule lives in the `compact` layer, in the `@layer compact` block of a component's `*.module.css` (the shell's are in `src/App.module.css`), and starts with `[data-layout='compact']`. None of them writes its own width `@media` rule, so the breakpoint is defined only in `COMPACT_LAYOUT_QUERY`. Nothing in them changes the wide layout.
  - **Viewport**: the shell is `100dvh` tall (falling back to the `100vh` of the wide rule in `App.module.css`), so mobile browser toolbars don't hide the bottom edge. `index.html` sets `viewport-fit=cover`, and the shell pads itself with `env(safe-area-inset-*)`. The same padding covers the installed app (`display: standalone` in `manifest.webmanifest`), where there is no browser bar at all.
  - **Top bar**: `CompactTopBar.tsx` shares `TurnChronicle`, `GameSettingsMenu`, and `AccountDropdownMenu` with desktop (anchored full-width below the bar on `@layer compact`). See [Phone Top Bar](sidebar-and-controls.md#phone-top-bar-compacttopbartsx).
  - **Lobby**: one column per tab. A guest sees the landing page, a player their games or the Join, Host and Sandbox panes, and the public browser on the Join tab keeps its `GameBrowserFilters` collapsed under `Filters (N)`. Power slots wrap cleanly with zero horizontal overflow.
  - **Fits the screen**: nothing on a phone may run past the screen's side edges, at the default text size and at 150%. A phone's font-size setting scales every `rem`, so the compact layout must still fit at 150% text. A one-column phone grid uses `grid-template-columns: minmax(0, 1fr)`, never a bare `1fr`, which cannot shrink below its widest unbreakable word and widens the column past the screen. A single word that cannot wrap, such as the guest landing's wordmark, is sized to its container (`container-type: inline-size` with a `cqi` font size capped at its normal `rem` size). Check it by element boxes, not `document.documentElement.scrollWidth`: a clipping ancestor keeps that at the screen width while the phone can still drag the page sideways (#712). `expectNothingPastSideEdges` and `setTextScale` in `frontend/e2e/helpers.ts` do this. Test with production-length content: a local build stamps the same full commit hash as CI, because a short local stamp hid the lobby footer's version badge running off the screen.
  - **Modals**: cards fit the visible height and scroll. Footers stack into full-width buttons, with the main action on top and Cancel at the bottom. Close buttons are `44px` square. The admin console's tabs scroll sideways and its forms use one column.
  - **Touch**: buttons in modals, the lobby and the top bar are at least `--touch-target` (`44px`, `tokens.css`) tall. The primitives own it (`Button`, the form fields); a feature stylesheet doesn't pick its own touch height. Inputs and selects use `16px` text so iOS doesn't zoom in on focus. Small pills and labels get at least `12px` text.
  - **Game screen**: there are no sidebar rails. The map spans the screen from the top bar down to the order sheet's peek. See [Phone Game Screen](sidebar-and-controls.md#phone-game-screen).
    - **Order sheet** (`BottomSheet.tsx` with `MacroSheet.tsx`): a pull-up panel that starts lowered. Its slim peek holds the power, counts, status badge, Finalize, and Resolve / Press (`mobile-press-toggle` carrying the unread count). Half and full show phase notes, consensus details, Clear All Orders, and the unit cards. While lowered, its list is `inert`. In a sandbox and in Hypothetical Mode the sheet holds `HypotheticalSidebar variant="sheet"` instead.
    - **Tools drawer & Press sheet**: `ToolsSidebar` `variant="drawer"` slides over from the left via `≡` and launches the full-width, full-height `MobilePressSheet` (also reachable from the order sheet's `Press` button) with inline `PressRecipientBar` chips.
    - **Docked unit bar**: the unit, build and coast menus sit in one full-width bar at the bottom of the map instead of floating beside the unit.
    - **Top map overlay stack (`.map-top-overlays`)**: the map's own overlays (today the `SuggestionPill` shown while a move suggestion or opening is previewed) stack in one flex column at the top of the map, so they never overlap. The turn clock lives in the top bar.
    - **Toasts**: drop from under the top bar at full width, and taps pass through them, so they never cover Finalize.
    - **No scrolling**: `.war-room-workspace` (`GameWorkspace.module.css`) uses `overflow: clip`, because the lowered sheet runs off the bottom of the screen and `overflow: hidden` would still let focus or script scroll the whole game screen up.
  - **Touch map**: zoom buttons (`IconButton tone="overlay" size="lg"`, `--touch-target` square, from the `--icon-button-overlay-*` tokens, which Default points at the map HUD's) sit in the map's bottom-right corner (`MapZoomControls.module.css`) and ride above the docked unit bar (`--docked-bar-h`). The unit popup is opaque, with no blur behind it, so panning stays smooth. See [Phone camera](map-renderer.md#phone-camera-compact-prop).
- **`.compact-only`**: hidden in the wide layout and shown in the compact one. It carries text that a desktop tooltip already gives, such as what the two surrender buttons do.
- **Touch screens**: `@media (hover: none)` hides the ConfirmModal's Shift tip, because Shift needs a keyboard.
- **Header Bar (wide)**: fixed height `60px` with nation crests, season pill, and sandbox toggle.
- **Interactive Modals**: centered dark backdrop overlay (no `backdrop-filter`) and subtle elevation shadows; see [Modals](#modals).
