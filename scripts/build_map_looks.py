"""Bake the background and look art of europe_1901 from its SVG sources.

    python scripts/build_map_looks.py

Follows the two-slot map-art pattern (#621): every pack and look uses canonical slot filenames
(`background.{svg,webp}` + `foreground.svg`), `background.webp` is a 2x raster baked from its
SVG source (with its texture and blurs baked in), and `foreground.svg` stays filter-free
live SVG so coastlines and borders remain crisp at any zoom.

Writes:

- `maps/europe_1901/art/background.webp`: Classic's background baked from `art/background.svg`
  with its `#Shape` coastline styling.
- `maps/europe_1901/art/skins/<look>/`:
  - `background.svg`: the look's SVG source (sea, coast rings, land, the shared relief layer's
    contours and soundings from `scripts/map_topo.py` when the look sets `topo`, and a graticule).
  - `background.webp`: `background.svg` rasterized to 2x with the terrain relief of
    `map_look_relief.py` (hill shading, sea depth, water-lining, paper tooth) composited in, edge
    to edge (avoiding a full-board translucent `overlay` layer at render time).
  - `foreground.svg`: the coastline (sub-pixel simplified) and classic borders, wobbled and re-inked.
- `maps/europe_1901/art/skins/pearl/`: the Aero theme's look, whose `background.webp` is painted
  in Python with its texture baked in (`map_look_pearl.py`), and its `foreground.svg`.

The shared helpers (paths, wobble, rasterizing, the land mask, the foreground) are in
`map_art.py`; the shared relief layer is `map_topo.py`, and Lamplit's painting of it is
`map_look_relief.py`.

Every line is "hand drawn" here, once: each point of the classic art is pushed by a smooth
displacement field of `WOBBLE` map units. The field depends only on the point's position, so a
border and the coastline it ends on move together and still meet. Nothing is filtered at run
time (no SVG filters), and whatever never changes is baked into `background.webp`.

The looks' colours for fills, names and arrows live in `maps/europe_1901/manifest.json`; this
script only makes the art. It needs numpy, Pillow, contourpy, the terrain tiles (`map_topo.py`
fetches them once) and the frontend's Playwright with Chrome (via
`scripts/rasterize_svg.mjs`), which the app does not: they are only needed to rebuild the art.
The output is deterministic, so a rebuild with no change to this file or the classic art changes
no file.
"""

from __future__ import annotations

import math

from map_art import (
    ART,
    HEIGHT,
    WIDTH,
    Look,
    classic_element,
    flatten,
    fmt,
    foreground_svg,
    land_mask,
    parse_path,
    polyline_d,
    province_centres,
    rasterize_webp,
    simplify,
    write_path,
)
from map_look_pearl import PEARL, bake_pearl
from map_look_relief import ReliefInk, relief_image
from map_topo import TopoField, TopoInk, build_field, contours_svg, sounding_levels

# Classic's coastline outline styling, baked into `art/background.webp`.
CLASSIC_BACKGROUND_CSS = """
#Shape {
  filter: none !important;
  stroke: rgb(20, 14, 8) !important;
  opacity: 0.26;
  stroke-width: 7px !important;
  stroke-linejoin: round !important;
}
""".strip()


# Each look's paper and inks. Lamplit is the 1901 interface theme's map, so its colours are
# that theme's palette (`frontend/src/styles/theme-1901.css`): umber paper, brass ink, cream.
LOOKS = (
    Look(
        id="lamplit",
        sea="#1b1611",  # darker than the land, like the theme's desk (--surface-page)
        land="#3a2a1c",  # --surface-raised
        ring="#4d3923",  # --border-mid
        ink="#c9a04a",  # --gold-primary
        # Brass at 0.8 and 85% so a border shows through a power's tint and hatching, even between
        # two of its own provinces, without crowding names and pieces (#812); the coast is heavier.
        border_width=0.8,
        border_opacity=0.85,
        coast_width=1.3,
        graticule="#9a7424",  # --gold-dark
        graticule_opacity=0.14,
        grain_dark=(26, 17, 10),  # unused: the relief (`RELIEF`) carries Lamplit's texture
        grain_light=(239, 226, 196),
        grain=0.0,
        seed=1902,
        # No contours on the land (the hill shading shows the ranges), and one faint brass sounding
        # in the sea: the 200 m line, where the continental shelf drops to the deep.
        topo=TopoInk(
            contour="#9a7424",  # --gold-dark
            contour_width=0.45,
            contour_opacity=0.0,
            index_width=0.8,
            index_every=4,
            levels=(),
            shade_dark=(26, 17, 10),
            shade_light=(239, 226, 196),
            shade=0.0,
            depth_contour="#9a7424",  # --gold-dark
            depth_width=0.6,
            depth_opacity=0.3,
            depth_levels=sounding_levels((200.0,)),
        ),
    ),
)

# Lamplit's terrain relief (`map_look_relief.py`), in the 1901 theme's inks: umber shadows, ivory
# light, slate shallows over a near-black ocean, and brass water-lines.
RELIEF = ReliefInk(
    shadow=(26, 17, 10),  # --surface-deep
    light=(239, 226, 196),  # --text-ivory
    shelf=(40, 46, 44),
    deep=(7, 7, 7),
    lining=(154, 116, 36),  # --gold-dark
)

