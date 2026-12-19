"""The shared topographic layer of europe_1901: real terrain, drawn by each look its own way.

`scripts/build_map_looks.py` bakes it into a look's `background.webp`, under the province fills,
so it costs nothing at run time. Every look reads the same ground: the same ranges, the same
contours and the same light, so the 1901 desk and the Frutiger Aero glass show one Europe.

The ground is measured. Elevation and sea depth come from the AWS Open Data Terrain Tiles
(Mapzen's "terrarium" tiles, zoom 5, about 5 km a pixel; see `ATTRIBUTION.md`), fetched once into
a cache (`TERRAIN_TILE_CACHE`, default `~/.cache/traitorous-terrain`). The board's Europe is the
classic map's, bent so that every province is big enough to click, so the real terrain is bent to
match: `ANCHORS` pairs each province's centre on the board (its area centroid in `geometry.json`)
with the real place it stands for, and a thin-plate spline through those pairs carries every
board point to a point on the real map. That places each province roughly; then the coasts are
matched (`board_to_mosaic`): each stretch of the board's coast is paired with the nearest real
coast facing the same way, and each real coast with the nearest board coast, and the spline is
fitted again through the anchors and those pairs, five times with a shrinking reach. The fit
takes a minute or two, so it is cached beside the tiles. The board's own land mask still decides
what is land: real relief that falls in the board's sea is dropped, board land the real coast
does not reach takes the height of the real land around it, and the ground fades to sea level
along the board's coast.

A look picks how to draw it with a `TopoInk`:

- contours: `contours_svg` traces the height field at `levels` (every `index_every`-th line is an
  index contour, drawn heavier), and the sea's depth field at `depth_levels`;
- shading: `shade_image` lights the field from the north-west and returns an RGBA image to
  composite into the paper, dark on the slopes facing away from the light.

Heights are 0..1: `elevation_to_height` maps metres so that lowland hills still show (200 m is
about 0.15, 1000 m about 0.45, 4000 m about 0.95). Depths are 0..1 the same way down to 5000 m.

Needs numpy, Pillow and contourpy (all only for baking, never for the app), and the network the
first time. Deterministic: the same tiles always give the same SVG and pixels.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import urllib.request
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import contourpy
import numpy as np
from PIL import Image

WIDTH, HEIGHT = 1524, 1357

TILE_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
ZOOM = 5
# Iceland to the Caspian, the Sahara's edge to the North Cape.
TILES_X = range(14, 21)
TILES_Y = range(6, 14)
TILE = 256

# Province: the real (longitude, latitude) of the place the board's province centre stands for.
# A board province is not its real outline (Moscow runs to the Urals, Syria takes in Mesopotamia),
# so each is the middle of the land or sea the province covers on the board.
# fmt: off
ANCHORS: dict[str, tuple[float, float]] = {
    "CLY": (-5.0, 57.4), "EDI": (-3.2, 56.6), "LVP": (-2.8, 54.2), "YOR": (-1.3, 53.9),
    "WAL": (-3.7, 52.2), "LON": (-0.2, 51.7), "BRE": (-2.6, 48.1), "PIC": (2.2, 49.8),
    "PAR": (2.0, 47.9), "BUR": (4.9, 46.8), "GAS": (-0.2, 44.2), "MAR": (5.2, 43.9),
    "SPA": (-3.7, 40.0), "POR": (-9.2, 39.4), "BEL": (4.6, 50.6), "HOL": (5.6, 52.2),
    "KIE": (9.6, 53.2), "RUH": (7.5, 51.0), "MUN": (11.0, 48.8), "BER": (13.3, 53.0),
    "PRU": (20.0, 54.0), "SIL": (17.0, 51.0), "DEN": (9.3, 56.0), "NWY": (12.0, 64.5),
    "SWE": (16.5, 62.5), "FIN": (26.0, 64.0), "PIE": (7.8, 44.9), "VEN": (11.8, 45.4),
    "TUS": (11.1, 43.4), "ROM": (13.0, 41.9), "APU": (16.2, 40.9), "NAP": (15.8, 39.2),
    "TUN": (9.5, 34.5), "NAF": (-2.0, 33.5), "TYR": (11.6, 46.9), "BOH": (14.6, 49.8),
    "VIE": (15.6, 47.6), "GAL": (23.5, 49.5), "BUD": (19.8, 47.0), "TRI": (16.0, 44.6),
    "SER": (20.8, 43.6), "ALB": (19.9, 41.0), "GRE": (22.0, 39.2), "RUM": (25.0, 45.6),
    "BUL": (25.4, 42.7), "STP": (38.0, 64.0), "LVN": (25.0, 57.2), "MOS": (44.0, 57.0),
    "WAR": (21.0, 52.0), "UKR": (31.5, 49.3), "SEV": (41.5, 47.0), "CON": (28.0, 40.8),
    "ANK": (34.0, 40.7), "SMY": (30.5, 38.2), "ARM": (42.0, 39.6), "SYR": (39.0, 35.0),
    "SWI": (8.2, 46.8),
    "NAO": (-22.0, 57.0), "NWG": (2.0, 68.0), "BAR": (40.0, 72.5), "NTH": (3.0, 56.0),
    "IRI": (-6.5, 52.5), "ENG": (-2.5, 49.9), "MAO": (-14.0, 43.0), "SKA": (9.8, 57.9),
    "HEL": (7.6, 54.3), "BAL": (18.0, 56.0), "BOT": (20.5, 62.0), "WES": (2.0, 38.5),
    "LYO": (4.8, 41.8), "TYS": (11.5, 40.0), "ADR": (15.5, 43.0), "ION": (18.5, 36.5),
    "AEG": (25.0, 38.5), "EAS": (30.5, 34.2), "BLA": (34.0, 43.4),
}
# fmt: on
# Islands no province holds: (board x, board y) of the island's centre -> real (lon, lat).
ISLAND_ANCHORS: tuple[tuple[tuple[float, float], tuple[float, float]], ...] = (
    ((274, 139), (-18.6, 64.9)),  # Iceland
    ((270, 609), (-8.0, 53.4)),  # Ireland
    ((586, 1084), (9.1, 42.1)),  # Corsica
    ((578, 1157), (9.0, 40.0)),  # Sardinia
    ((718, 1255), (14.2, 37.5)),  # Sicily
    ((410, 1152), (2.95, 39.6)),  # Mallorca
    ((1030, 1323), (24.9, 35.2)),  # Crete
    ((1273, 1289), (33.2, 35.0)),  # Cyprus
    ((1114, 1278), (28.0, 36.2)),  # Rhodes
    ((816, 552), (18.5, 57.5)),  # Gotland
    ((889, 515), (22.5, 58.4)),  # Saaremaa
    ((684, 616), (11.8, 55.5)),  # Zealand
)
# The depth of board sea past the tiles (open Atlantic, Arctic) when no real sea is near it.
OFF_TILES_DEPTH = -3500.0
# Blur of the sampled terrain, in map units: about one tile pixel, so the 5 km grid never shows.
TERRAIN_SMOOTHING = 1.4
# Smoothing of the spline, in map units squared: a little, so no anchor can fold the map.
SPLINE_SMOOTHING = 400.0

# Vertical exaggeration of the hill shading: map units of rise per 1000 m.
SHADE_EXAGGERATION = 9.0
# Coast matching: the reach of each pass in map units (one pass each), one board coast point per
# this many map units, the smoothing once coast pairs join the anchors, and the warp's grid step.
COAST_REACH = (60.0, 40.0, 26.0, 16.0, 10.0)
COAST_SPACING = 9
COAST_SMOOTHING = 400.0
WARP_STEP = 4
# How far inland the ground rises from sea level, in map units.
COAST_FADE = 6.0


@dataclass(frozen=True)
class TopoInk:
    """How one look draws the shared field."""

    contour: str  # contour line colour
    contour_width: float
    contour_opacity: float
    index_width: float  # every `index_every`-th line
    index_every: int
    levels: tuple[float, ...]
    shade_dark: tuple[int, int, int]
    shade_light: tuple[int, int, int]
    shade: float  # 0..1, strength of the shading
    depth_contour: str | None = None  # sea soundings; None draws none
    depth_width: float = 0.6
    depth_opacity: float = 0.0
    depth_levels: tuple[float, ...] = ()


def metre_levels(step: float, top: float = 4500) -> tuple[float, ...]:
    """Contour heights every `step` metres above sea level, up to `top`, as 0..1 heights."""
    count = int(top / step)
    return tuple(
        round(float(elevation_to_height(np.float32(step * k))), 5) for k in range(1, count + 1)
    )


def sounding_levels(metres: tuple[float, ...]) -> tuple[float, ...]:
    """Depth contours at the given depths (positive metres), as 0..1 depths."""
    return tuple(round(float(depth_to_depth(np.float32(-m))), 5) for m in metres)


# --- Fields ------------------------------------------------------------------------------------


def _blur(field: np.ndarray, radius: float) -> np.ndarray:
    """A Gaussian blur of standard deviation `radius`, edges held (FFT, so any radius is cheap)."""
    pad = int(radius * 3) + 1
    padded = np.pad(field.astype(np.float64), pad, mode="edge")
    h, w = padded.shape
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    kernel = np.exp(-2 * (math.pi * radius) ** 2 * (fx * fx + fy * fy))
    out = np.fft.irfft2(np.fft.rfft2(padded) * kernel, s=(h, w))
    return out[pad:-pad, pad:-pad].astype(np.float32)


def elevation_to_height(metres: np.ndarray) -> np.ndarray:
    return np.clip(metres / 4200, 0, 1) ** 0.55


def depth_to_depth(metres: np.ndarray) -> np.ndarray:
    return np.clip(-metres / 5000, 0, 1) ** 0.5


def _tile_cache() -> Path:
    return Path(os.environ.get("TERRAIN_TILE_CACHE", Path.home() / ".cache" / "traitorous-terrain"))


def terrain_mosaic() -> np.ndarray:
    """Metres above (+) or below (-) sea level over the tiles, fetched once into the cache."""
    cache_dir = _tile_cache()
    cache_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for ty in TILES_Y:
        row = []
        for tx in TILES_X:
            path = cache_dir / f"{ZOOM}_{tx}_{ty}.png"
            if not path.exists():
                url = TILE_URL.format(z=ZOOM, x=tx, y=ty)
                with urllib.request.urlopen(url, timeout=30) as resp:  # noqa: S310 (fixed https URL)
                    path.write_bytes(resp.read())
            rgb = np.asarray(Image.open(path).convert("RGB"), np.float64)
            row.append(rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768)
        rows.append(np.hstack(row))
    return np.vstack(rows).astype(np.float32)


def _mercator_pixel(lon: float, lat: float) -> tuple[float, float]:
    """A place's pixel in the mosaic (Web Mercator at `ZOOM`)."""
    world = TILE * 2**ZOOM
    phi = math.radians(lat)
    x = (lon + 180) / 360 * world
    y = (1 - math.log(math.tan(phi) + 1 / math.cos(phi)) / math.pi) / 2 * world
    return x - TILES_X.start * TILE, y - TILES_Y.start * TILE


