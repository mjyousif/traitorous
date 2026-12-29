"""Where the board lies under snow in each season: how often the ground really is white.

The records are ERA5, the European weather centre's hourly history of the world (see
`ATTRIBUTION.md`): the snow on the ground at noon on five dates of the season, in thirty years from
1940 to 1970, the earliest it covers. Its cells are about 28 km wide, so a whole mountain range can
share one value; the chance of snow is then sharpened with the board's own terrain, which puts it
on the peaks and clears the valleys.
"""

from __future__ import annotations

import datetime as dt
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import cv2
import numpy as np
from map_topo import TILES_X, TILES_Y, _tile_cache
from map_topo import ZOOM as WARP_ZOOM

from map_table.board import Board, blur, smooth, warp
from map_table.terrain import cached, noise

ARCHIVE = (
    "https://storage.googleapis.com/gcp-public-data-arco-era5/ar/full_37-1h-0p25deg-chunk-1.zarr-v3"
)
ARCHIVE_START = dt.datetime(1900, 1, 1)
CELL = 0.25  # degrees
NORTH, SOUTH, WEST, EAST = 76, 22, -32, 62

# Each year from the fall to the spring after it.
YEARS = range(1940, 1970)
# The middle of each season, and a month either side of it.
DATES = {
    "spring": ((3, 15), (4, 1), (4, 15), (5, 1), (5, 15)),
    "fall": ((9, 15), (10, 1), (10, 15), (11, 1), (11, 15)),
    "winter": ((12, 15), (1, 1), (1, 15), (2, 1), (2, 15)),
}
# Metres of water in the snow that make the ground white: about 3 cm of snow.
WHITE = 0.005
# How fast the odds of snow rise with height, as log-odds for each kilometre.
RISE = 4.5
GRAVITY = 9.80665


@dataclass
class Records:
    white: np.ndarray  # share of the dates with snow on the ground
    metres: np.ndarray  # mean height of each cell
    land: np.ndarray  # share of each cell that is land; lakes count as water


def _hour(variable: str, when: dt.datetime) -> np.ndarray:
    """One hour of one variable, cut to the board's part of the world, north first."""
    from numcodecs import Blosc  # only needed the first time

    index = int((when - ARCHIVE_START).total_seconds() // 3600)
    name = f"era5-{variable}-{index}"
    packed = cached(name, f"{ARCHIVE}/{variable}/{index}.0.0")
    world = np.frombuffer(Blosc().decode(packed), "<f4").reshape(721, 1440)
    rows = slice(int((90 - NORTH) / CELL), int((90 - SOUTH) / CELL) + 1)
    columns = np.arange(int(WEST / CELL), int(EAST / CELL) + 1) % 1440
    return world[rows][:, columns]


def _records(season: str) -> Records:
    path = _tile_cache() / f"era5-white-ground-{season}.npz"
    if not path.exists():
        days = [
            dt.datetime(year + (month < 7), month, day, 12)
            for year in YEARS
            for month, day in DATES[season]
        ]
        with ThreadPoolExecutor(8) as pool:
            white = sum(pool.map(lambda day: _hour("snow_depth", day) >= WHITE, days))
        still = dt.datetime(1960, 1, 1)
        np.savez_compressed(
            path,
            white=(white / len(days)).astype(np.float32),
            metres=_hour("geopotential_at_surface", still) / GRAVITY,
            land=_hour("land_sea_mask", still),
        )
    with np.load(path) as saved:
        return Records(**{name: saved[name] for name in ("white", "metres", "land")})


def _over_water(values: np.ndarray, land: np.ndarray) -> np.ndarray:
    """The sea holds no snow in the records. It takes the value of the land nearby, so that a
    coast is not dragged down by the water beside it."""
    known = land >= 0.55
    out, done, reach = values.copy(), known.copy(), 1.0
    while not done.all() and reach < 40:
        weight = cv2.GaussianBlur(known.astype(np.float32), (0, 0), reach)
        total = cv2.GaussianBlur(np.where(known, values, 0).astype(np.float32), (0, 0), reach)
        found = ~done & (weight > 0.02)
        out[found] = total[found] / weight[found]
        done |= found
        reach *= 1.6
    return out


def snow_cover(board: Board, metres: np.ndarray, season: str) -> np.ndarray:
    """0 on bare ground to 1 on deep white, for every pixel. `metres` is the board's own terrain."""
    records = _records(season)
    across, down = (board.carry(plane, cubic=True) for plane in warp())
    world = 256 * 2**WARP_ZOOM
    lon = (TILES_X.start * 256 + across + 0.5) / world * 360 - 180
    y = (TILES_Y.start * 256 + down + 0.5) / world
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y))))
    column, row = (lon - WEST) / CELL, (NORTH - lat) / CELL

    def sample(values: np.ndarray) -> np.ndarray:
        filled = _over_water(values, records.land)
        return cv2.remap(
            filled,
            column.astype(np.float32),
            row.astype(np.float32),
            cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_REPLICATE,
        )

    share = np.clip(sample(records.white), 0.004, 0.996)
    # Softened a little, so that valleys do not turn into threads.
    above = np.clip(blur(metres, 2.2 * board.scale) - sample(records.metres), -1200, 2600)
    chance = 1 / (1 + np.exp(-(np.log(share / (1 - share)) + RISE * above / 1000)))
    ragged = noise(board, 70, 31, 5, 0.55) * 0.055 + noise(board, 16, 33, 4, 0.6) * 0.035
    white = smooth(chance + ragged, 0.40, 0.66)
    return np.clip(white * (0.74 + 0.26 * smooth(chance, 0.55, 0.92)), 0, 1)
