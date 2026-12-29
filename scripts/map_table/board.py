"""The board's shapes as rasters at any scale: which pixels are land, and how far they are from
the coast. Coordinates are map units, the ones `geometry.json` uses."""

from __future__ import annotations

import json
from functools import cache

import cv2
import numpy as np
from map_art import HEIGHT, PACK, WIDTH, flatten, parse_path, province_centres
from map_topo import _cached_warp, terrain_mosaic

GEOMETRY = json.loads((PACK / "geometry.json").read_text(encoding="utf-8"))
PROVINCES = json.loads((PACK / "nodes.json").read_text(encoding="utf-8"))["provinces"]
SEAS = sorted(p for p in GEOMETRY["provinces"] if PROVINCES[p]["type"] == "SEA")
LANDS = sorted(p for p in GEOMETRY["provinces"] if PROVINCES[p]["type"] != "SEA")

# Gaps between province shapes smaller than this (square map units) belong to the province beside.
SLIVER = 60


def outlines(path: str) -> list[np.ndarray]:
    """A path's closed outlines as point lists."""
    return [np.array(line, np.float64) for line in flatten(parse_path(path)) if len(line) > 2]


def island_outlines() -> list[np.ndarray]:
    """Land no province holds: Iceland, Ireland, Corsica and the other small islands."""
    found = []
    for shape in GEOMETRY["impassableShapes"]:
        if shape["kind"] == "polygon":
            numbers = [float(v) for v in shape["geometry"].replace(",", " ").split()]
            found.append(np.array(numbers).reshape(-1, 2))
        else:
            found.extend(outlines(shape["geometry"]))
    return found


def blur(field: np.ndarray, radius: float) -> np.ndarray:
    return cv2.GaussianBlur(field, (0, 0), radius, borderType=cv2.BORDER_REPLICATE)


def smooth(x, low: float, high: float) -> np.ndarray:
    """0 below `low`, 1 above `high`, eased between."""
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def _distance(mask: np.ndarray) -> np.ndarray:
    """Pixels from each set pixel to the nearest clear one."""
    kind = cv2.DIST_L2, cv2.DIST_MASK_PRECISE
    return cv2.distanceTransform(mask.astype(np.uint8), *kind).astype(np.float32)


def _fill(image: np.ndarray, lines: list[np.ndarray], scale: float, value: int) -> None:
    shift = 6
    points = [np.round(line * scale * 64 - 32).astype(np.int32) for line in lines]
    cv2.fillPoly(image, points, value, cv2.LINE_8, shift)


def _land(scale: int) -> np.ndarray:
    """True on land, `scale` pixels to a map unit, hard-edged."""
    # 0 nothing, 1 sea, 2 land. Seas first, so a coast belongs to the land.
    kinds = np.zeros((HEIGHT * scale, WIDTH * scale), np.uint8)
    for value, group in ((1, SEAS), (2, LANDS)):
        for province in group:
            _fill(kinds, outlines(GEOMETRY["provinces"][province]["path"]), scale, value)
    # The province shapes stop a hair short of the right edge: carry them to it.
    right = round((WIDTH - 2.5) * scale)
    kinds[:, right:] = kinds[:, right - 1 : right]
    count, parts, stats, _ = cv2.connectedComponentsWithStats(
        (kinds == 0).astype(np.uint8), connectivity=4
    )
    small = [i for i in range(1, count) if stats[i, cv2.CC_STAT_AREA] < SLIVER * scale**2]
    if small:
        gap = np.isin(parts, small)
        _, nearest = cv2.distanceTransformWithLabels(
            gap.astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL
        )
        kind_of = np.zeros(nearest.max() + 1, np.uint8)
        kind_of[nearest[~gap]] = kinds[~gap]
        kinds[gap] = kind_of[nearest[gap]]
    for line in island_outlines():
        _fill(kinds, [line], scale, 2)
    return kinds == 2


class Board:
    """The board at `scale` pixels to a map unit."""

    def __init__(self, scale: int):
        self.scale = scale
        self.width, self.height = WIDTH * scale, HEIGHT * scale
        self.shape = (self.height, self.width)
        # Drawn at twice the size, so edges come out smooth.
        fine = _land(scale * 2)
        self.land = fine[::2, ::2].copy()
        self.cover = self._shrink(fine.astype(np.float32))  # 0..1, smooth at the coast
        self.inland = self._shrink(_distance(fine)) / (scale * 2)  # map units from the coast
        self.offshore = self._shrink(_distance(~fine)) / (scale * 2)

    def _shrink(self, fine: np.ndarray) -> np.ndarray:
        return cv2.resize(fine, (self.width, self.height), interpolation=cv2.INTER_AREA)

    def grid(self) -> tuple[np.ndarray, np.ndarray]:
        """Each pixel's place in cells of a one-per-unit raster."""
        x = (np.arange(self.width, dtype=np.float32) + 0.5) / self.scale - 0.5
        y = (np.arange(self.height, dtype=np.float32) + 0.5) / self.scale - 0.5
        return np.meshgrid(x, y)

    def carry(self, field: np.ndarray, cubic: bool = False) -> np.ndarray:
        """A field with one cell to a map unit, brought to this board's scale."""
        how = cv2.INTER_CUBIC if cubic else cv2.INTER_LINEAR
        return cv2.remap(field, *self.grid(), how, borderMode=cv2.BORDER_REPLICATE)


@cache
def warp() -> tuple[np.ndarray, np.ndarray]:
    """For each map unit, its pixel in the zoom-5 terrain mosaic (`map_topo.board_to_mosaic`)."""
    land = _land(1).astype(np.float32)
    # The board's edges are never a coast.
    land[:, -1], land[:, 0] = land[:, -2], land[:, 1]
    land[-1], land[0] = land[-2], land[1]
    return _cached_warp(province_centres(), land, terrain_mosaic())