def _tps_kernel(r2: np.ndarray) -> np.ndarray:
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(r2 > 0, r2 * np.log(r2) / 2, 0.0)


def _fit_spline(src: np.ndarray, dst: np.ndarray, smoothing: float) -> np.ndarray:
    """Thin-plate spline coefficients carrying `src` points to `dst` points."""
    n = len(src)
    d2 = ((src[:, None, :] - src[None, :, :]) ** 2).sum(-1)
    k = _tps_kernel(d2) + np.eye(n) * smoothing
    p = np.hstack([np.ones((n, 1)), src])
    system = np.zeros((n + 3, n + 3))
    system[:n, :n], system[:n, n:], system[n:, :n] = k, p, p.T
    rhs = np.zeros((n + 3, 2))
    rhs[:n] = dst
    return np.linalg.solve(system, rhs)


def _apply_spline(src: np.ndarray, coef: np.ndarray, pts: np.ndarray) -> np.ndarray:
    n = len(src)
    out = np.empty((len(pts), 2))
    for i in range(0, len(pts), 4096):
        chunk = pts[i : i + 4096]
        r2 = ((chunk[:, None, :] - src[None, :, :]) ** 2).sum(-1)
        out[i : i + 4096] = _tps_kernel(r2) @ coef[:n] + coef[n] + chunk @ coef[n + 1 :]
    return out


