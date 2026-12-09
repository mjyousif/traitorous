"""Bake the background and look art of europe_1901 from its SVG sources.

    python scripts/build_map_looks.py

Follows the two-slot map-art pattern (#621): every pack and look uses canonical slot filenames
(`background.{svg,webp}` + `foreground.svg`), `background.webp` is a 2x raster baked from its
SVG source (with paper grain, vignette, and blurs baked in), and `foreground.svg` stays filter-free
live SVG so coastlines and borders remain crisp at any zoom.

Writes:

- `maps/europe_1901/art/background.webp`: Classic's background baked from `art/background.svg`
  with its `#Shape` coastline styling.
- `maps/europe_1901/art/skins/<look>/`:
  - `background.svg`: the look's SVG source (sea, coast rings, land and a graticule).
  - `background.webp`: `background.svg` rasterized to 2x with paper grain & vignette composited
    into the background (avoiding a full-board translucent `overlay` layer at render time).
  - `foreground.svg`: the coastline (sub-pixel simplified) and classic borders, wobbled and re-inked.

Every line is "hand drawn" here, once: each point of the classic art is pushed by a smooth
displacement field of `WOBBLE` map units. The field depends only on the point's position, so a
border and the coastline it ends on move together and still meet. Nothing is filtered at run
time (no SVG filters), and whatever never changes is baked into `background.webp`.

The looks' colours for fills, names and arrows live in `maps/europe_1901/manifest.json`; this
script only makes the art. It needs numpy, Pillow and the frontend's Playwright with Chrome (via
`scripts/rasterize_svg.mjs`), which the app does not: they are only needed to rebuild the art.
The output is deterministic, so a rebuild with no change to this file or the classic art changes
no file.
"""

from __future__ import annotations

import math
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PACK = ROOT / "maps" / "europe_1901"
ART = PACK / "art"
WIDTH, HEIGHT = 1524, 1357

# Largest shift of a hand-drawn line, in map units.
WOBBLE = 0.8
# The paper image's size, in pixels per map unit.
PAPER_SCALE = 2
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


@dataclass(frozen=True)
class Look:
    id: str
    sea: str
    land: str
    ring: str  # coast rings in the sea
    ink: str  # coastline and borders
    border_width: float
    border_opacity: float
    coast_width: float
    graticule: str
    graticule_opacity: float
    grain_dark: tuple[int, int, int]
    grain_light: tuple[int, int, int]
    grain: float  # 0..1, how strong the grain is
    seed: int


# Each look's paper and inks. Lamplit is the 1901 interface theme's map, so its colours are
# that theme's palette (`frontend/src/styles/theme-1901.css`): umber paper, brass ink, cream.
LOOKS = (
    Look(
        id="lamplit",
        sea="#1b1611",  # darker than the land, like the theme's desk (--surface-page)
        land="#3a2a1c",  # --surface-raised
        ring="#4d3923",  # --border-mid
        ink="#c9a04a",  # --gold-primary
        border_width=0.6,
        border_opacity=0.8,
        coast_width=1.2,
        graticule="#9a7424",  # --gold-dark
        graticule_opacity=0.14,
        grain_dark=(26, 17, 10),  # --surface-deep
        grain_light=(239, 226, 196),  # --text-ivory
        grain=0.7,
        seed=1902,
    ),
)

# Coast rings: (stroke width of the ring, gap drawn over its inside), outermost first.
RINGS = ((30.0, 28.6), (19.0, 17.8), (10.0, 9.0))


# --- Paths -------------------------------------------------------------------------------------

