"""The light on the terrain: hill shading with soft shadows, and texture shading, which draws
every ridge and valley, so a lowland reads beside the Alps. Fields are one float32 plane each."""

from __future__ import annotations

import math
from dataclasses import dataclass

import cv2
import numba as nb
import numpy as np

from map_table.board import Board, blur
from map_table.terrain import ground

# Lamps as (degrees clockwise from north, share). One lamp hides ridges that run toward it.
LAMPS = ((315, 0.5), (270, 0.22), (0, 0.18), (225, 0.10))
ALTITUDE = 42.0
SEA_LAMPS = ((315, 0.6), (270, 0.2), (0, 0.2))
SEA_ALTITUDE = 48.0


@nb.njit(parallel=True, fastmath=True, cache=True)
def _lit(heights, azimuth, altitude):
    """How squarely each cell faces a lamp."""
    height, width = heights.shape
    a, e = math.radians(azimuth), math.radians(altitude)
    lx, ly, lz = math.cos(e) * math.sin(a), -math.cos(e) * math.cos(a), math.sin(e)
    out = np.empty((height, width), np.float32)
    for y in nb.prange(height):
        above, below = max(y - 1, 0), min(y + 1, height - 1)
        for x in range(width):
            left, right = max(x - 1, 0), min(x + 1, width - 1)
            gx = (heights[y, right] - heights[y, left]) / (right - left)
            gy = (heights[below, x] - heights[above, x]) / (below - above)
            facing = (-gx * lx - gy * ly + lz) / math.sqrt(gx * gx + gy * gy + 1)
            out[y, x] = facing if facing > 0 else 0
    return out


@nb.njit(parallel=True, fastmath=True, cache=True)
def _sunlit(heights, azimuth, altitude, softness, reach):
    """0 in full shadow, 1 in full light, with an edge `softness` (tangent units) wide."""
    height, width = heights.shape
    a = math.radians(azimuth)
    dx, dy = math.sin(a), -math.cos(a)
    slope = math.tan(math.radians(altitude))
    out = np.empty((height, width), np.float32)
    for y in nb.prange(height):
        for x in range(width):
            z = heights[y, x]
            worst = -1e9
            step = 1.0
            for _ in range(reach):
                px, py = x + dx * step, y + dy * step
                if px < 0 or py < 0 or px >= width - 1 or py >= height - 1:
                    break
                ix, iy = int(px), int(py)
                fx, fy = px - ix, py - iy
                top = heights[iy, ix] * (1 - fx) + heights[iy, ix + 1] * fx
                low = heights[iy + 1, ix] * (1 - fx) + heights[iy + 1, ix + 1] * fx
                over = (top * (1 - fy) + low * fy - z) / step - slope
                if over > worst:
                    worst = over
                step += 1.0 + step * 0.06
            light = 0.5 - worst / (2 * softness)
            out[y, x] = min(max(light, 0.0), 1.0)
    return out


@nb.njit(parallel=True, fastmath=True, cache=True)
def _open_sky(heights, reach, directions):
    """How much of the sky each cell sees, 1 on open ground: soft shade in valleys."""
    height, width = heights.shape
    out = np.zeros((height, width), np.float32)
    for y in nb.prange(height):
        for x in range(width):
            z = heights[y, x]
            seen = 0.0
            for d in range(directions):
                a = 2 * math.pi * (d + 0.5) / directions
                dx, dy = math.cos(a), math.sin(a)
                best = 0.0
                step = 1.0
                while step < reach:
                    ix, iy = int(x + dx * step + 0.5), int(y + dy * step + 0.5)
                    if ix < 0 or iy < 0 or ix >= width or iy >= height:
                        break
                    rise = (heights[iy, ix] - z) / step
                    if rise > best:
                        best = rise
                    step *= 1.45
                seen += 1 - best / math.sqrt(1 + best * best)
            out[y, x] = seen / directions
    return out


def _texture(heights: np.ndarray, detail: float) -> np.ndarray:
    """Leland Brown's texture shading: a fractional Laplacian, which lifts every size of ridge."""
    height, width = heights.shape
    rows, columns = cv2.getOptimalDFTSize(height + 200), cv2.getOptimalDFTSize(width + 200)
    padded = cv2.copyMakeBorder(
        heights, 100, rows - height - 100, 100, columns - width - 100, cv2.BORDER_REFLECT
    )
    waves = np.hypot(np.fft.rfftfreq(columns)[None], np.fft.fftfreq(rows)[:, None])
    spectrum = np.fft.rfft2(padded) * waves**detail
    lifted = np.fft.irfft2(spectrum, s=padded.shape)
    return lifted[100 : 100 + height, 100 : 100 + width].astype(np.float32)


@dataclass
class Relief:
    light: np.ndarray  # hill shading with shadows; 1 on flat ground
    texture: np.ndarray  # -1 in valleys to 1 on ridges
    metres: np.ndarray  # above sea level
    depth: np.ndarray  # of the sea
    floor: np.ndarray  # shading of the sea floor; 1 where flat


def relief(board: Board) -> Relief:
    metres, depth = ground(board)
    k = board.scale / 2
    heights = metres / 1000 * 7.5 * k
    heights = 0.5 * blur(heights, 2.0 * k) + 0.5 * blur(heights, 0.6 * max(k, 1))
    lit = sum(share * _lit(heights, azimuth, ALTITUDE) for azimuth, share in LAMPS)
    sun = _sunlit(heights, 315, 30, 0.35, int(60 * k))
    sky = _open_sky(heights, int(40 * k), 16)
    lit = lit / math.sin(math.radians(ALTITUDE)) * (0.6 + 0.4 * sun) * (0.45 + 0.55 * sky**1.4)
    del sun, sky, heights

    # Texture on compressed heights, so a rise of 200 m reads beside one of 3,000 m.
    land = board.land
    squeezed = np.where(land, (metres + 20) ** 0.55, 20**0.55).astype(np.float32)
    texture = _texture(blur(squeezed, 0.5 * k + 0.1), 0.8)
    power = blur(np.where(land, texture**2, 0).astype(np.float32), 30 * k)
    around = np.maximum(blur(land.astype(np.float32), 30 * k), 0.05)
    spread = np.sqrt(power / around) + 0.35 * texture[land].std()
    texture = np.where(land, np.tanh(texture / spread * 0.7), 0).astype(np.float32)

    floor = np.where(land, 0, (depth + 1) ** 0.8).astype(np.float32)
    floor = -blur(floor, 2.2 * k) / 1000 * 16 * k
    floor = sum(share * _lit(floor, azimuth, SEA_ALTITUDE) for azimuth, share in SEA_LAMPS)
    return Relief(
        light=np.clip(lit, 0, 2).astype(np.float32),
        texture=texture,
        metres=metres,
        depth=depth,
        floor=np.clip(floor / math.sin(math.radians(SEA_ALTITUDE)), 0, 2).astype(np.float32),
    )
