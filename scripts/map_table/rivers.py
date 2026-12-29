"""Rivers and lakes from Natural Earth (public domain), carried onto the board by the same warp as
the terrain, so they run in its valleys."""

from __future__ import annotations

import json
import math
from functools import cache

import cv2
import numpy as np
from map_art import HEIGHT, WIDTH
from map_topo import TILES_X, TILES_Y
from map_topo import ZOOM as WARP_ZOOM
from scipy.interpolate import LinearNDInterpolator

from map_table.board import Board, warp
from map_table.terrain import cached

SOURCE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson"
# Longitude and latitude around the board: west, south, east, north.
AROUND = (-32, 22, 66, 76)
# Width in map units by how far out a river still matters (Natural Earth's `scalerank`), widest first.
WIDTHS = ((4, 0.95), (6, 0.55), (7, 0.34))
# A river that jumps this far between two points has left the part of the world the board shows.
LONGEST_STEP = 60


def _features(name: str) -> list[dict]:
    return json.loads(cached(f"{name}.geojson", f"{SOURCE}/{name}.geojson"))["features"]


def _lines(geometry: dict | None) -> list[list]:
    """A feature's lines, or the outer ring of each of its areas."""
    kind, coordinates = (geometry["type"], geometry["coordinates"]) if geometry else ("", [])
    if kind == "LineString":
        return [coordinates]
    if kind == "MultiLineString":
        return coordinates
    if kind == "Polygon":
        return coordinates[:1]
    return [area[0] for area in coordinates] if kind == "MultiPolygon" else []


@cache
def _to_board() -> LinearNDInterpolator:
    """From a pixel of the zoom 5 mosaic back to the board."""
    across, down = warp()
    y, x = np.mgrid[0:HEIGHT:5, 0:WIDTH:5]
    real = np.stack([across[y, x].ravel(), down[y, x].ravel()], 1)
    return LinearNDInterpolator(real, np.stack([x.ravel() + 0.5, y.ravel() + 0.5], 1).astype(float))


def _carry(line: list) -> np.ndarray | None:
    """A line of longitudes and latitudes on the board (NaN off it), or None when far away."""
    lon, lat = np.asarray(line, float)[:, :2].T
    west, south, east, north = AROUND
    if lon.max() < west or lon.min() > east or lat.max() < south or lat.min() > north:
        return None
    world = 256 * 2**WARP_ZOOM
    phi = np.radians(np.clip(lat, -84, 84))
    x = (lon + 180) / 360 * world - TILES_X.start * 256
    y = (1 - np.log(np.tan(phi) + 1 / np.cos(phi)) / math.pi) / 2 * world - TILES_Y.start * 256
    return _to_board()(np.stack([x, y], 1))


@cache
def _rivers() -> list[tuple[int, np.ndarray]]:
    """(rank, points) for every stretch of river on the board. The European file is the finer one."""
    found = []
    for name, extra in (("ne_10m_rivers_lake_centerlines", 0), ("ne_10m_rivers_europe", 2)):
        for feature in _features(name):
            if "Lake" in (feature["properties"].get("featurecla") or ""):
                continue
            for line in _lines(feature["geometry"]):
                points = _carry(line)
                if points is None:
                    continue
                on_board = ~np.isnan(points[:, 0])
                breaks = np.flatnonzero(np.diff(on_board.astype(int))) + 1
                for run in np.split(points, breaks):
                    if len(run) > 1 and not np.isnan(run[0, 0]):
                        rank = feature["properties"].get("scalerank", 9) + extra
                        found.append((rank, run))
    return found


@cache
def _lakes() -> list[np.ndarray]:
    found = []
    for name in ("ne_10m_lakes", "ne_10m_lakes_europe"):
        for feature in _features(name):
            about = feature["properties"]
            # Reservoirs were dammed after 1901.
            if "eservoir" in f"{about.get('featurecla')}{about.get('name')}":
                continue
            for line in _lines(feature["geometry"]):
                points = _carry(line)
                if points is not None and len(points) > 5 and not np.isnan(points).any():
                    found.append(points)
    return found


def rivers_and_lakes(board: Board) -> tuple[np.ndarray, np.ndarray]:
    """How much of each pixel is river, and how much is lake."""
    scale = board.scale * 2
    rivers = np.zeros((board.height * 2, board.width * 2), np.uint8)
    lakes = np.zeros_like(rivers)
    fixed = lambda points: np.round(points * scale * 16).astype(np.int32)  # noqa: E731
    for rank, line in _rivers():
        width = next((width for least, width in WIDTHS if rank <= least), None)
        x, y = line.T
        inside = line[(x > 3) & (x < WIDTH - 5) & (y > 3) & (y < HEIGHT - 4)]
        if width is None or len(inside) < 2:
            continue
        if np.hypot(*np.diff(inside, axis=0).T).max() > LONGEST_STEP:
            continue
        pixels = width * scale
        ink = 255 if pixels >= 1 else int(255 * pixels)
        cv2.polylines(rivers, [fixed(inside)], False, ink, max(1, round(pixels)), cv2.LINE_AA, 4)
    for lake in _lakes():
        cv2.fillPoly(lakes, [fixed(lake)], 255, cv2.LINE_AA, 4)
    size = (board.width, board.height)
    rivers, lakes = (cv2.resize(a, size, interpolation=cv2.INTER_AREA) for a in (rivers, lakes))
    return rivers.astype(np.float32) / 255, lakes.astype(np.float32) / 255
