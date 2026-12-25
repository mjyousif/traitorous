"""The two pictures of the Map Table: the sea (with the land nobody holds), and the light the app
lays over the owners' colours (`landPaint.ts`)."""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from map_table.board import Board, blur, smooth
from map_table.colour import lab, mix, to_rgb
from map_table.relief import Relief
from map_table.terrain import noise

# Depth lines in the sea: metres, and how strongly each is drawn.
SOUNDINGS = (
    (60, 0.5), (120, 0.8), (200, 1.0), (500, 0.7), (1000, 0.9), (2000, 0.8), (3000, 0.7),
    (4000, 0.6),
)  # fmt: skip
# Ripples along the coast: map units offshore, and strength.
RIPPLES = ((3.2, 0.5), (6.2, 0.30), (10.2, 0.17))


@dataclass(frozen=True)
class Ink:
    """A colour and how much of it to lay on."""

    colour: str
    amount: float


@dataclass(frozen=True)
class Tones:
    """One look's colours. The powers' own are in `manifest.json`: the app paints those."""

    # Land nobody holds, the same as the look's `neutralFill` and `impassableFill`.
    bare: str
    # The grey the light on the land is worked out from, about as light as the powers' colours.
    grey: str
    # How much of the terrain shows, 0 to 1: this is a map of countries first, so only a hint.
    terrain: float
    # How hard shadows and lit slopes bear on the colour, and how much the ridges and valleys do.
    shadow: float
    lit: float
    texture: float
    grain: float
    # Lamplight caught by the ridges.
    rub: float
    warm: float
    cool: float
    river: Ink
    lake: Ink
    # Shelf, middle and deep water, then how much the sea floor's shape and the grain show.
    shelf: str
    middle: str
    deep: str
    floor: float
    sea_grain: float
    sounding: Ink
    glow: Ink  # shallow water along the coast
    cast: Ink  # the land's shadow on the sea
    ripple: Ink
    border: Ink  # the glow around the sea borders


DARK = Tones(
    bare="#3f3226",
    grey="#4c4c4c",
    terrain=0.12,
    shadow=0.60,
    lit=0.85,
    texture=0.135,
    grain=0.026,
    rub=0.32,
    warm=0.075,
    cool=0.018,
    river=Ink("#0e2029", 0.62),
    lake=Ink("#11293a", 0.88),
    shelf="#0f2431",
    middle="#0b1a26",
    deep="#091520",
    floor=0.06,
    sea_grain=0.002,
    sounding=Ink("#4b7a8c", 0.02),
    glow=Ink("#3f7586", 0.24),
    cast=Ink("#010407", 0.08),
    ripple=Ink("#74a5b1", 0.06),
    border=Ink("#5d93a5", 0.34),
)

# Bare land is earth, not cream, so it cannot pass for snow.
LIGHT = Tones(
    bare="#c8b592",
    grey="#c8c8c8",
    terrain=0.12,
    shadow=0.40,
    lit=0.30,
    texture=0.055,
    grain=0.012,
    rub=0,
    warm=0.015,
    cool=0.022,
    river=Ink("#8fabaf", 0.72),
    lake=Ink("#b9cbc8", 0.90),
    shelf="#7496a6",
    middle="#628598",
    deep="#597c91",
    floor=0.04,
    sea_grain=0.001,
    sounding=Ink("#9dbcc6", 0.02),
    glow=Ink("#dee9e9", 0.22),
    cast=Ink("#2c414f", 0.06),
    ripple=Ink("#d3e3e4", 0.04),
    border=Ink("#d9e8ea", 0.36),
)


def _land(board: Board, relief: Relief, tones: Tones, colour: str, waters) -> np.ndarray:
    """All the land in one colour, worked into the terrain, with its rivers and lakes."""
    light, texture = relief.light, relief.texture
    grain = noise(board, 70, 3, 6, 0.6)
    lightness, a, b = (np.full(board.shape, v, np.float32) for v in lab(colour))
    # Paint pools in the valleys and wears thin on the ridges.
    a, b = a * (1 - 0.24 * texture), b * (1 - 0.24 * texture)
    shade = np.where(
        light < 1, np.maximum(light, 0.02) ** tones.shadow, 1 + (light - 1) * tones.lit
    )
    shade = shade * (1 + texture * tones.texture) * (1 + tones.grain * grain)
    lightness = lightness * shade
    bright, dim = np.clip(shade - 1, 0, 0.6), np.clip(1 - shade, 0, 1)
    if tones.rub:
        rubbed = np.clip(texture - 0.35, 0, 1) * np.clip(light, 0, 1.2) * 0.20
        lightness += (0.72 - lightness) * rubbed * tones.rub
        a = a + bright * 0.012
    b = b + bright * tones.warm - dim * tones.cool
    out = np.stack([lightness, a * (1 - 0.28 * dim), b * (1 - 0.18 * dim)], -1).astype(np.float32)
    rivers, lakes = waters
    ashore = smooth(board.inland, 0, 1.2)
    mix(out, tones.river.colour, rivers * tones.river.amount * ashore)
    mix(out, tones.lake.colour, lakes * tones.lake.amount * ashore)
    return out


