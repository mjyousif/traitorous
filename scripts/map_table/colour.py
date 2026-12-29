"""Colours in Oklab, whole pictures at once: float32 pictures of (lightness, a, b), hex in and out.

Mixing in Oklab keeps a shaded colour from turning grey or muddy, which mixing in sRGB does.
"""

from __future__ import annotations

import numba as nb
import numpy as np

_TO_LMS = np.array(
    [
        [0.4122214708, 0.5363325363, 0.0514459929],
        [0.2119034982, 0.6806995451, 0.1073969566],
        [0.0883024619, 0.2817188376, 0.6299787005],
    ]
)
_TO_LAB = np.array(
    [
        [0.2104542553, 0.7936177850, -0.0040720468],
        [1.9779984951, -2.4285922050, 0.4505937099],
        [0.0259040371, 0.7827717662, -0.8086757660],
    ]
)


def lab(colour: str) -> np.ndarray:
    """One `#rrggbb` colour as Oklab."""
    srgb = np.array([int(colour[i : i + 2], 16) / 255 for i in (1, 3, 5)])
    linear = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
    return (_TO_LAB @ np.cbrt(_TO_LMS @ linear)).astype(np.float32)


@nb.njit(fastmath=True, cache=True)
def _byte(linear):
    if linear <= 0:
        return 0
    if linear >= 1:
        return 255
    srgb = 12.92 * linear if linear <= 0.0031308 else 1.055 * linear ** (1 / 2.4) - 0.055
    return int(srgb * 255 + 0.5)


@nb.njit(parallel=True, fastmath=True, cache=True)
def to_rgb(picture):
    """An Oklab picture as 8-bit sRGB."""
    height, width, _ = picture.shape
    out = np.empty((height, width, 3), np.uint8)
    for y in nb.prange(height):
        for x in range(width):
            lightness, a, b = picture[y, x, 0], picture[y, x, 1], picture[y, x, 2]
            long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
            mid = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
            short = (lightness - 0.0894841775 * a - 1.2914855480 * b) ** 3
            out[y, x, 0] = _byte(4.0767416621 * long - 3.3077115913 * mid + 0.2309699292 * short)
            out[y, x, 1] = _byte(-1.2684380046 * long + 2.6097574011 * mid - 0.3413193965 * short)
            out[y, x, 2] = _byte(-0.0041960863 * long - 0.7034186147 * mid + 1.7076147010 * short)
    return out


@nb.njit(parallel=True, fastmath=True, cache=True)
def _mix(picture, colour, amount):
    height, width, _ = picture.shape
    for y in nb.prange(height):
        for x in range(width):
            t = amount[y, x]
            if t > 0:
                for c in range(3):
                    picture[y, x, c] += (colour[c] - picture[y, x, c]) * t


def mix(picture: np.ndarray, colour: str, amount: np.ndarray) -> None:
    """Move a picture toward one colour, in place. `amount` is 0..1 for each pixel."""
    _mix(picture, lab(colour), amount.astype(np.float32))
