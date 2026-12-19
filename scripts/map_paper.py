"""The aged-paper texture baked into a look's `background.webp` (`build_map_looks.py`).

The sheet is toned like old paper: broad mottling where it has yellowed unevenly, fibres laid
in two directions, a few foxing spots, and edges browned by handling. Every part runs to the
four edges of the board at full strength, so the texture never stops short of the map's border
(#811): the browned margin darkens the paper under the grain instead of covering it.

It is two RGBA layers at the raster's own size (dark, then light), composited over the look's
rasterized background; nothing is filtered at run time.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from PIL import Image


@dataclass(frozen=True)
class Paper:
    dark: tuple[int, int, int]  # the shade of the browned and foxed parts
    light: tuple[int, int, int]  # the shade of the paler, less-toned parts
    fox: tuple[int, int, int]  # foxing spots: rust brown
    mottle: float = 0.16  # 0..1, how strong the broad uneven toning is
    fibre: float = 0.08  # 0..1, how strong the fibres are
    foxing: float = 0.35  # 0..1, how dark a foxing spot's centre is
    edge: float = 0.45  # 0..1, how brown the very edge of the sheet is
    edge_width: float = 0.045  # the browned margin's depth, as a share of the board's short side
    seed: int = 1901


def noise(rng: np.random.Generator, shape: tuple[int, int], cell: float) -> np.ndarray:
    """Smooth values in -1..1 that change over about `cell` pixels (scaled-up random grid)."""
    h, w = shape
    small = rng.random((max(2, round(h / cell) + 2), max(2, round(w / cell) + 2)), np.float32)
    img = Image.fromarray(small * 2 - 1, "F").resize((w, h), Image.Resampling.BICUBIC)
    return np.asarray(img, dtype=np.float32)


def octaves(rng: np.random.Generator, shape: tuple[int, int], cell: float, n: int) -> np.ndarray:
    """`n` layers of `noise`, each half the size and half the weight of the last, in about -1..1."""
    total = np.zeros(shape, np.float32)
    weight = 1.0
    norm = 0.0
    for _ in range(n):
        total += noise(rng, shape, cell) * weight
        norm += weight
        cell /= 2
        weight /= 2
    return total / norm


def fibres(rng: np.random.Generator, shape: tuple[int, int]) -> np.ndarray:
    """Fine fibres laid along the sheet over a fine grit, in about -1..1.

    Short streaks (a few pixels tall, a dozen long) come from fine noise stretched sideways;
    two such layers at different lengths keep them from lining up into a weave.
    """
    h, w = shape
    total = (rng.random(shape, np.float32) - 0.5) * 0.8
    for stretch, weight in ((7, 0.8), (16, 0.5)):
        small = Image.fromarray(rng.random((h // 2, max(2, w // stretch)), np.float32), "F")
        streaks = np.asarray(small.resize((w, h), Image.Resampling.BICUBIC), np.float32)
        total += (streaks - 0.5) * weight
    return total / 1.1


def foxing(rng: np.random.Generator, shape: tuple[int, int], count: int) -> np.ndarray:
    """0..1: a few soft, ragged spots of foxing, denser towards the edges like real damp damage."""
    h, w = shape
    spots = np.zeros(shape, np.float32)
    ragged = noise(rng, shape, 6) * 0.5 + 0.5
    for _ in range(count):
        # Skewed towards the margins: a uniform pick pushed outwards.
        x = w * (0.5 + 0.5 * np.sign(rng.random() - 0.5) * rng.random() ** 0.6)
        y = h * (0.5 + 0.5 * np.sign(rng.random() - 0.5) * rng.random() ** 0.6)
        r = rng.uniform(3, 16) * (h / 1357)
        x0, x1 = int(max(0, x - 3 * r)), int(min(w, x + 3 * r))
        y0, y1 = int(max(0, y - 3 * r)), int(min(h, y + 3 * r))
        if x1 <= x0 or y1 <= y0:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        d = np.hypot(xx - x, yy - y) / r
        spot = np.clip(1.2 - d * (0.7 + 0.6 * ragged[y0:y1, x0:x1]), 0, 1) ** 1.5
        spots[y0:y1, x0:x1] = np.maximum(spots[y0:y1, x0:x1], spot * rng.uniform(0.4, 1))
    return spots


def browned_edges(rng: np.random.Generator, shape: tuple[int, int], depth: float) -> np.ndarray:
    """0..1, 1 at the edge of the sheet: a margin browned by handling, its inner line uneven."""
    h, w = shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dist = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy))
    margin = depth * min(h, w) * (1 + 0.45 * noise(rng, shape, depth * min(h, w) * 1.6))
    t = np.clip(1 - dist / margin, 0, 1)
    # Corners are handled most: a little more brown where two edges meet.
    corner = np.clip(
        1 - np.hypot(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)) / (margin * 2.2), 0, 1
    )
    return np.clip(t**2.2 + corner**2 * 0.5, 0, 1)


def paper_layers(paper: Paper, size: tuple[int, int]) -> tuple[Image.Image, Image.Image]:
    """The aged-paper texture for a raster of `size` (w, h): a dark layer, then a light one."""
    w, h = size
    shape = (h, w)
    rng = np.random.default_rng(paper.seed)

    mottle = octaves(rng, shape, cell=h / 5, n=4)  # broad blotches of uneven yellowing
    fibre = fibres(rng, shape)
    spots = foxing(rng, shape, count=36)
    edge = browned_edges(rng, shape, paper.edge_width)

    tone = mottle * paper.mottle + fibre * paper.fibre  # + is paler paper, - is more toned
    dark = np.clip(-tone, 0, None) + edge * paper.edge
    light = np.clip(tone, 0, None) * (1 - edge * 0.6)

    dark_rgb = np.empty((h, w, 3), np.float32)
    dark_rgb[:] = paper.dark
    # Foxing reads as rust, not as shadow: tint the dark layer towards it where the spots are.
    fox_mix = np.clip(spots * 1.4, 0, 1)[..., None]
    dark_rgb = dark_rgb * (1 - fox_mix) + np.array(paper.fox, np.float32) * fox_mix
    dark_a = np.clip(dark + spots * paper.foxing, 0, 1)

    dark_img = np.dstack([dark_rgb, dark_a * 255]).astype(np.uint8)
    light_img = np.empty((h, w, 4), np.uint8)
    light_img[..., :3] = paper.light
    light_img[..., 3] = (np.clip(light, 0, 1) * 255).astype(np.uint8)
    return Image.fromarray(dark_img, "RGBA"), Image.fromarray(light_img, "RGBA")
