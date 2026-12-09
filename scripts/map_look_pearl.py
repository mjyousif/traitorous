"""Pearl, the Frutiger Aero theme's map look: painted in Python, with its texture baked in.

`build_map_looks.py` calls `bake_pearl`. Pearl's land is the skin of a soap bubble, like the
Aero pieces: pearl white with a faint iridescent film and a rainbow rim at every coast, on a
deep glossy blue sea. The country fills are vivid and fairly opaque (`manifest.json`), so the
texture that breaks them up is baked strong enough to show through them:

- the shared relief (`map_topo.py`): hill shading lit from the north-west and faint contours
  every 500 m;
- a pearl shimmer: a soap-film sheen, fine grain and sparkles (lighter on the sea);
- a glaze: a bright band under each north shore, a dark lip on the south side, a glossy rim
  and a few diagonal window reflections.

All of it goes into `background.webp`, under the fills, never into an `overlay` (#621). The
painting is seeded, so a rebuild with no change here changes no file.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from map_art import HEIGHT as H
from map_art import PAPER_SCALE, Look
from map_art import WIDTH as W
from map_topo import TopoField
from map_topo import _blur as blur
from PIL import Image

# Pearl's inks for the foreground (`foreground_svg`): opaque blue-grey borders on pearl.
PEARL = Look(
    id="pearl",
    sea="#0c3b8f",
    land="#f2f5fb",
    ring="#ffffff",
    ink="#7d93bf",
    border_width=0.6,
    border_opacity=0.9,
    coast_width=1.4,
    graticule="#ffffff",
    graticule_opacity=0.0,
    grain_dark=(0, 0, 0),
    grain_light=(255, 255, 255),
    grain=0.0,
    seed=3,
)

YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)

# Window reflections across the land: (centre and half-width along x * 0.62 + y, strength).
REFLECTIONS = (
    (520, 110, 0.2),
    (700, 26, 0.18),
    (1180, 150, 0.14),
    (1390, 34, 0.16),
    (1800, 90, 0.12),
)


# --- Colour helpers ------------------------------------------------------------------------------


def rgb(hex_colour: str) -> np.ndarray:
    return np.array([int(hex_colour[i : i + 2], 16) for i in (1, 3, 5)], np.float32)


def vgrad(stops: list[tuple[float, str]]) -> np.ndarray:
    """A top-to-bottom gradient through `stops` (position 0..1, colour)."""
    t = YY / H
    out = np.zeros((H, W, 3), np.float32)
    for c in range(3):
        out[..., c] = np.interp(t, [s[0] for s in stops], [rgb(s[1])[c] for s in stops])
    return out


def mix(base: np.ndarray, colour: str | np.ndarray, a: np.ndarray) -> np.ndarray:
    col = rgb(colour) if isinstance(colour, str) else colour
    return base * (1 - a[..., None]) + col * a[..., None]


def lighten(base: np.ndarray, a: np.ndarray) -> np.ndarray:
    return base + (255 - base) * a[..., None]


def hsv(h: np.ndarray, s: float, v: float) -> np.ndarray:
    i = (np.floor(h * 6) % 6).astype(int)
    f = h * 6 - np.floor(h * 6)
    p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
    r = np.choose(i, [v, q, p, p, t, v])
    g = np.choose(i, [t, v, v, q, p, p])
    b = np.choose(i, [p, p, t, v, v, q])
    return np.stack([r, g, b], -1) * 255


def noise(seed: int, cell: int) -> np.ndarray:
    """Values in 0..1 that change over about `cell` map units."""
    rng = np.random.default_rng(seed)
    small = rng.random((H // cell + 3, W // cell + 3)).astype(np.float32)
    size = ((W // cell + 3) * cell, (H // cell + 3) * cell)
    big = Image.fromarray(small, "F").resize(size, Image.Resampling.BICUBIC)
    return np.asarray(big, dtype=np.float32)[:H, :W]


def top_band(land: np.ndarray, depth: int, soft: float) -> np.ndarray:
    """Land within `depth` units below a north-facing shore, softened."""
    under = np.roll(land, depth, 0)
    return np.clip(blur(land * (1 - under), soft) * 1.6, 0, 1) * land


def bottom_band(land: np.ndarray, depth: int, soft: float) -> np.ndarray:
    """Land within `depth` units above a south-facing shore, softened."""
    above = np.roll(land, -depth, 0)
    return np.clip(blur(land * (1 - above), soft) * 1.6, 0, 1) * land


def sparkles(seed: int, count: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    spark = np.zeros((H, W), np.float32)
    idx = rng.integers(0, H * W, count)
    spark.flat[idx] = rng.uniform(0.4, 1, idx.size)
    return spark


# --- RGBA layers (float, alpha 0..1) -------------------------------------------------------------


def layer(colour: tuple[int, int, int] | np.ndarray, alpha: np.ndarray) -> np.ndarray:
    col = np.broadcast_to(np.asarray(colour, np.float32), (H, W, 3))
    return np.dstack([col, np.clip(alpha, 0, 1)])


def over(dst: np.ndarray, src: np.ndarray) -> np.ndarray:
    """`src` composited over `dst`."""
    a = src[..., 3:4]
    out_a = a + dst[..., 3:4] * (1 - a)
    out = (src[..., :3] * a + dst[..., :3] * dst[..., 3:4] * (1 - a)) / np.maximum(out_a, 1e-6)
    return np.dstack([out, out_a[..., 0]])


# --- The paper -----------------------------------------------------------------------------------


def paint(land: np.ndarray) -> np.ndarray:
    """Pearl land on a deep glossy sea, as RGB at one cell per map unit."""
    sea = vgrad([(0, "#1a5fc4"), (0.6, "#0c3b8f"), (1, "#071f5a")])
    glare = np.clip(1 - np.hypot((XX - 260) / 900, (YY - 120) / 520), 0, 1) ** 2
    sea = lighten(sea, glare * 0.45)
    rng = np.random.default_rng(2)
    stars = np.zeros((H, W), np.float32)
    for _ in range(260):
        x, y = int(rng.uniform(0, W)), int(rng.uniform(0, H))
        stars[y, x] = rng.uniform(0.5, 1)
    sea = lighten(sea, np.clip(blur(stars, 1.2) * 14, 0, 1) * (1 - land))
    sea = lighten(sea, (1 - land) * np.clip(blur(land, 6) * 2.2, 0, 1) * 0.35)  # glow off the coast

    hue = (noise(5, 420) * 0.9 + XX / W * 0.35 + YY / H * 0.2) % 1
    ground = mix(hsv(hue, 0.07, 1.0), "#ffffff", np.clip(noise(6, 140) - 0.3, 0, 1) * 0.5)
    edge = land * np.clip((1 - blur(land, 4)) * 2.2, 0, 1)
    ground = mix(ground, hsv((hue + 0.35) % 1, 0.45, 1.0), edge * 0.75)  # the bubble's rainbow rim
    ground = lighten(ground, top_band(land, 10, 3) * 0.6)
    ground = mix(ground, "#9fb5d6", bottom_band(land, 8, 3) * 0.45)
    return sea * (1 - land[..., None]) + ground * land[..., None]


# --- The texture over it -------------------------------------------------------------------------


def relief(land: np.ndarray, field: TopoField) -> np.ndarray:
    """The shared relief in white and navy: hill shading and contours every 500 m."""
    m = blur(field.metres, 1.0)
    gy, gx = np.gradient(m / 1000 * 7)
    lit = (gx * 0.5 + gy * 0.5 + 0.7) / np.sqrt(gx * gx + gy * gy + 1)  # light from the north-west
    shade = (lit - 0.7) * 2.6
    out = layer((6, 18, 64), np.clip(-shade, 0, 1) * 0.42 * land)
    out = over(out, layer((255, 255, 255), np.clip(shade, 0, 1) * 0.5 * land))
    band = np.floor(np.clip(m, 0, None) / 500)
    step = ((np.roll(band, 1, 0) != band) | (np.roll(band, 1, 1) != band)).astype(np.float32)
    return over(out, layer((255, 255, 255), np.clip(blur(step, 0.7) * 1.6, 0, 1) * 0.28 * land))


def shimmer(out: np.ndarray, where: np.ndarray, strength: float, seed: int) -> np.ndarray:
    """Soap-film sheen, fine grain and sparkles over `where`."""
    hue = (noise(11, 260) * 1.4 + XX / W * 0.8 + YY / H * 0.3) % 1
    out = over(out, np.dstack([hsv(hue, 0.6, 1.0), where * 0.12 * strength]))
    grain = np.clip(noise(seed, 2) - 0.5, 0, 1)
    out = over(out, layer((255, 255, 255), grain * 0.22 * where * strength))
    spark = np.clip(blur(sparkles(seed + 1, 3500), 0.6) * 5, 0, 1)
    return over(out, layer((255, 255, 255), spark * 0.55 * where * strength))


def glaze(out: np.ndarray, land: np.ndarray) -> np.ndarray:
    """Enamel shine on the land."""
    shore = (top_band(land, 14, 4) - top_band(land, 3, 1.2)).clip(0, 1)
    out = over(out, layer((255, 255, 255), shore * 0.42))
    out = over(
        out, layer((255, 255, 255), land * np.clip((1 - blur(land, 1.6)) * 2.5, 0, 1) * 0.35)
    )
    out = over(out, layer((8, 20, 60), bottom_band(land, 5, 1.8) * 0.3))
    d = XX * 0.62 + YY
    streak = np.zeros((H, W), np.float32)
    for centre, half, strength in REFLECTIONS:
        streak = np.maximum(streak, (np.abs(d - centre) < half) * strength)
    out = over(out, layer((255, 255, 255), blur(streak, 1.2) * land))
    sheen = np.clip(1 - np.hypot((XX - 330) / 700, (YY - 150) / 420), 0, 1) ** 2 * 0.25
    return over(out, layer((255, 255, 255), sheen * land))


def texture(land: np.ndarray, field: TopoField) -> np.ndarray:
    out = relief(land, field)
    out = shimmer(out, land, 1.0, 12)
    out = shimmer(out, 1 - land, 0.35, 21)  # a lighter shimmer on the sea
    return glaze(out, land)


def bake_pearl(out_dir: Path, land: np.ndarray, field: TopoField) -> None:
    """Write Pearl's `background.webp` (2x) into `out_dir`."""
    size = (W * PAPER_SCALE, H * PAPER_SCALE)
    paper = Image.fromarray(np.clip(paint(land), 0, 255).astype(np.uint8), "RGB")
    paper = paper.resize(size, Image.Resampling.BICUBIC).convert("RGBA")
    tex = texture(land, field)
    tex_img = Image.fromarray(np.clip(tex * [1, 1, 1, 255], 0, 255).astype(np.uint8), "RGBA")
    tex_img = tex_img.resize(size, Image.Resampling.BICUBIC)
    baked = Image.alpha_composite(paper, tex_img).convert("RGB")
    baked.save(out_dir / "background.webp", "WEBP", quality=82, method=6)