def _warp_grid(src: np.ndarray, coef: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The spline on every board cell: worked out every `WARP_STEP` units, filled in between."""
    xs = np.arange(0, WIDTH + WARP_STEP, WARP_STEP, dtype=np.float64)
    ys = np.arange(0, HEIGHT + WARP_STEP, WARP_STEP, dtype=np.float64)
    gx, gy = np.meshgrid(xs, ys)
    val = _apply_spline(src, coef, np.stack([gx.ravel(), gy.ravel()], 1)).reshape(*gx.shape, 2)
    # Bilinear fill of the coarse grid; the spline is smooth at this scale.
    fx = (np.arange(WIDTH) + 0.5) / WARP_STEP
    fy = (np.arange(HEIGHT) + 0.5) / WARP_STEP
    x0, y0 = fx.astype(int), fy.astype(int)
    tx, ty = (fx - x0)[None, :, None], (fy - y0)[:, None, None]
    top = val[y0][:, x0] * (1 - tx) + val[y0][:, x0 + 1] * tx
    bottom = val[y0 + 1][:, x0] * (1 - tx) + val[y0 + 1][:, x0 + 1] * tx
    full = (top * (1 - ty) + bottom * ty).astype(np.float32)
    return full[..., 0], full[..., 1]


def _coast(mask: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Coast cells of a 0/1 mask, and the direction from sea to land at each (unit vectors)."""
    soft = _blur(mask, 3.0)
    gy, gx = np.gradient(soft)
    edge = (mask > 0.5) & (
        (np.roll(mask, 1, 0) < 0.5)
        | (np.roll(mask, -1, 0) < 0.5)
        | (np.roll(mask, 1, 1) < 0.5)
        | (np.roll(mask, -1, 1) < 0.5)
    )
    edge[[0, -1], :] = edge[:, [0, -1]] = False
    ys, xs = np.nonzero(edge)
    normals = np.stack([gx[ys, xs], gy[ys, xs]], 1)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
    return np.stack([xs, ys], 1).astype(np.float64) + 0.5, normals


def _nearest(
    a_pts: np.ndarray, a_n: np.ndarray, b_pts: np.ndarray, b_n: np.ndarray, reach: float
) -> tuple[np.ndarray, np.ndarray]:
    """For each point of `a`, the nearest point of `b` whose coast faces the same way, if any is
    within `reach`: (indices into `a` that found one, the indices into `b` they found)."""
    found_a, found_b = [], []
    for i in range(0, len(a_pts), 256):
        ap, an = a_pts[i : i + 256], a_n[i : i + 256]
        d2 = ((ap[:, None, :] - b_pts[None, :, :]) ** 2).sum(-1)
        # A coast facing the other way (the far shore of a strait) is never a match.
        d2[(an @ b_n.T) < 0.3] = np.inf
        best = d2.argmin(1)
        ok = d2[np.arange(len(ap)), best] < reach * reach
        found_a.append(np.nonzero(ok)[0] + i)
        found_b.append(best[ok])
    return np.concatenate(found_a), np.concatenate(found_b)


def _thin(pts: np.ndarray, normals: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """One point per `COAST_SPACING` cell, so the spline sees the whole coast evenly."""
    cells = (pts // COAST_SPACING).astype(np.int64)
    _, first = np.unique(cells[:, 0] * 100000 + cells[:, 1], return_index=True)
    return pts[first], normals[first]


def _coast_pairs(
    land: np.ndarray, mx: np.ndarray, my: np.ndarray, mosaic: np.ndarray, reach: float
) -> tuple[np.ndarray, np.ndarray]:
    """Board coast points paired with the mosaic point of the real coast that should lie there.

    Matched both ways: each board coast point takes the nearest real coast, and each real coast
    point the nearest board coast, so real land poking out where the board has sea is pulled in
    as well as board land the real coast falls short of.
    """
    real = np.nan_to_num(_sample(mosaic, mx, my), nan=-1.0) > 0
    board_pts, board_n = _coast(land)
    real_pts, real_n = _coast(real.astype(np.float32))
    b_thin, bn_thin = _thin(board_pts, board_n)
    r_thin, rn_thin = _thin(real_pts, real_n)
    ia, ib = _nearest(b_thin, bn_thin, real_pts, real_n, reach)
    ja, jb = _nearest(r_thin, rn_thin, board_pts, board_n, reach)
    src = np.vstack([b_thin[ia], board_pts[jb]])
    hits = np.vstack([real_pts[ib], r_thin[ja]])
    dst = np.stack([_sample(mx, hits[:, 0], hits[:, 1]), _sample(my, hits[:, 0], hits[:, 1])], 1)
    # Two pairs on one board cell would pull it two ways; keep the first.
    _, keep = np.unique(np.round(src).astype(np.int64) @ np.array([100000, 1]), return_index=True)
    return src[keep], dst[keep].astype(np.float64)


def board_to_mosaic(
    board_centres: dict[str, tuple[float, float]], land: np.ndarray, mosaic: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """For every board cell, the mosaic pixel it shows.

    A thin-plate spline through `ANCHORS` places each province roughly; then, `COAST_PASSES`
    times, every stretch of the board's coast is paired with the nearest real coast that faces
    the same way (within a reach that shrinks each pass), and the spline is fitted again through
    the anchors and those pairs, so the real coastline settles onto the board's.
    """
    names = sorted(set(ANCHORS) & set(board_centres))
    pairs = [(board_centres[name], ANCHORS[name]) for name in names] + list(ISLAND_ANCHORS)
    anchor_src = np.array([board for board, _ in pairs], np.float64)
    anchor_dst = np.array([_mercator_pixel(*real) for _, real in pairs], np.float64)
    src, dst = anchor_src, anchor_dst
    coef = _fit_spline(src, dst, SPLINE_SMOOTHING)
    mx, my = _warp_grid(src, coef)
    for reach in COAST_REACH:
        coast_src, coast_dst = _coast_pairs(land, mx, my, mosaic, reach)
        src = np.vstack([anchor_src, coast_src])
        dst = np.vstack([anchor_dst, coast_dst])
        coef = _fit_spline(src, dst, COAST_SMOOTHING)
        mx, my = _warp_grid(src, coef)
    return mx, my


def _sample(grid: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Bilinear samples of `grid` at fractional pixel centres; NaN off the tiles."""
    h, w = grid.shape
    outside = (x < 0.5) | (y < 0.5) | (x > w - 0.5) | (y > h - 0.5)
    x = np.clip(x - 0.5, 0, w - 1.001)
    y = np.clip(y - 0.5, 0, h - 1.001)
    x0, y0 = x.astype(np.int64), y.astype(np.int64)
    fx, fy = x - x0, y - y0
    top = grid[y0, x0] * (1 - fx) + grid[y0, x0 + 1] * fx
    bottom = grid[y0 + 1, x0] * (1 - fx) + grid[y0 + 1, x0 + 1] * fx
    out = top * (1 - fy) + bottom * fy
    return np.where(outside, np.nan, out).astype(np.float32)


@dataclass(frozen=True)
class TopoField:
    land: np.ndarray  # 0..1 land mask, one cell per map unit
    height: np.ndarray  # 0..1 on land, 0 in the sea
    metres: np.ndarray  # metres above sea level on land (0 in the sea), for shading
    depth: np.ndarray  # 0..1 in the sea (0 at the coast), 0 on land


def _cached_warp(
    board_centres: dict[str, tuple[float, float]], land: np.ndarray, mosaic: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """`board_to_mosaic`, kept in the tile cache: the coast matching takes a minute or two."""
    key = hashlib.sha256()
    key.update(json.dumps([sorted(board_centres.items()), ANCHORS, ISLAND_ANCHORS]).encode())
    key.update(
        json.dumps(
            [SPLINE_SMOOTHING, COAST_REACH, COAST_SPACING, COAST_SMOOTHING, WARP_STEP]
        ).encode()
    )
    key.update(land.astype(np.uint8).tobytes())
    key.update(mosaic.tobytes())
    path = _tile_cache() / f"warp-{key.hexdigest()[:24]}.npz"
    if path.exists():
        with np.load(path) as saved:
            return saved["mx"], saved["my"]
    mx, my = board_to_mosaic(board_centres, land, mosaic)
    np.savez_compressed(path, mx=mx, my=my)
    return mx, my


def build_field(land_mask: np.ndarray, board_centres: dict[str, tuple[float, float]]) -> TopoField:
    """The height and depth fields for the board's land mask (`HEIGHT` x `WIDTH`, 1 on land)."""
    land = (land_mask > 0.5).astype(np.float32)
    mosaic = terrain_mosaic()
    mx, my = _cached_warp(board_centres, land, mosaic)
    sampled = _sample(mosaic, mx, my)
    # Board land the real coast does not quite reach (and land past the tiles' edge) takes the
    # height of the real land around it, so it is neither flat nor a step; failing that, the
    # typical lowland height. Board sea past the tiles is open ocean.
    real_land = np.nan_to_num(sampled, nan=-1.0) > 0
    lowland = float(np.median(sampled[real_land & (land > 0)]))
    gap = (land > 0) & ~real_land
    heights = np.where(real_land, sampled, 0.0)
    for radius in (6.0, 18.0, 50.0):
        weight = _blur(real_land.astype(np.float32), radius)
        spread = _blur(heights, radius) / np.maximum(weight, 1e-6)
        fill = gap & (weight > 0.05)
        sampled = np.where(fill, spread, sampled)
        gap &= ~fill
    sampled = np.where(gap, lowland, sampled)
    # Board sea past the tiles takes the depth of the real sea beside it, so no step shows there.
    deep = ~np.isnan(sampled) & (sampled < 0)
    weight = _blur(deep.astype(np.float32), 60.0)
    spread = _blur(np.where(deep, sampled, 0.0), 60.0) / np.maximum(weight, 1e-6)
    sampled = np.where(np.isnan(sampled), np.where(weight > 0.02, spread, OFF_TILES_DEPTH), sampled)
    metres = _blur(sampled, TERRAIN_SMOOTHING)

    inland = np.clip(_blur(land, COAST_FADE) * 2 - 1, 0, 1)
    height = elevation_to_height(metres) * inland * land
    # Sea depth fades to 0 at the board's coast, whatever the real coast does there.
    offshore = np.clip(1 - _blur(land, COAST_FADE) * 2, 0, 1)
    depth = depth_to_depth(metres) * offshore * (1 - land)
    ground = np.clip(metres, 0, None) * inland * land
    return TopoField(land=land, height=height, metres=ground, depth=depth)


# --- Drawing -----------------------------------------------------------------------------------


def _fmt(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".")


def _trace(field: np.ndarray, level: float, min_points: int) -> str:
    """The contour of `field` at `level` as path data; tiny rings (specks of noise) are dropped."""
    gen = contourpy.contour_generator(z=field, line_type="Separate")
    parts = []
    for line in gen.lines(level):
        if len(line) < min_points:
            continue
        pts = line[::2] if len(line) > 40 else line
        if not np.allclose(pts[-1], line[-1]):
            pts = np.vstack([pts, line[-1]])
        parts.append("M" + "L".join(f"{_fmt(x)},{_fmt(y)}" for x, y in pts))
    return "".join(parts)


def contours_svg(field: TopoField, ink: TopoInk) -> str:
    """The look's contour lines as an SVG group (in map units), heaviest last."""
    out = []
    if ink.depth_contour and ink.depth_levels:
        sea = "".join(_trace(field.depth, lv, 24) for lv in ink.depth_levels)
        out.append(
            f'<path id="topo-depth" d="{sea}" style="fill:none;stroke:{ink.depth_contour};'
            f'stroke-width:{ink.depth_width};stroke-linejoin:round" '
            f'opacity="{ink.depth_opacity}"/>'
        )
    minor, index = [], []
    for k, level in enumerate(ink.levels, start=1):
        traced = _trace(field.height, level, 10)
        (index if k % ink.index_every == 0 else minor).append(traced)
    for name, lines, width in (
        ("topo-contours", minor, ink.contour_width),
        ("topo-index", index, ink.index_width),
    ):
        out.append(
            f'<path id="{name}" d="{"".join(lines)}" style="fill:none;stroke:{ink.contour};'
            f'stroke-width:{width};stroke-linejoin:round;stroke-linecap:round" '
            f'opacity="{ink.contour_opacity}"/>'
        )
    return f'<g id="look-topo">{"".join(out)}</g>'


@cache
def _light() -> tuple[float, float, float]:
    azimuth, altitude = math.radians(315), math.radians(42)
    return (
        math.cos(altitude) * math.sin(azimuth),
        -math.cos(altitude) * math.cos(azimuth),
        math.sin(altitude),
    )


def shade_image(field: TopoField, ink: TopoInk) -> Image.Image:
    """Hill shading lit from the north-west, as RGBA (one pixel per map unit) to composite."""
    # Shaded from true metres, so plains stay flat and only real slopes catch the light. A map
    # unit is about 4 km; 1 km of rise is drawn as SHADE_EXAGGERATION map units.
    relief = _blur(field.metres, 1.0) / 1000 * SHADE_EXAGGERATION
    gy, gx = np.gradient(relief)
    norm = np.sqrt(gx * gx + gy * gy + 1)
    lx, ly, lz = _light()
    lit = (-gx * lx - gy * ly + lz) / norm  # flat ground = lz
    signed = (lit - lz) * 2.2  # < 0 faces away from the light
    dark = np.clip(-signed, 0, 1) * field.land
    light = np.clip(signed, 0, 1) * 0.35 * field.land
    alpha = np.clip((dark + light) * ink.shade, 0, 1)
    mix = (light > dark)[..., None].astype(np.float32)
    rgb = (
        np.array(ink.shade_dark, np.float32) * (1 - mix)
        + np.array(ink.shade_light, np.float32) * mix
    )
    return Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), "RGBA")
