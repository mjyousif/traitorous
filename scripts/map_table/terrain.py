"""The height of the land and the depth of the sea, on the board, about 600 m to a tile pixel.

The ground is the same as Lamplit's (`map_topo.py`): Terrain Tiles carried onto the board by the
warp that matches the real coasts to the board's. These are the zoom 7 tiles, four times as fine,
because a close-up shows them at up to four pixels to a map unit.
"""

from __future__ import annotations

import urllib.request
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
from map_art import HEIGHT, WIDTH
from map_topo import TILE_URL, TILES_X, TILES_Y, _tile_cache
from PIL import Image

from map_table.board import Board, blur, warp

ZOOM = 7
FINER = 4  # zoom 7 pixels in a zoom 5 one
# The zoom 5 tiles of `map_topo.py`, and what lies around them, so no edge shows.
COLUMNS = range((TILES_X.start - 5) * FINER, (TILES_X.stop + 3) * FINER)
ROWS = range((TILES_Y.start - 2) * FINER, TILES_Y.stop * FINER)
LEFT = 5 * FINER * 256
TOP = 2 * FINER * 256


def cached(name: str, url: str) -> bytes:
    """A file from the network, fetched once into the terrain cache."""
    path = _tile_cache() / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(url, timeout=60) as response:  # noqa: S310 (fixed https URLs)
            path.write_bytes(response.read())
    return path.read_bytes()


def _mosaic() -> np.ndarray:
    """Metres above or below sea level over all the tiles."""
    out = np.zeros((len(ROWS) * 256, len(COLUMNS) * 256), np.float32)

    def place(tile: tuple[int, int]) -> None:
        x, y = tile
        name = f"{ZOOM}_{x}_{y}.png"
        cached(name, TILE_URL.format(z=ZOOM, x=x, y=y))
        with Image.open(_tile_cache() / name) as image:
            rgb = np.asarray(image.convert("RGB"), np.float32)
        top, left = (y - ROWS.start) * 256, (x - COLUMNS.start) * 256
        out[top : top + 256, left : left + 256] = (
            rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
        )

    with ThreadPoolExecutor(16) as pool:
        list(pool.map(place, [(x, y) for y in ROWS for x in COLUMNS]))
    return out


def _stretch() -> tuple[np.ndarray, np.ndarray]:
    """Tile pixels crossed by one map unit, along the least and the most stretched direction."""
    across, down = (blur(plane, 2.0) for plane in warp())
    a, b = np.gradient(across, axis=1) * FINER, np.gradient(across, axis=0) * FINER
    c, d = np.gradient(down, axis=1) * FINER, np.gradient(down, axis=0) * FINER
    turn = np.hypot((a + d) / 2, (c - b) / 2)
    skew = np.hypot((a - d) / 2, (c + b) / 2)
    return np.abs(turn - skew).astype(np.float32), (turn + skew).astype(np.float32)


def noise(board: Board, period: float, seed: int, octaves: int, gain: float) -> np.ndarray:
    """Smooth fractal noise, about -1..1. It belongs to the board, so every scale has the same."""
    out = np.zeros(board.shape, np.float32)
    strength, total = 1.0, 0.0
    for octave in range(octaves):
        cell = period / 2**octave
        if cell * board.scale < 1.6:
            break
        rng = np.random.default_rng(seed * 97 + octave)
        columns, rows = (
            int(np.ceil((WIDTH + 200) / cell)) + 6,
            int(np.ceil((HEIGHT + 200) / cell)) + 6,
        )
        values = rng.standard_normal((rows, columns)).astype(np.float32)
        step, start = 1 / (board.scale * cell), 100 / cell + 2
        matrix = np.array([[step, 0, start], [0, step, start]], np.float32)
        how = cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP
        size = (board.width, board.height)
        out += strength * cv2.warpAffine(
            values, matrix, size, flags=how, borderMode=cv2.BORDER_REFLECT
        )
        total += strength * strength
        strength *= gain
    return out / np.sqrt(max(total, 1e-6))


