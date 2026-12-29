# /// script
# requires-python = ">=3.13"
# dependencies = [
#     "contourpy",
#     "numba",
#     "numcodecs",
#     "numpy",
#     "opencv-python-headless",
#     "pillow",
#     "scipy",
#     "shapely",
# ]
# ///
"""Paint the Map Table, Europe's default look, dark and light.

    uv run scripts/build_map_table.py

Unlike the other looks (`build_map_looks.py`), the land here has no owners' colours under a
see-through tint. The app paints them itself, once, whenever land changes hands
(`frontend/src/components/map/layers/landPaint.ts`), and this script makes what it paints with.
In `maps/europe_1901/art/skins/table/` and `table-light/`:

- `background.webp`: the sea, with the land in the colour of land nobody holds, 2 pixels to a
  map unit.
- `light.webp`: what the light on the real terrain does to a colour, blended over the owners'
  colours in hard light. Mid grey changes nothing.
- `light/<column>-<row>.webp`: the same at 4 pixels to a map unit, in squares of `TILE` units, which
  the app loads only for a close-up.
- `foreground.svg`: the coast and the sea borders.

And in `table/` alone, shared by both:

- `borders.svg`: the borders between land provinces, which the app inks by who holds each side.
- `snow-spring.webp`, `snow-fall.webp`, `snow-winter.webp`: where snow lies in each season, as
  transparency.

The parts are in `scripts/map_table/`: the board's shapes (`board.py`), the terrain and the light
on it (`terrain.py`, `relief.py`), rivers and lakes (`rivers.py`), the painting (`paint.py`), the
lines (`borders.py`) and the snow (`snow.py`). The powers' colours are in `manifest.json`.

It fetches about 500 MB the first time (terrain tiles, Natural Earth, and thirty years of
weather records) into the cache of `map_topo.py`; after that it takes about two minutes. The
sources are credited in `ATTRIBUTION.md`. The output is deterministic, so a rebuild with no change
here changes no file.
"""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
from map_art import ART, HEIGHT, WIDTH
from map_table import borders, paint
from map_table.board import Board
from map_table.relief import relief
from map_table.rivers import rivers_and_lakes
from map_table.snow import DATES, snow_cover
from PIL import Image

# Pixels to a map unit of the pictures under the whole board, and of the close-up squares.
WHOLE, CLOSE = 2, 4
TILE = 256  # map units
SNOW_QUALITY = 60

LOOKS = (
    ("table", paint.DARK, "#7fa9b4", ("#a8946d", 0.8)),
    ("table-light", paint.LIGHT, "#eef4f1", ("#5f4b38", 1.05)),
)


def save(picture: np.ndarray, path: Path, quality: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(picture).save(path, "WEBP", quality=quality, method=6)


def save_snow(cover: np.ndarray, waters: tuple[np.ndarray, np.ndarray], path: Path) -> None:
    # Rivers and lakes stay dark in the snow.
    open_water = np.clip(sum(waters), 0, 1)
    alpha = Image.fromarray((cover * (1 - open_water) * 255 + 0.5).astype(np.uint8))
    white = Image.new("RGBA", alpha.size, (255, 255, 255, 255))
    white.putalpha(alpha)
    white.save(path, "WEBP", quality=60, alpha_quality=SNOW_QUALITY, method=6)


def main() -> None:
    coast = borders.coast()
    seas = borders.sea_borders(coast)
    shared = ART / "skins" / "table"
    shared.mkdir(parents=True, exist_ok=True)
    text = borders.borders_svg(borders.land_borders(coast))
    (shared / "borders.svg").write_text(text, encoding="utf-8", newline="\n")

    whole = Board(WHOLE)
    ground = relief(whole)
    waters = rivers_and_lakes(whole)
    for season in DATES:
        cover = snow_cover(whole, ground.metres, season)
        save_snow(cover, waters, shared / f"snow-{season}.webp")
    for name, tones, sea_ink, coast_ink in LOOKS:
        out = ART / "skins" / name
        picture = paint.background(whole, ground, tones, waters, [sea.line for sea in seas])
        save(picture, out / "background.webp", 88)
        text = borders.foreground_svg(seas, coast, sea_ink, coast_ink)
        (out / "foreground.svg").write_text(text, encoding="utf-8", newline="\n")
    del whole, ground, waters

    close = Board(CLOSE)
    ground = relief(close)
    waters = rivers_and_lakes(close)
    for name, tones, *_ in LOOKS:
        out = ART / "skins" / name
        plate = paint.light(close, ground, tones, waters)
        size = (WIDTH * WHOLE, HEIGHT * WHOLE)
        save(cv2.resize(plate, size, interpolation=cv2.INTER_AREA), out / "light.webp", 80)
        step = TILE * CLOSE
        for row, top in enumerate(range(0, close.height, step)):
            for column, left in enumerate(range(0, close.width, step)):
                tile = plate[top : top + step, left : left + step]
                save(tile, out / "light" / f"{column}-{row}.webp", 72)

    for name, *_ in LOOKS:
        files = sorted((ART / "skins" / name).rglob("*.*"))
        whole_size = sum(f.stat().st_size for f in files if f.parent.name != "light")
        close_size = sum(f.stat().st_size for f in files if f.parent.name == "light")
        print(f"{name}: {whole_size // 1024} KB, and {close_size // 1024} KB of close-ups")


if __name__ == "__main__":
    main()