def _line(board: Board, distance: np.ndarray, width: float) -> np.ndarray:
    """A smooth line `width` map units wide where `distance` is 0."""
    return np.clip((width / 2 - distance) * board.scale + 0.5, 0, 1)


def _sea(board: Board, relief: Relief, tones: Tones) -> np.ndarray:
    grain = noise(board, 160, 9, 6, 0.55)
    deepness = np.sqrt(np.clip(relief.depth, 0, 5200) / 5200)
    out = np.empty((*board.shape, 3), np.float32)
    out[:] = lab(tones.shelf)
    mix(out, tones.middle, smooth(deepness, 0.10, 0.50))
    mix(out, tones.deep, smooth(deepness, 0.45, 1.0))
    out[..., 0] *= 1 + (relief.floor - 1) * tones.floor + tones.sea_grain * grain

    depth = blur(relief.depth, 1.2 * board.scale)
    down, across = np.gradient(depth)
    steep = np.hypot(across, down) + 1e-3
    lines = np.zeros(board.shape, np.float32)
    for level, strength in SOUNDINGS:
        lines = np.maximum(
            lines, strength * np.clip(1 - np.abs(depth - level) / steep / 0.75, 0, 1)
        )
    lines *= smooth(steep, 0.15, 0.8) * smooth(board.offshore, 3, 9)
    mix(out, tones.sounding.colour, lines * tones.sounding.amount)

    offshore = board.offshore
    near = np.exp(-offshore / 4.5) * 0.55 + np.exp(-offshore / 20) * 0.22
    mix(out, tones.glow.colour, near * tones.glow.amount)
    move = np.float32([[1, 0, 2.4 * board.scale], [0, 1, 3.0 * board.scale]])
    shadow = cv2.warpAffine(
        blur(board.cover, 1.8 * board.scale),
        move,
        (board.width, board.height),
        borderMode=cv2.BORDER_REPLICATE,
    )
    mix(out, tones.cast.colour, np.clip(shadow, 0, 1) * tones.cast.amount)
    for reach, strength in RIPPLES:
        ripple = _line(board, np.abs(offshore - reach), 0.5) * strength
        mix(out, tones.ripple.colour, ripple * tones.ripple.amount)
    return out


def _border_glow(board: Board, borders: list[np.ndarray]) -> np.ndarray:
    """The light around the sea borders, 0..1. The lines themselves are drawn sharp by the app."""
    clear = np.full(board.shape, 255, np.uint8)
    for line in borders:
        points = np.round((line * board.scale - 0.5) * 64).astype(np.int32)
        cv2.polylines(clear, [points], False, 0, 1, cv2.LINE_8, 6)
    away = cv2.distanceTransform(clear, cv2.DIST_L2, 5) / board.scale
    return np.exp(-((away / 3.2) ** 2)) * 0.35 + np.exp(-((away / 9.0) ** 1.5)) * 0.65


def background(
    board: Board, relief: Relief, tones: Tones, waters, sea_borders: list[np.ndarray]
) -> np.ndarray:
    """The sea, and the land in the colour of land nobody holds, as 8-bit sRGB."""
    out = _sea(board, relief, tones)
    land = _land(board, relief, tones, tones.bare, waters)
    flat = np.float32(lab(tones.bare))
    land = flat + (land - flat) * tones.terrain
    out += (land - out) * board.cover[..., None]
    glow = _border_glow(board, sea_borders) * tones.border.amount * (1 - board.cover)
    mix(out, tones.border.colour, glow)
    return to_rgb(out)


def light(board: Board, relief: Relief, tones: Tones, waters) -> np.ndarray:
    """What the terrain does to a flat colour, for blending in hard light: 128 changes nothing."""
    grey = int(tones.grey[1:3], 16) / 255
    shaded = to_rgb(_land(board, relief, tones, tones.grey, waters)).astype(np.float32) / 255
    darker = shaded / grey / 2
    lighter = 1 - (1 - shaded) / (2 * (1 - grey))
    plate = 0.5 + (np.where(shaded <= grey, darker, lighter) - 0.5) * tones.terrain
    plate[~board.land] = 0.5
    return np.clip(plate * 255 + 0.5, 0, 255).astype(np.uint8)
