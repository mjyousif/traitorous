# Map Renderer (`GameMap.tsx`)

The visual centerpiece of the application is `frontend/src/components/GameMap.tsx`. It is a map-agnostic, GPU-accelerated SVG cartographic renderer hydrated from the active 4-layer **Map Pack** resource (`maps/<map_id>/`, defaulting to `europe_1901`).

`GameMap` only lays the map out. A single view model (`useGameMap`) applies the props' defaults and composes the map's concerns: piece geometry, camera and gestures, selection and the click state machine, the order overlay, build homes, phone tap targets and menu placement. The layers and menus below are driven by `useMapPack()` and what `useGameMap` returns. When a Map Pack omits custom `art.background`/`art.foreground` overlays (or sets `style.theme.renderNativeBorders`), the renderer automatically draws a solid `seaFill` backdrop (`StaticBackgroundLayer`), solid land/dashed sea borders (`ProvincePolygon`), and hatched `IMPASSABLE` terrain (`NativeImpassableLayer`).

## Contents

- [Map Pack Resource Loading (`src/map/`)](#map-pack-resource-loading-srcmap)
- [Geometry & Coordinate System](#geometry--coordinate-system)
- [Pan & Zoom Engine](#pan--zoom-engine)
- [SVG Rendering Layers](#svg-rendering-layers)
- [Style Options for Map Looks](#style-options-for-map-looks)
- [Mini Map (`components/lobby/MiniMap.tsx`)](#mini-map-componentslobbyminimaptsx)
- [Piece Styles & Layouts](#piece-styles--layouts)
- [Theme Pieces & Markers](#theme-pieces--markers)
- [Hover](#hover)
- [Map Overlay](#map-overlay)
- [Past Turns (`historyView`)](#past-turns-historyview)
- [Move Suggestions (`suggestion`)](#move-suggestions-suggestion)
- [Floating Unit Menu](#floating-unit-menu)
- [Click-to-Order Interaction Modes](#click-to-order-interaction-modes)

---

## Map Pack Resource Loading (`src/map/`)

Map-specific data (nodes, SVG borders, artwork overlays, nation flags, layout coordinates, theme opacities, and openings) lives outside JS/Python source code in `maps/<map_id>/` (and `public.map_packs` / `map-assets` in Supabase) as a 4-layer Map Pack:

- **`manifest.json`**: `viewBox`, `victoryCenters`, starting season/year, and layer references.
- **Node Layer (`nodes.json`)**: Playable powers (`PowerIdentity`), provinces (`LAND`, `COAST`, `SEA`, `IMPASSABLE`), supply centers, adjacencies, and starting units.
- **SVG Border Layer (`geometry.json`)**: Province hit/fill paths, split `coastPaths`, sea island `hitPath` overlays, and `impassableShapes`.
- **Art Layer (`art/`, optional)**: Author pack and look art as SVG using canonical slot filenames (`background.{svg,webp}`, `foreground.svg`); under the province fills (`background`, which never changes), ship a 2× raster image (`kind: "image"`, baked via `scripts/map_cli.py bake-art` / `scripts/build_map_looks.py`), and over the fills (`foreground` borders and coastlines) keep filter-free live standalone `<svg viewBox="...">` files (`foreground.svg`) alongside optional `defs.svg` and nation flags. Full-board translucent `overlay` layers remain supported by the schema (`ArtLayerRef`), but `map_validator.py` warns on them (prefer baking textures into `background.webp`) and rejects any live SVG containing `<filter>` elements (`LIVE_SVG_FILTER`). When `art.background` / `art.foreground` are omitted (or `style.theme.renderNativeBorders` is true), `GameMap` automatically renders a solid `seaFill` backdrop (`StaticBackgroundLayer`), solid land / dashed sea borders (`ProvincePolygon`), and diagonal-striped `IMPASSABLE` terrain (`NativeImpassableLayer`).
  - **Long outlines are drawn in pieces.** Browsers draw the map in tiles and stroke a path whole for every tile it touches, so one long outline (a coastline of thousands of segments) makes zooming and dragging slow, and slower the deeper the zoom. When `mapPackLoader.ts` loads `background`, `overlay`, or `foreground` SVG art, `splitLongStrokes` (`src/map/splitLongStrokes.ts`) pre-splits each unfilled path of more than 80 segments into a `<g>` of 40-segment pieces carrying the path's attributes (marking the asset via `markPreSplitAsset` so `StaticLayers` skips re-parsing on mount). The art files stay as authored, and every pack gets this. The pieces overlap by one segment, so every corner is drawn whole by one piece with the path's own join. A translucent stroke would be darker where they overlap, so the path's `stroke-opacity` or `opacity` moves to the group; CSS that makes such a split outline translucent must do the same, with an opaque stroke plus `opacity`. Filled, dashed and marked paths, and paths with `S`, `T` or `A` commands, are left whole. The Map Studio canvas draws the art as authored.
- **The desk and the frame are images.** The wooden desk under the board (the map container's background) and the shadow inside the brass frame over it (`MapFrame`) are painted once into a canvas by `components/map/desk/` (`deskPainting.ts`, `useBakedBackground`) and shown as background images, repainted only when their size or the device pixel ratio settles on a new value. As CSS gradients and blurred inset shadows they were redrawn for every frame of a pan or zoom wherever the browser had no GPU to composite with. See [Nothing painted around the map](styling-and-themes.md#nothing-painted-around-the-map).
- **Progressive board mount**: `GameMap` renders the backdrop, provinces, foreground borders, and supply centers on the initial commit, and `GameWorkspace` defers desktop floating sidebars (and `GameMap` defers province labels, order arrows, and units) into a React `startTransition` so cold board mount avoids blocking the main thread on slower CPUs.
- **Style Layer (`style.json`)**: Per-province `unit`, `star`, `coasts`, and `name` placements, `shortName` overrides, `coastTags`, `typography`, board `theme`, and per-power colors/opacities.
- **Openings (`openings.json`, optional)**: Map-specific opening lines read by `utils/openings.ts` (empty array when absent).
- **Looks (`manifest.skins`, optional)**: Alternative art slots and a `theme` / `typography` patch over `style.json`. The loader builds the pack in the player's chosen look (`fetchMapPack(mapId, look)`, `src/map/mapSkins.ts`), so the layers below read it through `useMapPack()` unchanged. See [Map Looks](../features/map-looks.md).

`<MapPackProvider>` wraps `GameWorkspace` in `AppContent.tsx` (with `<GameWorkspaceSkeleton>` as its `fallback`, matching the workspace layout so there is no layout shift), rather than blocking `<App />` in `main.tsx`. Off-board pages (Lobby, Statistics, Map Studio, Profile, Settings, Privacy, Terms) paint immediately without waiting for the map pack; `PowerFlag`, `MiniMap`, `GameBrowserFilters`, `GameBrowserRow`, and `HotSpotsPanel` read `useOptionalMapPack()` / `getAllPowers()` / `getPowerMeta()` with built-in defaults until the pack arrives.
- **Two-round parallel loading (`mapPackLoader.ts`)**: `index.html` preloads `/api/maps/europe_1901` (`<link rel="preload" as="fetch" crossorigin="anonymous">`). Round 1 fetches the manifest (which advertises `layers.flags` alongside `nodes`, `geometry`, `style`, `openings`, and `art`); Round 2 fetches every layer, art asset, and flag in parallel.
- **`useActiveMapSync(viewMode, mapId)`**: Calls `activateMapPack(map_id)` in the background on board, lobby, stats, profile, and new-game views (skipping `studio`, `privacy`, `terms`, and `settings` so Studio never downloads `europe_1901` unprompted).
- **`useMapPackById(mapId)`**: Hydrates additional maps independently via `ensureMapPackLoaded(mapId)` so Lobby `MiniMap` cards and `GameBrowserRow` seat strips render multiple maps simultaneously.
- Vitest suites hydrate `europe_1901` synchronously from disk in `src/test/setup.ts`.

---

## Geometry & Coordinate System

- **ViewBox**: Defined in `manifest.viewBox` (default `0 0 1524 1357` for `europe_1901`), exposed via `useMapPack().viewBoxString`.
- **Provinces & Borders**: SVG boundary paths for all provinces (76 in `europe_1901`: 75 playable + impassable Switzerland, including neutral territories and coastal divisions) loaded from `geometry.json`, paired with `art/background.webp` (baked from `art/background.svg`) and `art/foreground.svg` (or native border/impassable layers when custom art is absent).
- **Anchors & Centroids**: Reconciled `unit`, `star`, `coasts`, and `name` placements loaded from `style.json`, determining unit placement, SC stars, labels, and vector arrow anchors.

---

## Pan & Zoom Engine

The map features smooth multi-modal navigation without a camera library. The camera (`useMapCamera`) and the pointer gestures (`useMapGestures`) live beside the map, and every camera write also moves the floating unit menu.
1. **Drag to pan (mouse, finger or pen)**: The camera lives in a ref, and a `requestAnimationFrame` sync writes it to the camera group's SVG `transform` attribute, so panning never re-renders React:
   ```ts
   cameraGroupRef.current.setAttribute('transform', `translate(${x}, ${y}) scale(${zoom})`)
   ```
   The SVG listens for Pointer Events and has `touch-action: none`, so the browser leaves gestures to the map. A press only becomes a pan after it moves 4px (mouse) or 10px (finger or pen), and only then does the map call `setPointerCapture`: capturing on press would take the `click` away from the unit or province under the pointer. After a drag, `dragMovedRef` stops the release from also counting as a tap.
2. **Pinch zoom**: a second finger turns the gesture into a pinch. The board point under the fingers' midpoint follows them, and the zoom changes by how far they spread (`pinchStep`). Lifting one finger carries on as a pan.
3. **Bounded Panning (`mapCameraHelpers.ts`)**: Prevents dragging or zooming the map endlessly off-screen into an empty void. Panning coordinates `(x, y)` are dynamically clamped to allowable zoom-dependent boundaries via `clampCamera`, keeping the map firmly in view while allowing full inspection of border territories and split coasts without dead-zone drag lag.
4. **Wheel and trackpad** (#506): every wheel event goes through `classifyWheel` (`utils/wheelIntent.ts`, wired by `useMapWheel.ts`). A trackpad pinch (macOS sends it as `ctrlKey` wheel events with deltas of 1 to 5) zooms about the cursor at a rate meant for a trackpad. Without `ctrlKey`, the player's **Scrolling on the map** setting decides (`DisplayPrefs.scrollAction`): `auto` pans on what looks like a trackpad (sideways movement, or small or fractional pixel deltas) and zooms on a mouse notch, `zoom` always zooms, `pan` always pans. Line and page deltas (Firefox) are turned into pixels and count as a mouse. The zoom is not rounded before the "did it change" check, so a pinch's tiny steps add up, and one event is capped at 1.5× so a burst can't jump the camera. Safari reports a pinch as `gesturestart` / `gesturechange` / `gestureend`, which zoom by the change in `scale` (and stop the page from zooming); a ctrl-wheel during that gesture is ignored so only one path acts. The svg's box is cached and kept current by a `ResizeObserver`, not read on every event. The wheel, a pinch and the zoom buttons all go through `zoomAtPoint`, which keeps the board point under an anchor still. Its anchor is in viewBox units, and `elementPointToViewBox` allows for the letterbox that `preserveAspectRatio` leaves around the board. Zoom is clamped between `0.75x` and `3.0x` (`6.0x` on phones).
5. **Imperative Handle (`GameMapHandle`)**: Exposes `scaleZoom`, `resetCamera` and `getZoom` so zoom and fit controls work without SVG re-renders. The controls themselves are drawn by `GameMap` through `map/hud/MapCameraControls.tsx`: `MapCameraBar` on a wide screen (in the corner the player picked in Display Settings, `cameraPosition`, or hidden) and `MapZoomControls` on a phone. `scaleZoom` zooms about the middle of the view, and every press of a button multiplies the zoom by the same factor on a desktop and a phone. At either end of the range (`zoomLimit`) the button that can do no more is dimmed with `aria-disabled`, so it keeps keyboard focus. The buttons and Fit Map ease between cameras when the player's **Smooth zoom** map option is on (`useCameraTween`, see [Map Options](../features/map-options.md)); a smooth zoom reports the zoom once, when it settles, and any wheel, drag or pinch stops it.
6. **Resizing** (`useRehomeOnResize`, #975): once the map's own size settles after a window resize or a rotation, a camera still at home goes home again for the new size. A view the player chose is left alone, and so is the board when a sidebar collapses. On a phone only a new width counts, because the order sheet and the keyboard change the height.
7. **Zoom reports**: `onZoomChange` fires at most once per animation frame, and only when the rounded percentage changes. During a pinch it waits until the fingers lift, because each report re-renders App.
8. **One GPU layer for the board**: the camera group has `will-change: transform`, so Chrome composites it and a pan or zoom moves the painted board instead of repainting it. It also has `text-rendering: geometricPrecision`, which every name inherits.
   - **Safari / WebKit two-tier GPU stage (`useCameraStage.ts`)**: WebKit (macOS Safari and iOS) does not promote inner SVG `<g>` elements to CoreAnimation layers, so mutating `<g transform>` repaints the whole SVG on the CPU every frame. On WebKit (`isWebKitStageBrowser()`), live pan/zoom transforms instead run as CSS `translate3d(...) scale(...)` deltas on a `160% × 160%` (`CAMERA_OVERSCAN = 0.3`) HTML stage wrapping `<svg>` (with a matching expanded `viewBox` via `overscanViewBoxString`, and inline SVG art pinned to the canonical `viewBox` in `StaticLayers.tsx`). At `zoom <= 1` the inner `<g>` stays baked at `DEFAULT_CAMERA` so panning never repaints SVG; at `zoom > 1`, once motion settles (`SETTLE_BAKE_MS`, or if a zoomed drag reaches the overscan margin), `bakeCamera` commits the exact transform into `<g>`, resets the outer stage to identity for native Retina vector sharpness, and updates `ZoomPieceScaleProvider` in one settled pass. Chrome and Firefox keep the direct `<g>` path untouched.
   - **Invariant**: keep `will-change: transform` and `text-rendering: geometricPrecision` on the camera layer, and don't set `text-rendering` on anything inside it. By default Chrome lays SVG text out at its on-screen size, so every frame of a zoom lays out every name again. Chrome then splits the board into extra layers each time the zoom crosses a size, and a phone shows a frame before those layers are painted: the pieces, stars and arrows drawn after the names blink out (#714). `components/map/cameraLayer.test.ts` guards both rules.

### Phone camera (`compact` prop)
App passes `compact` from `useCompactLayout()`. On a phone the map:
- **Starts filling the screen's height**, centered on the player's own units, or in winter on the open home centers when builds are owed (`usePieceGeometry`'s `startPoint`, `getPhoneDefaultCamera`), and never past the side of the board. A portrait screen would otherwise fit the board to its width and leave a thin strip. The camera goes back to this view when the layout turns compact and when the player's power changes.
- **Fit Map shows the whole board** (`getPhoneFitCamera`, the plain `DEFAULT_CAMERA` fit): both sides and the top and bottom in view, letterboxed. It does not return to the fill-height start, which crops the board's sides (#731).
- **Zooms to `6.0x`** (`COMPACT_MAX_ZOOM`), because pieces are only about 27px across at `3.0x`.
- **Shows zoom buttons on the map**: zoom in, zoom out (each by 1.5×) and Fit Map, `IconButton`s (`tone="overlay"`, a `--touch-target` square) in the bottom-right corner (`MapZoomControls.module.css`).
- **Blurs nothing behind the unit popup** (no stylesheet uses `backdrop-filter`; see [No backdrop blur](styling-and-themes.md#no-backdrop-blur)), since blurring what is behind it repaints the board on every pan frame.
- **Docks the unit menus**: the unit popup, the build popup and the coast picker render as one full-width docked bar (`.docked-bar` in `FloatingMenu.module.css`, `data-testid="unit-docked-bar"`) at the bottom of the map, with no drag header and no placement math. The bar's height goes on the map as `--docked-bar-h`, and the zoom buttons ride above it. `onDockedBarChange(visible)` tells App, which lowers the order sheet.
- **Keeps a new selection in view** (`useKeepSelectionInView`): when the selected unit or build slot changes, `keepPointInView` pans (without zooming) just enough for it to sit at least 80px inside the part of the map the bar leaves uncovered. When the docked bar closes, the camera returns to where it was before the automatic pan unless the player manually panned or zoomed in the meantime.
- **Makes pieces finger-sized**: every piece gets a transparent hit circle at least 22px in radius on screen (`compactHitRadius`), capped at half the distance to the nearest other piece (`halfNearestDistances`) so neighbors keep their own targets. Classic and Name as piece get one too, which they don't need on desktop. It is resized once the zoom has been still for 150ms, not on every frame of a pinch. While a unit is selected and a target is being picked, the circles drop back to the piece itself, so the province under the finger always wins (#973).
- **Says "Tap"** instead of "Click" in its hints.

The wide layout keeps the `3.0x` ceiling, puts zoom and fit buttons in `MapCameraBar` (a corner of the map, `cameraPosition`), floats its popups and keeps the styles' own hit areas. Its start is described below.

### Map under the sidebars

On a wide screen the map element fills the whole workspace and both sidebars float over its edges (`position: absolute` on `.tools-sidebar`, `.macro-sidebar` and `.map-viewport-container`). Collapsing a sidebar therefore never resizes the map, and the camera is never touched: every province stays on the same screen pixel.

- **Insets.** The workspace stylesheet sets `--map-inset-left` / `--map-inset-right` to the sidebar or rail width (0 on a phone). Script reads them through `readMapInsets`; CSS overlays use them directly. The map's frame hugs the uncovered strip.
- **Home view.** `getWideHomeCamera` (`utils/mapCameraHelpers.ts`) frames the board in the strip between the sidebars exactly as `DEFAULT_CAMERA` framed it in a map element that narrow. The camera goes there when the map opens and on Fit, using the sidebars open at that moment. With no insets it is `DEFAULT_CAMERA`. Because the element is wider than the strip, the zoom figure reads lower than before for the same view (about 90% at 1440×900).
- **Limits.** `WIDE_CAMERA_OPTIONS` lowers the zoom floor to `0.5` and widens the sideways pan margin, so a board edge can be brought out from under an open sidebar.
- **Zoom buttons** zoom about the middle of the strip, not the middle of the element. The floating unit menu is kept inside the strip (`useUnitMenuPlacement`).

Trackpads can't be driven from E2E either: `utils/wheelIntent.test.ts` and `useMapCamera.test.ts` cover pinch, two-finger scroll and Safari gestures with synthetic events. The browser pane sends mouse events. The E2E phone tests turn on Playwright's touch emulation, so its taps arrive as touch, but neither can drag or pinch: those have unit tests (`mapCameraHelpers.test.ts`, `map/hooks/useMapCamera.test.ts`, `map/hooks/useMapGestures.test.ts`, `sheetHelpers.test.ts`) and need a real phone to check by hand.

---

## SVG Rendering Layers

The map is rendered as a layered SVG pipeline decomposed into memoized subcomponents under `src/components/map/`:

Drawn bottom to top inside the camera group (`<svg viewBox=manifest.viewBox>`), with the HUD outside the SVG:

```mermaid
flowchart BT
    L1["1 · StaticDefsLayer (StaticLayers.tsx)<br/>shadows, glow filters, arrow markers"]
    L2["2 · StaticBackgroundLayer<br/>background art or the painted land with its close-ups, or a plain seaFill with native borders"]
    L2b["2B · TerritoryWashLayer<br/>each owner's color along its frontier, if the look has a wash"]
    L3["3 · ProvincesLayer · ProvincePolygon · targetHighlight<br/>owner tints and hatching · green move targets · dashed convoy targets · amber hover / warnings / winter homes"]
    L3b["3B · overlay texture, then foreground art and LandBordersLayer<br/>(StaticForegroundLayer, never hit by the pointer)"]
    L4["4 · MapNamesLayer<br/>province names (full or codes) · coast tags"]
    L5["5 · SupplyCentersLayer<br/>stars placed by the active PieceStyleSpec"]
    L6["6 · OrderArrowsLayer (layers/orders/)<br/>MoveArrow · SupportVector · ConvoyChain from useOrderOverlay"]
    L7["7 · simulation outcomes on the same arrows<br/>green landings · ✕ BOUNCED · CUT · DISLODGED!"]
    L8["8 · UnitsLayer · BuildTokensLayer<br/>MapPiece per unit · lift on select/hover · OWN_RIM · rings for state"]
    L8b["8B · OrderOutcomeLabelsLayer (past turns only)<br/>✕ 1 vs 2 · CUT · a failed move's +N, placed clear of pieces and each other"]
    L9["9 · map/hud (HTML over the SVG)<br/>unit menu · build menu · coast picker · zoom controls · map-top-overlays (SuggestionPill)"]
    L1 --> L2 --> L2b --> L3 --> L3b --> L4 --> L5 --> L6 --> L7 --> L8 --> L8b --> L9
```

Details per layer:

- **Painted land (2)**: in a look with `theme.landPaint`, the background is one picture of the sea and everybody's land, painted by `useLandPaint` when land changes hands or the season's snow does, with `useCloseUps`' sharper squares over it when zoomed in. A new picture fades in over the old one (`FadingPicture`). The provinces above it are then clear. See [Painted land](../features/map-looks.md#painted-land).
- **Territory wash (2B)**: only in a look with `theme.territoryWash`. It sits under the province fills, so move targets, highlights and past-turn stripes cover it, and it never takes the pointer. Borders between one power's own provinces get no wash.
- **Province fills (3)**: semi-transparent fills by owner, with a power's hatching (`pattern`, `PowerHatchPatternDefs.tsx`) over its plain tint only. Solid green for direct moves, active convoy chains and legal support targets: the lit province is the whole target, nothing is drawn on top of it, and clicking anywhere in it picks it. Dashed ocean-blue for potential convoy destinations; a convoy that needs another power's fleet (not in `own_fleet_convoys`) gets a dashed outline only. No convoy destination is lit while Hold is the unit's chosen order. Amber/gold for sidebar hover, validation warnings and vacant Winter home centers.
- **Names (4)**: land, coast and sea names from the province table (codes when the player chose abbreviations; see [Territory Names](../features/territory-names.md)) and the shared `coastTags`, with a parchment halo.
- **Supply centers (5)**: position and size follow the active `PieceStyleSpec` and the player's Unit size slider (`baseSize * pieceScale`) in the canonical `star` slot.
- **Orders (6)**: curves from `curveGeometry.ts` (`computeQuadraticCurve`, `computeArrow`). `ConvoyChain` is a dashed blue line army → fleet → shore with a dashed ring on the fleet. `SupportVector` is a dashed teal line to the supported unit, or to the middle of the move it supports (`moveMidpointsByOrigin`, or a projected dashed move arrow with `+N` when the supported move isn't visible, such as a foreign unit's); a support to hold rings the unit. `MoveArrow` is a curve in the power's color (convoyed moves dashed, retreats orange and dashed), badged `+N` per valid support (its width never changes with support), red or amber for issues. When simulation or past-turn resolutions are active, `+N` support badges count only uncut, non-dislodged, non-void supports while failed support lines remain drawn as cut/faded. Each arrow draws its own head, filled and haloed like its shaft, and the shaft stops inside the head. Holds have no arrow: the units layer rings a unit whose player chose Hold, and an unordered (default) hold is not marked.
- **Outcomes (7)**: drawn while the preview is on: green arrows and a ghost piece where a move lands, "✕ BOUNCED" on a failed move, "CUT" on a cut support (crimson for cut/dislodged, faded slate for void), "DISLODGED!" on dislodged units. On a past turn the arrows leave their tags and `+N` badges to layer 8B.
- **Past-turn outcome labels (8B)**: `OrderOutcomeLabelsLayer` draws a past turn's outcome labels over the pieces, so a short move's label is never hidden under the piece next to it. `orders/outcomeLabels.ts` decides which orders get one: a bounced move reads "✕ 1 vs 2" (its `attack_strength` against the strongest opposition, worked out by `utils/battleStrength.ts` while ignoring `no_convoy` and rejected/illegal moves, or plain "✕ BOUNCED" when the numbers don't explain the bounce), a failed convoy move reads "NO CONVOY", a cut support reads "CUT", a void support reads "VOID", and any other move that failed without bouncing keeps its `+N`. A successful move has no `+N` badge; its arrow's width already shows its supports. `1901` paper slips fit their text using lining numerals. `utils/outcomeLabelPlacement.ts` puts each label at its order's midpoint, or the nearest spot across or along the order that covers no piece (`pieceFootprint`, from the `PieceFrame`), no DISLODGED! banner and no other label, with a thin leader line back to the order when it has to move far. Labels are placed in a fixed order, so a turn always lays out the same way. Hovering a label (or tapping it on a phone) brings it to the front.
- **Units (8)**: pieces drawn by `MapPiece` in the active style and mark, placed by `hooks/usePieceGeometry.ts`. Dislodged units step aside with an orange ring (or broken red frame and crack in `1901`) and a DISLODGED! banner, which turns into ✕ DISBAND only once the player picks Disband (`isChosenDisband`); the server's default disband is not shown as a choice, except on a past turn (including automatic winter disbands whose stored order is still `HOLD` and only `resolution.order_type` is `DISBAND`). On a past Movement turn, units dislodged by `resolution.dislodged` also step aside and wear the dislodged state so the winner's landing piece is visible behind them. Explicit hold rings are drawn only during the Movement phase. Any non-moving unit (`HOLD`, `SUPPORT`, `CONVOY`, or no order) displays its hold-support `+N` badge when supported. Winter build slots show the piece being built with a BUILD tag, or "+ BUILD HERE" while waived. The player's own pieces wear a gold rim (`OWN_RIM`). Selection and hover lift the piece (`pieces/PieceLift.tsx`: 1.25× with a drop shadow and gold rim, drawn last, or 1.1× with a pale gold rim on hover), and rings that hug a piece grow with it. On a phone, tap targets grow to a finger's width (`hooks/useTouchHitRadius.ts`).

---

## Style Options for Map Looks

A pack's art and `style.json` can ask for a period look without any code of its own. Every option is optional, and a pack that sets none (Europe's Classic) draws exactly as before. A map look (`manifest.skins`) sets them through the same `theme`, `typography` and `art` keys; hatching is the map's own (`powers`).

| Option | Where | What the renderer does |
| :--- | :--- | :--- |
| Country tones | `theme.countryTones` (`land`, `edge` and `arrow`, each `{ lightness, keep, chroma }`) | How light and how colorful each country's one `color` is drawn on its land, along its border and in its move arrows, in the same hue. See [One color for each country](../features/map-looks.md#one-color-for-each-country). |
| Overlay texture | `manifest.layers.art.overlay` | Drawn over the province fills and under `foreground` (`StaticForegroundLayer`), with `pointer-events: none`. A full-board RGBA `overlay` forces per-frame software compositing in Firefox without a GPU (−30% to −35% FPS), so `europe_1901`'s Lamplit bakes grain into `background.webp` instead and `map_validator.py` warns (`OVERLAY_ART_PERF`) when `overlay` is set. |
| Hatching | `powers.<P>.pattern` (`{ angle, spacing, width, color?, opacity }`, map units) | One `<pattern>` per power (`PowerHatchPatternDefs`), laid by `ProvincePolygon` over the power's plain tint. Highlights, target lighting and past-turn stripes replace it. `color` defaults to the power's `color`. Note: rotated SVG `<pattern>` fills add CPU rasterization cost in Chrome without a GPU. |
| Territory wash | `theme.territoryWash` (`{ width, opacity }`, map units) and `theme.countryTones.edge` | `TerritoryWashLayer` paints each power's color strongest along the edge of its land and fading inward over `width`. `territoryWash.ts` bakes it into one canvas image (a canvas shadow cast inward, so no live SVG filter) and repaints only when land changes hands, so panning and zooming just move an image. Without an `edge` tone the wash is the land's own color. The lobby's mini maps draw the plain tint only. |
| Painted land | `theme.landPaint` (`washWidth`, `washOpacity`, `nameInk`, `nameOpacity`, `grooveInk`, `grooveOpacity`, `snowInk`, `snowOpacity`; an ink left out leaves out what it draws), `theme.countryTones` and the `light` art; `snowSpring`, `snowFall` and `snowWinter` art, `light.tileSize` for close-ups | The land as one picture, in place of tints and wash. See [Painted land](../features/map-looks.md#painted-land). |
| Border inks | `borders` art and `theme.landBorders` (`inside`, `unowned` and one to three strokes in `front`, each `{ color, width }`; all three are needed) | `LandBordersLayer` inks each border by who holds its two sides. |
| Highlights | `theme.highlights` (`move`, `moveSea` and `convoy`, each `{ color, opacity, hoverColor?, hoverOpacity, line, lineWidth? }`; `farConvoy`, `{ color, width }`; `seaHover`, `seaHoverOpacity`) | The inks of where the selected unit can go, tuned to the look's land. Always a green, a blue and a dashed blue outline, which mean the same in every look. |
| Supply centers | `theme.supplyPin` (`rim`, `rimShade`, `emptyFace`, `emptyStar`, `star`, all needed) | Pins in place of stars. |
| Name font | `typography.<TYPE>.fontFamily`, `sizeScale`, `letterSpacing`, `supplyCenter`, `curved` | `MapNamesLayer` sets that type's names in it (a CSS font-family list). The `COAST` font also sets the coast tags ("NC", "SC"). `supplyCenter` sets supply centers' names apart; `curved` bends a name by its placement's `bend` and `bendSpacing`. |
| Name ink | `typography.<TYPE>.color`, `haloColor`, `haloWidth` | The names' fill and, where the type has a halo, the halo behind them and how wide it is, set inline over the module's black ink and paper halo, so a dark look can have pale names. The `COAST` color also inks the coast tags, whose own SVG sets its ink inline: the tags' group carries `data-ink` / `data-font` and custom properties, and only then does the module override them. |
| Arrow style | `theme.arrows` (`widthScale`, `wobble`, `halo`, `opacity`, `supportDasharray`) and `theme.countryTones.arrow` | Read by `useArrowStyle` (`layers/orders/arrowStyle.ts`) in every move, support and convoy line. `wobble` is baked into the path (`utils/handDrawn.ts`: the curve is sampled and nudged sideways by noise seeded with the unit id, ends pinned), so it costs nothing at draw time and an order wobbles the same way every render. Without `halo` the pale outline goes, but the yellow one marking a focused past-turn order stays. Error, warning, retreat and outcome colors never change. |

- Measure a look's cost the way the coastline split was measured: renderer CPU in Firefox (WebRender's CPU rasterizer) and Chrome without a GPU over a scripted zoom and drag, against Classic. Wide strokes, many-node glyphs (a "distressed" font) and translucent outlines cost the most; one large image costs little.
- **Invariant (Art slots)**: Author pack and look art as SVG using canonical filenames (`background.{svg,webp}`, `foreground.svg`). Ship the static `background` under province fills as a built 2× WebP image (`kind: "image"`, with blurs and grain baked in via `scripts/map_cli.py bake-art` / `scripts/build_map_looks.py`), keep `foreground` borders and coastlines as filter-free live SVG (`kind: "svg"` through `splitLongStrokes`, validated by `map_validator.py`), and avoid full-board `overlay` layers.
- **Invariant (No live filters)**: Textures, blurs, and shadows are baked into `background.webp` or paths, never drawn with live SVG filters (`<filter>`, `feGaussianBlur`, `feTurbulence`, `feDisplacementMap`), which force per-frame CPU rasterization and are rejected by `map_validator.py` (`LIVE_SVG_FILTER`); long outlines are split for the same reason (see [Map Pack Resource Loading](#map-pack-resource-loading-srcmap)).

---

## Mini Map (`components/lobby/MiniMap.tsx`)

The homepage draws a small, static picture of a game from the `board` on its summary (`ownership` and unit positions, sent only by `GET /api/games/mine`), hydrated per row/card by `useMapPackById(game.map_id)`. It is not `GameMap`: nothing on it can be clicked, it has no camera, and it ignores the player's piece style and marks.

- It draws the sea provinces (`type === 'SEA'`) first, in the board's sea wash with a border line, so the sea territories show. Land goes on top, each in `style.theme.parchment` or in its owner's `fillColor` washed over parchment, the way the board tints the land a power holds. The server has already applied the board's home-territory rule to `board.ownership` (`displayed_owners`), so unclaimed home land that is not a supply center, such as Burgundy at the start, is colored for its home power here just as `ProvincesLayer` colors it from `home_power`. Every client copy of that rule goes through `utils/displayedOwner.ts`, which skips the countries a match leaves out (#750).
- Land nobody can enter (Iceland, Ireland, Switzerland, Cyprus and the small islands) is not neutral land a player could move into, so it gets its own flat stone color instead of parchment. `geometry.json` stores those shapes in `impassableShapes`, and `ImpassableLand.tsx` draws them in place of impassable provinces (`type === 'IMPASSABLE'`). The hero passes `stripedLand` to lay the board's faint stripes over them; thumbnails keep the flat color, where stripes would only blur.
- Units are plain marks at the `compact` layout's unit points, which keep every unit inside its own province: a circle for an army and the classic token's pentagon for a fleet, in the power's color, with no letter or icon. The viewer's own units get a gold ring. Borders are one screen pixel wide at any size (`vector-effect: non-scaling-stroke`), so the thumbnails show them too. Thumbnails pass `showUnits={false}`.
- With no `board` (a game saved before the field existed and not loaded since) it draws the bare map, and the hero says the map appears once the game has been opened.

## Piece Styles & Layouts

Each player chooses how pieces look from the display settings menu in the top bar. This changes only what that player sees, so `pieceStyle` and `unitMark` are plain props on `GameMap`, and neither touches game state or the server. See [State Management](state-management.md#display-preferences-usedisplayprefs).

**Unit size and zoom damping.** Every piece style—theme pieces included—shares one `baseSize` (`0.65`) multiplied by the player's `unitSize` slider (75–200%, defaulting to 155%, which matches the original full-size token) and a damped zoom factor (`1` at or below 100% zoom, `zoom^-0.35` above, via `computeDampedZoomScale`). `GameWorkspace` wraps `GameMap` in `ZoomPieceScaleProvider` (`components/pieces/ZoomPieceScaleProvider.tsx`), which receives settled zoom updates from `useMapCamera` (clamped at 100% so zooming out triggers no re-renders) and provides `ZoomScaleContext` and `PieceScaleContext` (`components/pieces/pieceScale.ts`). Every place that draws a piece or something fitted to one (unit and build tokens, supply-center stars, admin ownership marks) uses `pieceTransform` or scales by `baseSize * pieceScale`, so tokens, stars, rings, badges and banners scale together. Orders scale as whole layers: `useScaledOrders` wraps the order arrows and past-turn outcome labels in a scale combining a third of the player's unit-size change with the full zoom factor, and divides their board points by it, so lines, arrowheads, dashes and badges damp on zoom-in while orders still start at the edge of a piece. Rings and ghosts fitted to a piece keep the full scaled unit size (`ctx.pieceFit`). The geometry that is worked out in board units scales too: the arrow inset (`baseSize * pieceScale`), the dislodged offset and a phone's tap radius. Province names and layout slots do not change, so large pieces can cover neighboring ones.

Marks show whether a piece is an army or a fleet: `icons` (crossed swords and a ship), `vehicles` (a tank and a warship), or `letters` (`A` and `F`). Tokens also tell the two apart by shape: a circle for armies and a pentagon for fleets.

![The army and fleet marks on pieces](images/display-settings-unit-marks.jpg)

**Canonical Layout (`style.json` / `src/map/buildMapLayout.ts`) & Style Specs (`components/pieces/pieceStyleSpec.ts`)**: All pieces (`compact` in the Default theme, plus `kriegsspiel` and `bubble` theme pieces) share one canonical layout built from the Map Pack's `style.json` and `geometry.json`. Tight provinces such as Liverpool can't hold a token and a name at full size, so their tokens move and their names shrink, with a floor of 12 units. The British provinces all share Yorkshire's 12, and every sea name but Helgoland Bight (8.4), Skagerrak (9.2) and the Gulf of Bothnia (8.8) shares the Eastern Mediterranean's 10.8. A name must sit inside its province, except Denmark's, which runs from Jutland across the islands. Each style's differences—body (`disc`, `block`, or `bubble`), shared `baseSize` (`0.65`), and `markers`—live declaratively in `PIECE_STYLE_SPECS`, keeping layout decoupled from piece rendering so custom maps only define one layout table. `src/map/mapLayoutFit.test.ts` checks every canonical placement against the province outlines, so values in `style.json` can be edited by hand and the test reports any province that stops fitting. Every land, coast and sea province has a name placement (center, angle, size, and for seas a letter spacing and an optional two-line `wrap`); impassable terrain has none. `MapNamesLayer` draws all of them the same way, and `style.typography` keys the typeface off the province type. Its optional `abbreviationSize` / `abbreviationSpacing` set every abbreviation of that type at one size when abbreviations are on (seas use the North Sea's), in place of the placement's own size. A placement's optional `abbreviationOffset` ([dx, dy] in map units) and `abbreviationAngle` move or turn only the code, for one that sits better apart from the full name (Albania's, Constantinople's).

**Drawing.** `MapPiece` is the only place piece bodies are drawn: units, simulation ghosts, winter builds and the previews in the settings menu all use it, so every style looks the same everywhere. `getPieceFrame` supplies a shared frame derived from `baseSize` that sets ring sizes, badge offsets, banner positions, the step-aside offset for a dislodged unit, and an invisible hit area that keeps pieces easy to click. Rings follow each piece's real shape: a circle around a disc or bubble, or a Kriegsspiel block's own shape (`PieceOutline` takes the unit type for that). The point lookups read the active layout, so arrows, support lines, convoy paths and the floating unit menu all follow the pieces.

Province labels keep their style-defined anchors, angles and font sizes. Above 100% zoom, the label text counter-scales in map units by `zoom^-0.4` so its size grows more slowly on screen than the board.

![Classic beside Star seat with every province occupied](images/display-settings-before-after.jpg)

Because every style now binds onto the single canonical placement in `style.json` / `geometry.json` (`buildMapLayout.ts`), switching styles (and moving Clydeside's `unit` point ashore for `europe_1901`) no longer shifts province names or separate supply center stars.

---

## Theme Pieces & Markers

The 1901 and Frutiger Aero themes bring pieces of their own, which the map draws whatever piece style the player picked. They carry the theme's marks below, or the player's `themeUnitMark` when they pick one. Only the Default theme uses the player's piece style, and Display Settings shows the theme's pieces in its place (see [Interface Themes](../features/themes.md)).

| Theme | Piece (`BoardPieceStyle`) | Army | Fleet | Markers |
| :--- | :--- | :--- | :--- | :--- |
| 1901 | `kriegsspiel`: a solid painted wooden block (`BlockPiece`), square-ish for an army, bow-ended for a fleet | Field gun inked in ivory | Dreadnought inked in ivory | `inkBrass` |
| Frutiger Aero | `bubble`: a clear soap bubble with a rainbow film (`BubblePiece`), the power's color inside | Palm tree on its island | Bottlenose dolphin; the bubble trails two small bubbles | `glass` |

```mermaid
flowchart LR
  P["DisplayPrefs<br/>theme, pieceStyle, unitMark, themeUnitMark"] --> B["boardPieces()<br/>utils/themePieces.ts"]
  B -->|"pieceStyle, unitMark"| M["GameMap / MacroSidebar"]
  M --> S["PIECE_STYLE_SPECS[style]<br/>.markers"]
  S --> U["UnitToken → UNIT_MARKERS<br/>(rings, badges, banners)"]
  S --> O["MoveArrow / SupportVector / ConvoyChain<br/>(themedArrows.tsx)"]
  M --> F["MapPiece → BlockPiece / BubblePiece<br/>frame from getPieceFrame"]
```

- **Bodies.** `MapPiece` dispatches on `spec.body` (`block`, `bubble`, or `disc`). A theme body draws its theme's marks (`pieces/themeMarks.tsx`) when the mark is its own, and otherwise the player's through `UnitMarkGlyph` with an `ink` (ivory on a block, the power's color in a bubble); `UnitMarkGlyph` can also draw a theme's marks in white on any other body. Icons outside the map (`UnitTypeIcon`, the history list) take their body from `ThemePieceContext` (`pieces/themePieceContext.ts`, provided around the game screen by `AppContent`), so an icon with the player's marks still sits on the theme's piece, as on the board.
- **Frames.** A block's frame carries its `block` scale, so `PieceOutline` and `PieceHoldOutline` follow the block's own shape (a rectangle, or the fleet's block with its bow). The shape is in `pieces/blockShape.ts`: a painted face, and `BLOCK_DEPTH` of the side under it. `SolidBlock` draws it, for a unit and for an open build slot in bare walnut. A bubble's frame is a circle like a token's.
- **Markers.** `UnitToken` takes its rings, badges and banners from `UNIT_MARKERS[spec.markers]` (`map/layers/units/markers/`). `standard` is the map's own set. `inkBrass` (1901): a hold is a double gold frame, a dislodged block gets a broken hand-inked red frame and a crack, a disbanding one an X, their tag is a torn scorched paper slip, supports a brass coin, trouble a drop of red wax, a convoy a dotted ivory ring. `glass` (Aero): a hold is a ring of glass beads, a dislodged bubble an orange glass ring, a disbanding one pops (a dashed red ring, burst lines, the bubble faded), badges and banners are glossy, a convoy a ring of white beads.
- **Arrows.** Every order line in a theme starts and stops at a piece's edge, never under a piece or an arrow: a move starts just off its piece (`arrowScale`), a support leaves from the supporter's edge and stops at the edge of the piece it holds or beside the move it backs (supports are drawn before moves), and a convoy breaks at the fleet. Aero draws a move as a glass tube from a glass bead on the bubble's edge, with a solid head drawn last so nothing shows through it; a support for a move nobody ordered is a faint dashed tube; supports and convoys are chains of small bubbles (sky blue for a convoy). 1901 keeps the Lamplit arrows and draws a convoy as a dotted ivory line, like the fleet's ring. Support counts use each set's hold badge, and Bounced and Cut use its `Tag` (a paper slip, a glossy pill).
- The light on a block, its side and its brass band, and the bubble's glass and rainbow film, are gradients (`pieces/pieceGradients.tsx`). Each piece defines its own under an id from `useId`, never one shared from the map's `<defs>`: order-panel icons are separate SVGs, and a gradient defined in another SVG stops drawing when that SVG is hidden. Gradients cost nothing while zooming; theme pieces use no filters.

---

## Hover

Hovering a province brightens a reachable one, and hovering a unit lifts it and highlights its sidebar card. These use `onPointerEnter`/`onPointerLeave` and ignore `pointerType === 'touch'`, because a tap would otherwise leave the hover on until the next tap. On touch, selecting a unit shows the same information.

---

## Map Overlay

`GameMap` renders its `overlay` prop inside `.map-top-overlays` (`data-testid="map-top-overlays"`), outside the SVG, so panning and zooming do not move it and it does not trigger map gestures. Today the only overlay is `SuggestionPill` (a received suggestion or an opening on show, from `GameWorkspace`). On wide viewports `.map-top-overlays` uses `display: contents`, so an overlay keeps its own position (top-center). The turn clock is no longer over the map: it is `TopBarTurnClock` in the top bar. On compact phones `.map-top-overlays` becomes a flex column at the top of the map so multiple active overlays stack cleanly with 8px gaps without colliding. Toasts are centered at the bottom of the window to keep clear of it.

---

## Past Turns (`historyView`)

With `historyView` set, `App.tsx` feeds the map a `TurnRecord` from the turn selector instead of the live state: its units, orders, ownership, phase, builds and retreats, and its `resolution` as the `simulationResult`, with `showSimulationOverlay` on.

- `isUnitOrderVisible` draws every power's orders, or only those matching `historyPowers` (Nations) and `historyActions` (Movement or Adjustment action types), instead of only the player's own.
- `canEditAnyPower` is false and `controlPower` is `null`, so no unit, build slot or province click selects anything. App also passes no-op handlers and no selection.
- In an Adjustments phase the build tokens are the builds that were ordered (`adjustmentOrdersFor`, filtered by `historyPowers` and `historyActions`), for every power. Waived slots are not drawn.
- Orders that failed (`succeeded` false — moves, supports, and convoys) are drawn at `FAILED_OPACITY` (0.45) unless focused, so what happened stands out. Their outcome labels stay fully opaque (layer 8B). Live, sandbox and simulation arrows are unchanged.
- Territories that changed hands between `ownership` and `simulationResult.new_ownership` (respecting `historyPowers` when filtered) are shaded with alternating 45° diagonal SVG `<pattern>` stripes in the previous and next owners' colors (with a neutral parchment band when changing to/from Neutral), unless overridden by a hover/pin yellow highlight.

## Move Suggestions (`suggestion`)

A move suggestion from press takes the map the way a past turn does. `GameWorkspace` passes the suggestion's orders as `orders` (with a plain hold for every other unit) and a `suggestion` prop, `{ editablePowers, unitIds }`:

- `isUnitOrderVisible` is true only for the units in `unitIds`, whoever owns them, so the map draws the suggestion and nothing of the player's real orders.
- While one is being written, `editablePowers` are the player and the thread's other members. `useMapSelection` returns `canControl(unit)`, which the click state machine and `UnitToken` use to decide what can be picked up: any unit in the sandbox or Direct-Edit, a unit of `editablePowers` here, and otherwise only the player's own. Each order goes to `onUpdateOrder`, which stages it in `suggestionStore` instead of sending it.
- A received one is read-only: `historyView` is set, `editablePowers` is null, and there are no issues or simulation overlay.
- The `SuggestionPill` goes into the `overlay`.

---

## Floating Unit Menu
The menus over the map (the selected unit's menu, the winter build menu, the coast picker, the camera controls and the suggestion pill) live in `components/map/hud/`. Their placement is computed separately: a floating position beside the unit (kept clear of the provinces it can reach, inside the strip between the sidebars, and moved with the camera), a draggable header, and on a phone the docked bar. The coast picker takes the unit menu's place while it is open, on a desktop as on a phone. A unit picked on the sidebar gets no floating menu (its card has the controls), though its reachable provinces stay lit; picking it on the map shows the menu. Every order the menus send is built by the shared order builders, so map, menus and sidebar send the same shape for the same order.

- **Highlighted Button**: `getActiveOrderButton` lights exactly one of Move, Hold, Support, or Convoy. The menu opens on Move, or on Hold if the unit has an explicit `HOLD` order. Pressing Move, Support, or Convoy takes the highlight from a saved Hold. The saved order itself stays until a new one replaces it.
- **Dragging**: Press and hold the menu header, then drag. The header captures the pointer, so the drag follows the cursor over the menu and outside the map, and it ends on release. Buttons in the header do not start a drag.

---

## Click-to-Order Interaction Modes

The click state machine (`useMapInteraction`) holds the interaction mode (`MOVE`, `SUPPORT_PICK_UNIT`, `SUPPORT_PICK_TARGET`, `CONVOY_PICK_ARMY`, `CONVOY_PICK_TARGET`), the unit a support or convoy is for, the coast choice, and the unit and province click handlers; the menu buttons switch its mode. What is selected, whether the player may command it, and where it can go come from `useMapSelection`. Orders go through the shared order builders.

A player can only control their own units, and other powers' units are marked `data-locked="true"`. Every control check goes through `canEditAnyPower`, which is true in Hypothetical Mode (`sandboxMode`), in a solo or saved sandbox (`commandAllPowers`, since its sidebar lists every power), and for a host with Direct-Edit on (`directEditActive`). That also decides whose orders and diagnostics are drawn.

The map supports direct board-level order entry across all phases:

### 1. Movement Phase
1. **Select Unit**: Clicking an army or fleet sets `selectedUnitId` and lights its valid move destinations in green.
2. **Click Destination (Move)**: Clicking any valid adjacent province immediately dispatches a `MOVE` order. If the destination has split coasts (e.g. `STP`), a coast-selection popup appears.
   - **A unit standing in a target**: its token sits on the lit province, so clicking the token counts as clicking that province.
     - **A foreign unit:** the click attacks it.
     - **One of the player's own units in a lit target** (in direct reach or by convoy): the click moves there too, as in `A BER - KIE` with the fleet still in Kiel.
     - **To select that unit instead,** let go of the selected one first (click it again, Escape or ×) or use its card.
     - **The player's own unit outside the lit targets:** the click still switches the selection to it.
3. **Support Mode**:
   - Step 1: Select supporting unit and click **Support**.
   - Step 2: Click the friendly or foreign unit to be supported.
   - Step 3: Click the target destination province.
4. **Convoy Mode**:
   - Click a fleet in a sea zone.
   - Click the coastal Army to be transported.
   - Click the destination coastal territory.

### 2. Retreat Phase
- Dislodged units are rendered with an offset position and pulsating amber badge.
- Clicking a dislodged unit lights its valid retreat destinations (`getValidRetreatDestinations`, from the game's `retreats` and the unit's `unit_options`, which in Retreats are the adjudicator's retreat options).
- Clicking an eligible destination province immediately dispatches a `RETREAT` order; clicking the unit's action card disbands it. **Retreat** in the unit menu lights when pressed and asks for a green province; **Disband** looks like any other button until it is chosen.

### 3. Winter Adjustments Phase
- Vacant home supply centers show a build slot when builds are available. In `1901` it is a bare walnut block with an ivory plus (`WalnutSlot`), the shape of the army block that may replace it; its `+ BUILD HERE` slip shows only while it is hovered or selected (`quietEmptySlots`), drawn above every slot. The other themes ring the slot and always label it.
- Clicking a home center opens a unit recruitment badge (`BUILD A` or `BUILD F`, with coast pickers for `STP`).
- A center waived on purpose loses its green fill and reads `WAIVED` instead of `+ BUILD HERE`; it can still be clicked to build after all. In `1901` its walnut block fades and loses the plus.
- If in a deficit, clicking existing units marks them for `DISBAND`.
