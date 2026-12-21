"""Lamplit's terrain relief: soft hill shading on the land and a sounded sea, baked edge to edge.

`build_map_looks.py` composites `relief_image` into Lamplit's `background.webp`, over the paper
SVG (sea, coast rings, land, graticule) and under the province fills. It reads the shared field
(`map_topo.py`) and paints, at one cell per map unit:

- land: hill shading lit from four directions around the north-west (so no one light makes a
  range look like a trench), shadows in umber and lit slopes in ivory, and high ground lifted a
  little towards ivory, so the ranges read without a contour line;
- sea: a depth tint, cool slate over the shelves and near-black over the deep ocean, the sea
  floor's own relief shaded faintly, and a fine engraved water-lining in brass;
- the sheet: a faint, even paper tooth.

Nothing fades at the sheet's edge (no vignette): the board's edge is not the paper's edge, so
the texture runs to every border of the map (#811). The tooth is seeded, so a rebuild with no
change here changes no file.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from map_topo import TopoField
from map_topo import _blur as blur
from PIL import Image

Rgb = tuple[int, int, int]


@dataclass(frozen=True)
class ReliefInk:
    """The colours and strengths of one look's relief."""

    shadow: Rgb  # land shadows and the sea floor's
    light: Rgb  # lit slopes, high ground and the tooth's light grains
    shelf: Rgb  # shallow water
    deep: Rgb  # the open ocean
    lining: Rgb  # the engraved water-lines
    shade_dark: float = 0.48
    shade_light: float = 0.2
    height_lift: float = 0.1
    shelf_tint: float = 0.5
    deep_tint: float = 0.6
    lining_opacity: float = 0.07
    lining_spacing: float = 4.0  # map units between water-lines
    tooth: float = 0.025
    seed: int = 1901


# Vertical exaggeration, map units of rise per 1000 m; and the lights, (azimuth, weight).
EXAGGERATION = 7.0
LIGHTS = ((225.0, 0.2), (270.0, 0.25), (315.0, 0.35), (360.0, 0.2))
ALTITUDE = 45.0


def multi_shade(relief: np.ndarray) -> np.ndarray:
    """How much brighter (> 0) or darker (< 0) than flat ground each cell is, under `LIGHTS`."""
    gy, gx = np.gradient(relief)
    norm = np.sqrt(gx * gx + gy * gy + 1)
    alt = math.radians(ALTITUDE)
    lz = math.sin(alt)
    out = np.zeros_like(relief)
    for azimuth, weight in LIGHTS:
        a = math.radians(azimuth)
        lx, ly = math.cos(alt) * math.sin(a), -math.cos(alt) * math.cos(a)
        out += weight * ((-gx * lx - gy * ly + lz) / norm - lz)
    return out


def composite(layers: list[tuple[Rgb, np.ndarray]]) -> Image.Image:
    """Flat colours with per-cell alpha, painted in order onto a transparent sheet."""
    h, w = layers[0][1].shape
    rgb = np.zeros((h, w, 3), np.float32)
    alpha = np.zeros((h, w), np.float32)
    for colour, layer in layers:
        a = np.clip(layer, 0, 1)
        out = a + alpha * (1 - a)
        rgb = (np.array(colour, np.float32) * a[..., None] + rgb * (alpha * (1 - a))[..., None]) / (
            np.maximum(out, 1e-6)[..., None]
        )
        alpha = out
    return Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), "RGBA")


def relief_image(field: TopoField, ink: ReliefInk) -> Image.Image:
    """The relief as RGBA, one pixel per map unit, to composite over the paper."""
    land = field.land
    sea = 1 - land
    h, w = land.shape

    lit = multi_shade(blur(field.metres, 1.6) / 1000 * EXAGGERATION) * 2.4
    land_dark = np.clip(-lit, 0, 1) * ink.shade_dark * land
    land_light = np.clip(lit, 0, 1) * ink.shade_light * land
    lift = np.clip(field.height, 0, 1) ** 1.2 * ink.height_lift * land

    depth = blur(field.depth, 1.5)
    shelf = np.clip(1 - depth / 0.35, 0, 1) ** 1.5 * ink.shelf_tint * sea
    deep = np.clip((blur(field.depth, 12.0) - 0.3) / 0.6, 0, 1) * ink.deep_tint * sea
    floor = multi_shade(blur(field.depth, 2.0) * -6.0) * 2.0
    floor_dark = np.clip(-floor, 0, 1) * 0.22 * sea
    floor_light = np.clip(floor, 0, 1) * 0.08 * sea
    rows = np.arange(h, dtype=np.float32)[:, None] / ink.lining_spacing
    lining = ((np.cos(rows * 2 * math.pi) * 0.5 + 0.5) ** 6 * ink.lining_opacity) * sea

    rng = np.random.default_rng(ink.seed)
    tooth = blur(rng.random((h, w), dtype=np.float32), 0.6)
    tooth = (tooth - tooth.mean()) / tooth.std()

    return composite(
        [
            (ink.shelf, shelf),
            (ink.deep, deep),
            (ink.shadow, floor_dark),
            (ink.light, floor_light),
            (ink.lining, np.broadcast_to(lining, (h, w))),
            (ink.light, lift),
            (ink.shadow, land_dark),
            (ink.light, land_light),
            (ink.shadow, np.clip(-tooth, 0, None) * ink.tooth),
            (ink.light, np.clip(tooth, 0, None) * ink.tooth * 0.7),
        ]
    )