def _wide(board: Board, field: np.ndarray, radius: float) -> np.ndarray:
    """A blur of `radius` map units, done small when it is wide."""
    shrink = max(1, int(radius * board.scale // 6))
    if shrink == 1:
        return blur(field, radius * board.scale)
    small = cv2.resize(field, None, fx=1 / shrink, fy=1 / shrink, interpolation=cv2.INTER_AREA)
    small = blur(small, radius * board.scale / shrink)
    return cv2.resize(small, (board.width, board.height), interpolation=cv2.INTER_LINEAR)


def _spread(board, values, known, gap, reaches, least, share) -> np.ndarray:
    """Fill `gap` from the known values around it, near ones first. Returns what is left of it."""
    for reach in reaches:
        weight, total = _wide(board, known, reach), _wide(board, values * known, reach)
        found = gap & (weight > least)
        values[found] = total[found] / np.maximum(weight[found], 1e-6) * share
        gap = gap & ~found
    return gap


def _sample(mosaic, px, py, sharpness: float) -> np.ndarray:
    """The tiles at the given places, softened first."""
    softened = cv2.GaussianBlur(mosaic, (0, 0), sharpness)
    return cv2.remap(softened, px, py, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def ground(board: Board) -> tuple[np.ndarray, np.ndarray]:
    """(metres above sea level on land, metres of depth at sea) for every pixel."""
    mosaic = _mosaic()
    across, down = (board.carry(plane, cubic=True) for plane in warp())
    px, py = across * FINER - 0.5 + LEFT, down * FINER - 0.5 + TOP
    del across, down
    least, most = _stretch()

    # Coarser where the board squeezes the world into fewer pixels than the tiles have.
    crossed = board.carry(most) / board.scale
    raw = _sample(mosaic, px, py, 0.7)
    for sharpness, starts in ((1.6, 2.2), (3.2, 4.5), (6.4, 9.0)):
        t = np.clip((crossed - starts * 0.6) / (starts * 0.5), 0, 1)
        raw = raw * (1 - t) + _sample(mosaic, px, py, sharpness) * t
    del px, py, mosaic, crossed
    land = board.land
    real = raw > 0
    # The Caspian lowland is land below sea level, not sea.
    gx, gy = board.grid()
    real |= (gx > 1290) & (gy > 330) & (gy < 930) & (raw > -45)
    del gx, gy
    raw = np.where(real, np.maximum(raw, 1), raw).astype(np.float32)

    # Board land the real coast does not reach takes the height of the land around it.
    metres = np.where(real, raw, 0).astype(np.float32)
    known = (real & land).astype(np.float32)
    metres[_spread(board, metres, known, land & ~real, (4.0, 14.0, 40.0, 110.0), 0.05, 0.55)] = 120
    # The same for board sea where the real map has land.
    depth = np.where(raw < 0, -raw, 0).astype(np.float32)
    deep = (raw < 0).astype(np.float32)
    depth[_spread(board, depth, deep, ~land & (deep < 0.5), (3.0, 10.0, 30.0, 80.0), 0.03, 1)] = 200

    # Where the board stretches the world far more one way than the other, terrain turns to
    # streaks. There, keep the broad height and grow new detail, as rough as the ground around it.
    streak = np.clip((board.carry(most / np.maximum(least, 0.15)) - 2) / 2, 0, 1)
    streak = _wide(board, streak, 5.0)
    weight = np.maximum(_wide(board, land.astype(np.float32), 9.0), 0.05)
    broad = _wide(board, np.where(land, metres, 0).astype(np.float32), 9.0) / weight
    detail = np.where(land, (metres - broad) ** 2, 0).astype(np.float32)
    rough = np.sqrt(np.maximum(_wide(board, detail, 14.0), 0))
    grown = np.maximum(broad + rough * noise(board, 60, 5, 6, 0.6) * 0.55, 0)
    metres = np.where(land, metres * (1 - streak) + grown * streak, 0)
    weight = np.maximum(_wide(board, (~land).astype(np.float32), 7.0), 0.05)
    soft = _wide(board, np.where(land, 0, depth).astype(np.float32), 7.0) / weight
    depth = np.where(land, 0, depth * (1 - streak) + soft * streak)
    return np.maximum(metres, 0).astype(np.float32), depth.astype(np.float32)
