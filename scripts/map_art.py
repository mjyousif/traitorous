"""Shared helpers for baking map-look art: paths, the hand-drawn wobble, rasterizing, masks.

Used by `build_map_looks.py` (which bakes every look) and the looks that paint their own
background in Python (`map_look_pearl.py`). Nothing here knows about a particular look.
"""

from __future__ import annotations

import json
import math
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from map_topo import TopoInk
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PACK = ROOT / "maps" / "europe_1901"
ART = PACK / "art"
WIDTH, HEIGHT = 1524, 1357

# Largest shift of a hand-drawn line, in map units.
WOBBLE = 0.8
# The paper image's size, in pixels per map unit.
PAPER_SCALE = 2


@dataclass(frozen=True)
class SeaHatch:
    """Fine engraved lines ruled across the open sea, edge to edge, kept off a band at the coast."""

    color: str
    width: float  # line width, in map units
    spacing: float  # distance between lines, in map units
    angle: float  # degrees; 0 rules them level
    opacity: float
    margin: float  # plain sea between the coastline and the first hatch line, in map units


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
    topo: TopoInk | None = None  # how the look draws the shared relief (`map_topo.py`)
    rings: bool = True  # concentric coast rings in the sea
    sea_hatch: SeaHatch | None = None  # ruled sea in place of rings and grain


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


def rasterize_png(svg_path: Path, scale: int = PAPER_SCALE, extra_css: str = "") -> Image.Image:
    """`svg_path` rasterized at `scale` via Playwright's Chrome (`scripts/rasterize_svg.mjs`)."""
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
            str(scale),
        ]
        if extra_css:
            cmd.extend(["--css", extra_css])
        # The inputs are this script's own SVG paths and CSS, not user-supplied content.
        subprocess.run(cmd, check=True)  # noqa: S603
        img = Image.open(png_path)
        img.load()
        return img.convert("RGBA")


def rasterize_webp(
    svg_path: Path,
    out: Path,
    extra_css: str = "",
    overlays: tuple[Image.Image, ...] = (),
) -> None:
    """Rasterize `svg_path` at `PAPER_SCALE`, composite `overlays` in order, save RGB WebP."""
    img = rasterize_png(svg_path, PAPER_SCALE, extra_css)
    for overlay in overlays:
        img = Image.alpha_composite(img, overlay.resize(img.size, Image.Resampling.BICUBIC))
    img.convert("RGB").save(out, "WEBP", quality=82, method=6)


def province_centres() -> dict[str, tuple[float, float]]:
    """Each province's area centroid on the board, from `geometry.json` (the topo layer's anchors)."""
    geometry = json.loads((PACK / "geometry.json").read_text(encoding="utf-8"))
    centres = {}
    for pid, shape in geometry["provinces"].items():
        area = cx = cy = 0.0
        for line in flatten(parse_path(shape["path"])):
            for (x0, y0), (x1, y1) in zip(line, line[1:] + line[:1], strict=True):
                cross = x0 * y1 - x1 * y0
                area += cross
                cx += (x0 + x1) * cross
                cy += (y0 + y1) * cross
        centres[pid] = (cx / (3 * area), cy / (3 * area))
    return centres


def land_mask(background: str, foreground: str) -> np.ndarray:
    """1 on land, 0 at sea, one cell per map unit: the classic land and its islands, in white."""
    islands = re.findall(r"<(?:path|polygon)\b[^>]*fill:#f4d7b5[^>]*/>", foreground)
    shapes = [
        f'<path d="{classic_element(background, "path838")}" fill="#fff"/>',
        *(re.sub(r"fill:#f4d7b5", "fill:#fff;stroke:none", i) for i in islands),
    ]
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}">'
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="#000"/>{"".join(shapes)}</svg>'
    )
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "land.svg"
        path.write_text(svg, encoding="utf-8")
        img = rasterize_png(path, 1).convert("L")
    return np.asarray(img, dtype=np.float32)[:HEIGHT, :WIDTH] / 255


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
