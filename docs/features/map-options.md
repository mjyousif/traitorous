# Map Options (Smooth Zoom)

Each player can change how their own map behaves from a small **Map options** panel beside the zoom controls. The first option is **Smooth zoom** (#678): the zoom buttons and Fit Map ease the map between zoom levels instead of jumping. More map options (such as the colour scheme, #677) join the same panel.

## Contents

- [User-facing behavior](#user-facing-behavior)
- [How smooth zoom works](#how-smooth-zoom-works)
- [Where the choice lives](#where-the-choice-lives)
- [Invariants](#invariants)
- [Related docs](#related-docs)

---

## User-facing behavior

- On a wide screen the camera bar (`MapCameraBar`) has a **Map options** button (sliders icon) under **Fit Map**. It opens a small panel beside the bar, toward the map, from whichever corner the bar sits in. The panel closes on `Escape` or a click outside it.
- The same options are the **Map** group of **Display Settings → Interface**, which is the only place to reach them on a phone or when the zoom controls are hidden.
- **Smooth zoom** is on by default. With it on, `+`, `-`, Fit Map and a phone's zoom buttons ease the map over about a fifth of a second. With it off, they jump, as before.
- **Unit zoom scaling** (#842) controls how pieces, supply stars, order lines, arrowheads, and outcome banners scale as the camera zooms: **Map** (constant size on the map, default), **Damped** (constant on the map when zoomed out, `zoom^-0.35` when zoomed in), or **Screen** (constant pixel size on screen, `1 / zoom`). It is available both in **Map options** / **Display Settings** and via the quick pill at the top-center of the map.
- While the system asks for reduced motion (`prefers-reduced-motion: reduce`) the buttons always jump, whatever the setting.
- The mouse wheel and a pinch already move continuously and are not affected.

---

## How smooth zoom works

```mermaid
flowchart LR
  Btn["Zoom button / Fit Map"] --> Move["useMapCamera.moveCamera(target)"]
  Move -->|smooth zoom on and no reduced motion| Tween["useCameraTween.animateTo"]
  Move -->|otherwise| Jump["write camera, sync DOM, report zoom"]
  Tween -->|each animation frame| Frame["tweenCamera(from, target, eased t)"]
  Frame --> DOM["camera group transform"]
  Tween -->|last frame or interrupted| Report["report zoom once"]
```

- `utils/cameraTween.ts` holds the maths. Between two cameras with different zooms exactly one board point is drawn at the same screen point in both; `tweenCamera` keeps that point still while the zoom changes by an even factor per step, so the zoom has no sideways drift and still ends exactly on the target, even when the target was pulled back inside the map's bounds. Equal zooms are a straight pan.
- `components/map/hooks/useCameraTween.ts` writes one camera per animation frame, timed by the frames' own clock, and reports the zoom figure once when it settles, so App re-renders once per click rather than once per frame.
- Repeated clicks add up from where the zoom is headed (`targetRef`), not from the in-between camera, so three quick `+` clicks zoom as far as three slow ones.
- The player's own gesture always wins: the wheel cancels the animation, and anything else that writes the camera (a drag, a pinch, keeping a selected unit in view on a phone) puts a new camera object in the ref, which the next frame notices and stops.
- Opening the map, entering or leaving the phone layout, and switching powers on a phone still move the camera home at once.

---

## Where the choice lives

- The choices (`smoothZoom` and `unitZoomScale`) are display preferences, saved like every other one: in this browser only (see [Display Preferences](../frontend/state-management.md#display-preferences-usedisplayprefs)). They never reach the game state or the backend.
- App turns the player's preferences into `MapOptionsContext` (`components/map/mapOptions.ts`, provided by `AppContent` around the game workspace), which the camera (`useMapCamera`) and the camera bar read without props through every layer between. `MapOptionsFields` draws the list once for both the panel and Display Settings.

---

## Invariants

- A map option changes only what one player sees: it is a display preference, sanitized when read back (`sanitizeDisplayPrefs`), and never part of `GameState`.
- Only the buttons ease. Anything continuous (wheel, drag, pinch) writes the camera directly and stops an animation under way.
- A smooth zoom reports the zoom figure once, when it settles.
- Reduced motion always wins over the setting.
- A new map option goes in `MapOptionPrefs` and `MapOptionsFields`, so the panel and Display Settings stay the same list.

---

## Related docs

- [Map Renderer](../frontend/map-renderer.md): the camera, pan and zoom.
- [Sidebar & Controls](../frontend/sidebar-and-controls.md): the camera bar and Display Settings.
- [State Management](../frontend/state-management.md#display-preferences-usedisplayprefs): how display preferences are saved.