# Coast rings: (stroke width of the ring, gap drawn over its inside), outermost first.
RINGS = ((30.0, 28.6), (19.0, 17.8), (10.0, 9.0))


def paper_svg(look: Look, coast: str, land: str, field: TopoField | None = None) -> str:
    """Everything under the province fills that never changes: sea, coast rings, land, graticule.

    It is drawn once, here, into `paper.webp`: as vectors, the wide ring strokes cost Firefox's
    rasterizer more than all the borders together on every zoom and drag. The coastline stays a
    vector (in the foreground), so the land's edge is still crisp when zoomed in.
    """
    coast_cmds = parse_path(coast)
    land_cmds = parse_path(land)
    rings = []
    for k, (ring_w, gap_w) in enumerate(RINGS):
        line = polyline_d([simplify(p, 0.6 + ring_w / 20) for p in flatten(coast_cmds)])
        rings.append(
            f'<path d="{line}" style="fill:none;stroke:{look.ring};stroke-width:{ring_w};'
            f'stroke-linejoin:round" opacity="{0.55 + 0.15 * k:.2f}"/>'
            f'<path d="{line}" style="fill:none;stroke:{look.sea};stroke-width:{gap_w};'
            'stroke-linejoin:round"/>'
        )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}">\n'
        f'<rect id="look-sea" width="{WIDTH}" height="{HEIGHT}" fill="{look.sea}"/>\n'
        f'<g id="look-coast-rings">{"".join(rings)}</g>\n'
        f'<path id="look-land" d="{write_path(land_cmds)}" style="fill:{look.land}"/>\n'
        f"{contours_svg(field, look.topo) if field is not None and look.topo else ''}\n"
        f"{graticule(look)}\n"
        "</svg>\n"
    )


def graticule(look: Look) -> str:
    """Meridians leaning in towards the pole and parallels bowed like a conic projection's."""
    cx, pole_y = WIDTH / 2, -2600.0
    lines = []
    for k in range(-9, 10):
        x_bottom = cx + k * 130
        # The meridian's top end, on the line from its foot to the pole.
        t = HEIGHT / (HEIGHT - pole_y)
        x_top = x_bottom + (cx - x_bottom) * t
        lines.append(f"M{fmt(x_bottom)},{HEIGHT}L{fmt(x_top)},0")
    for k in range(1, 12):
        radius = HEIGHT - pole_y - k * 125 + 60
        # The arc's ends sit where it leaves the map; a gentle bow, centred on the pole.
        half = math.asin(min(1.0, (WIDTH * 0.75) / radius))
        x0, y0 = cx - radius * math.sin(half), pole_y + radius * math.cos(half)
        x1 = cx + radius * math.sin(half)
        lines.append(f"M{fmt(x0)},{fmt(y0)}A{fmt(radius)},{fmt(radius)} 0 0 0 {fmt(x1)},{fmt(y0)}")
    return (
        f'<path id="look-graticule" d="{"".join(lines)}" style="fill:none;stroke:{look.graticule};'
        f'stroke-width:0.6" opacity="{look.graticule_opacity}"/>'
    )


def main() -> None:
    background_path = ART / "background.svg"
    background = background_path.read_text(encoding="utf-8")
    foreground = (ART / "foreground.svg").read_text(encoding="utf-8")
    coast = classic_element(background, "Shape")
    land = classic_element(background, "path838")

    classic_webp = ART / "background.webp"
    rasterize_webp(background_path, classic_webp, extra_css=CLASSIC_BACKGROUND_CSS)
    print(f"classic: background.webp {classic_webp.stat().st_size // 1024} KB")

    mask = land_mask(background, foreground)
    field = build_field(mask, province_centres())

    for look in LOOKS:
        out = ART / "skins" / look.id
        out.mkdir(parents=True, exist_ok=True)
        for stale in ("paper.svg", "paper.webp", "grain.webp"):
            (out / stale).unlink(missing_ok=True)
        bg_svg_path = out / "background.svg"
        bg_svg_path.write_text(paper_svg(look, coast, land, field), encoding="utf-8", newline="\n")
        rasterize_webp(
            bg_svg_path, out / "background.webp", overlays=(relief_image(field, RELIEF),)
        )
        (out / "foreground.svg").write_text(
            foreground_svg(look, foreground, coast), encoding="utf-8", newline="\n"
        )
        sizes = ", ".join(f"{p.name} {p.stat().st_size // 1024} KB" for p in sorted(out.iterdir()))
        print(f"{look.id}: {sizes}")

    # Pearl (the Aero theme's look) paints its background in Python, texture and all.
    out = ART / "skins" / PEARL.id
    out.mkdir(parents=True, exist_ok=True)
    bake_pearl(out, mask, field)
    (out / "foreground.svg").write_text(
        foreground_svg(PEARL, foreground, coast), encoding="utf-8", newline="\n"
    )
    sizes = ", ".join(f"{p.name} {p.stat().st_size // 1024} KB" for p in sorted(out.iterdir()))
    print(f"{PEARL.id}: {sizes}")


if __name__ == "__main__":
    main()