TOKEN = re.compile(r"[MLHVCZmlhvcz]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


def displace(x: float, y: float) -> tuple[float, float]:
    """The wobble at a point: two waves of different lengths per axis, at most `WOBBLE` long."""
    dx = 0.6 * math.sin(x / 7.3 + y / 11.9 + 0.7) + 0.4 * math.sin(x / 19.1 - y / 23.7 + 2.1)
    dy = 0.6 * math.sin(y / 8.1 - x / 13.3 + 1.3) + 0.4 * math.sin(y / 17.9 + x / 21.1 + 0.4)
    return x + WOBBLE * dx, y + WOBBLE * dy


def parse_path(d: str) -> list[tuple[str, list[tuple[float, float]]]]:
    """The path as absolute `M`, `L`, `C` and `Z` commands, each with its points."""
    toks = TOKEN.findall(d)
    out: list[tuple[str, list[tuple[float, float]]]] = []
    x = y = sx = sy = 0.0
    cmd = ""
    i = 0

    def num() -> float:
        nonlocal i
        i += 1
        return float(toks[i - 1])

    while i < len(toks):
        if re.fullmatch(r"[A-Za-z]", toks[i]):
            cmd = toks[i]
            i += 1
        rel = cmd.islower()
        ox, oy = (x, y) if rel else (0.0, 0.0)
        c = cmd.upper()
        if c == "M":
            x, y = ox + num(), oy + num()
            sx, sy = x, y
            out.append(("M", [(x, y)]))
            cmd = "l" if rel else "L"
        elif c == "L":
            x, y = ox + num(), oy + num()
            out.append(("L", [(x, y)]))
        elif c == "H":
            x = ox + num()
            out.append(("L", [(x, y)]))
        elif c == "V":
            y = oy + num()
            out.append(("L", [(x, y)]))
        elif c == "C":
            pts = [(ox + num(), oy + num()) for _ in range(3)]
            x, y = pts[-1]
            out.append(("C", pts))
        elif c == "Z":
            out.append(("Z", []))
            x, y = sx, sy
        else:
            raise ValueError(f"path command {cmd!r} is not handled")
    return out


def fmt(v: float) -> str:
    return f"{v:.2f}".rstrip("0").rstrip(".")


def write_path(cmds, move=displace) -> str:
    parts = []
    for c, pts in cmds:
        moved = [move(px, py) for px, py in pts]
        parts.append(c + " ".join(f"{fmt(px)},{fmt(py)}" for px, py in moved))
    return "".join(parts)


def wobble_points(points: str) -> str:
    nums = [float(n) for n in TOKEN.findall(points)]
    pairs = [displace(nums[k], nums[k + 1]) for k in range(0, len(nums) - 1, 2)]
    return " ".join(f"{fmt(px)},{fmt(py)}" for px, py in pairs)


def flatten(cmds) -> list[list[tuple[float, float]]]:
    """Each subpath as a polyline (curves sampled), for the simplified coast rings."""
    lines: list[list[tuple[float, float]]] = []
    cur: list[tuple[float, float]] = []
    for c, pts in cmds:
        if c == "M":
            if len(cur) > 1:
                lines.append(cur)
            cur = [pts[0]]
        elif c == "L":
            cur.append(pts[0])
        elif c == "C":
            (x0, y0), ((x1, y1), (x2, y2), (x3, y3)) = cur[-1], pts
            for k in range(1, 5):
                t = k / 4
                u = 1 - t
                cur.append(
                    (
                        u**3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t**3 * x3,
                        u**3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t**3 * y3,
                    )
                )
        elif c == "Z" and cur:
            cur.append(cur[0])
    if len(cur) > 1:
        lines.append(cur)
    return lines


def simplify(pts: list[tuple[float, float]], tol: float) -> list[tuple[float, float]]:
    """Ramer-Douglas-Peucker: a wide ring needs none of the coast's small bays."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy)
        best, at = 0.0, -1
        for k in range(a + 1, b):
            px, py = pts[k]
            # A closed outline starts and ends on one point: measure from that point.
            dist = (
                abs(dy * (px - ax) - dx * (py - ay)) / norm
                if norm > 1e-9
                else math.hypot(px - ax, py - ay)
            )
            if dist > best:
                best, at = dist, k
        if best > tol:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(pts, keep, strict=True) if k]


def polyline_d(lines) -> str:
    return "".join(
        "M" + "L".join(f"{fmt(x)},{fmt(y)}" for x, y in line) for line in lines if len(line) > 1
    )


# --- Classic art -------------------------------------------------------------------------------


def classic_element(svg: str, element_id: str) -> str:
    match = re.search(rf'<path\b[^>]*\bid="{element_id}"[^>]*>', svg)
    if not match:
        raise ValueError(f"classic background has no #{element_id}")
    d = re.search(r'\bd="([^"]*)"', match.group(0))
    return d.group(1)


def paper_svg(look: Look, coast: str, land: str) -> str:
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
        f"{graticule(look)}\n"
        "</svg>\n"
    )


def rasterize_webp(
    svg_path: Path,
    out: Path,
    extra_css: str = "",
    overlay_rgba: Image.Image | None = None,
) -> None:
    """Rasterize `svg_path` at `PAPER_SCALE` via Playwright's Chrome, then save RGB WebP."""
    node = shutil.which("node")
    if node is None:
        raise SystemExit("Node.js is needed to rasterize map art via scripts/rasterize_svg.mjs")
    if not (ROOT / "frontend" / "node_modules" / "playwright").exists():
        raise SystemExit(
            "frontend/node_modules/playwright is needed (run `npm ci` in frontend/) to rasterize map art"
        )
    rasterizer = ROOT / "scripts" / "rasterize_svg.mjs"
    with tempfile.TemporaryDirectory() as tmp:
        png_path = Path(tmp) / "out.png"
        cmd = [
            node,
            str(rasterizer),
            "--in",
            str(svg_path),
            "--out",
            str(png_path),
            "--scale",
            str(PAPER_SCALE),
        ]
        if extra_css:
            cmd.extend(["--css", extra_css])
        # The inputs are this script's own SVG paths and CSS, not user-supplied content.
        subprocess.run(cmd, check=True)  # noqa: S603
        img = Image.open(png_path).convert("RGBA")
        if overlay_rgba is not None:
            grain = overlay_rgba.resize(img.size, Image.Resampling.BICUBIC)
            img = Image.alpha_composite(img, grain)
        img.convert("RGB").save(out, "WEBP", quality=82, method=6)


def blend(ink: str, paper: str, alpha: float) -> str:
    """`ink` laid over `paper` at `alpha`, as one opaque colour.

    The map draws long outlines in overlapping pieces (`splitLongStrokes`), so a translucent
    stroke would need a group of its own, which costs a layer on every frame. An opaque stroke in
    the blended colour looks the same on the paper.
    """
    a = [int(ink[i : i + 2], 16) for i in (1, 3, 5)]
    b = [int(paper[i : i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(
        f"{round(x * alpha + y * (1 - alpha)):02x}" for x, y in zip(a, b, strict=True)
    )


def coastline_path(look: Look, coast: str) -> str:
    lines = [simplify(line, 0.5) for line in flatten(parse_path(coast))]
    moved = [[displace(px, py) for px, py in line] for line in lines if len(line) > 1]
    return (
        f'<path id="look-coastline" d="{polyline_d(moved)}" style="fill:none;'
        f"stroke:{blend(look.ink, look.land, 0.85)};stroke-width:{look.coast_width};"
        'stroke-linejoin:round;stroke-linecap:round"/>'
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


def foreground_svg(look: Look, classic: str, coast: str) -> str:
    """The coastline and the classic borders, wobbled and re-inked; fills take the look's paper."""
    svg = re.sub(r'\bd="([^"]*)"', lambda m: f'd="{write_path(parse_path(m.group(1)))}"', classic)
    svg = re.sub(r'\bpoints="([^"]*)"', lambda m: f'points="{wobble_points(m.group(1))}"', svg)
    svg = svg.replace("stroke:#000000", f"stroke:{look.ink}")
    svg = svg.replace('stroke="#000000"', f'stroke="{look.ink}"')
    svg = re.sub(
        r"stroke-width:1(?=[;\"])",
        f"stroke-width:{look.border_width}",
        svg,
    )
    svg = svg.replace(
        f"stroke:{look.ink}", f"stroke:{blend(look.ink, look.land, look.border_opacity)}"
    )
    svg = svg.replace(
        f'stroke="{look.ink}"', f'stroke="{blend(look.ink, look.land, look.border_opacity)}"'
    )
    # The coastline goes first, under the borders that end on it.
    svg = svg.replace("</defs>", "</defs>\n  " + coastline_path(look, coast), 1)
    # Land the classic art paints over the background (islands, coast patches) takes the paper.
    return svg.replace("fill:#f4d7b5", f"fill:{look.land}")


# --- Grain -------------------------------------------------------------------------------------


GRAIN_W, GRAIN_H = WIDTH // 2, HEIGHT // 2


def smooth_noise(rng: np.random.Generator, cell: int) -> np.ndarray:
    """Values in 0..1 that change over about `cell` pixels (coarse noise, scaled up smoothly)."""
    small = rng.random((GRAIN_H // cell + 2, GRAIN_W // cell + 2))
    img = Image.fromarray((small * 255).astype(np.uint8)).resize(
        (GRAIN_W, GRAIN_H), Image.Resampling.BICUBIC
    )
    return np.asarray(img, dtype=np.float32) / 255


def grain_image(look: Look) -> Image.Image:
    """Paper grain, foxing and worn edges as an RGBA image to composite into `background.webp`."""
    rng = np.random.default_rng(look.seed)
    fine = rng.random((GRAIN_H, GRAIN_W), dtype=np.float32)
    fibre = smooth_noise(rng, 2)
    wear = smooth_noise(rng, 45) * 0.6 + smooth_noise(rng, 13) * 0.4

    # Darker at the edges of the sheet, like handled paper.
    yy, xx = np.mgrid[0:GRAIN_H, 0:GRAIN_W].astype(np.float32)
    edge = np.minimum.reduce([xx, yy, GRAIN_W - 1 - xx, GRAIN_H - 1 - yy]) / 70
    vignette = np.clip(1 - edge, 0, 1) ** 2

    speck = (fine - 0.5) * 0.55 + (fibre - 0.5) * 0.45  # -0.5..0.5, + is light
    stain = np.clip((wear - 0.55) * 2.2, 0, 1)
    dark = np.clip(-speck, 0, None) * 0.5 + stain * 0.14 + vignette * 0.28
    light = np.clip(speck, 0, None) * 0.35

    alpha = np.clip((dark + light) * look.grain, 0, 1)
    mix = np.where(dark >= light, 0.0, 1.0)[..., None]
    rgb = (
        np.array(look.grain_dark, np.float32) * (1 - mix)
        + np.array(look.grain_light, np.float32) * mix
    )
    rgba = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def main() -> None:
    background_path = ART / "background.svg"
    background = background_path.read_text(encoding="utf-8")
    foreground = (ART / "foreground.svg").read_text(encoding="utf-8")
    coast = classic_element(background, "Shape")
    land = classic_element(background, "path838")

    classic_webp = ART / "background.webp"
    rasterize_webp(background_path, classic_webp, extra_css=CLASSIC_BACKGROUND_CSS)
    print(f"classic: background.webp {classic_webp.stat().st_size // 1024} KB")

    for look in LOOKS:
        out = ART / "skins" / look.id
        out.mkdir(parents=True, exist_ok=True)
        for stale in ("paper.svg", "paper.webp", "grain.webp"):
            (out / stale).unlink(missing_ok=True)
        bg_svg_path = out / "background.svg"
        bg_svg_path.write_text(paper_svg(look, coast, land), encoding="utf-8", newline="\n")
        rasterize_webp(bg_svg_path, out / "background.webp", overlay_rgba=grain_image(look))
        (out / "foreground.svg").write_text(
            foreground_svg(look, foreground, coast), encoding="utf-8", newline="\n"
        )
        sizes = ", ".join(f"{p.name} {p.stat().st_size // 1024} KB" for p in sorted(out.iterdir()))
        print(f"{look.id}: {sizes}")


if __name__ == "__main__":
    main()
