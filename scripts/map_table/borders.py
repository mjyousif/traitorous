"""The Map Table's lines: the coast, the borders between land provinces, and those between seas.

They are found in `geometry.json`, so they always follow the shapes the player clicks. Each is
written as short runs of straight segments: a close-up then draws only the runs on screen, where
one long path would be stroked whole on every frame of a zoom.
"""

from __future__ import annotations

from dataclasses import dataclass
from itertools import combinations, pairwise

import numpy as np
import shapely
from map_art import HEIGHT, WIDTH
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import linemerge, nearest_points, unary_union

from map_table.board import GEOMETRY, LANDS, SEAS, island_outlines, outlines

# Two provinces are neighbours when their shapes come this close, in map units.
TOUCH = 0.8
# How far apart two neighbours' outlines may run and still be one border, and how far a border is
# carried to end on another or on the coast.
GAP = 3
REACH = 5
# Runs of one sea border that stop this close to each other are one line.
JOIN = 9
RUN = 40  # segments
EDGE = 1.2  # the board's own edge is not a coast


@dataclass
class Border:
    between: tuple[str, str]
    line: np.ndarray


def _whole(line: np.ndarray) -> Polygon:
    shape = Polygon(line)
    return shape if shape.is_valid else shape.buffer(0)


def _shape(province: str):
    return unary_union(
        [
            _whole(line)
            for line in outlines(GEOMETRY["provinces"][province]["path"])
            if len(line) > 3
        ]
    )


def _strings(geometry) -> list[LineString]:
    parts = [geometry] if geometry.geom_type == "LineString" else getattr(geometry, "geoms", [])
    return [part for part in parts if part.geom_type == "LineString"]


def _merge(lines: list[LineString]) -> list[LineString]:
    return _strings(linemerge(lines)) if len(lines) > 1 else lines


def coast() -> list[np.ndarray]:
    """The edge of all the land together, islands included."""
    shapes = [_shape(province) for province in LANDS] + [_whole(o) for o in island_outlines()]
    # Grown and shrunk again, which closes the hairline gaps between provinces.
    land = unary_union([shape.buffer(0.35) for shape in shapes]).buffer(-0.35)
    runs = []
    for part in getattr(land, "geoms", [land]):
        if part.area < 2:
            continue
        for ring in (part.exterior, *part.interiors):
            if Polygon(ring).area < 2:
                continue
            points = np.array(ring.coords)
            x, y = points.T
            inside = (x >= EDGE) & (y >= EDGE) & (x <= WIDTH - 2.5) & (y <= HEIGHT - 2.5)
            for run in np.split(np.arange(len(points)), np.flatnonzero(np.diff(inside)) + 1):
                if len(run) > 1 and inside[run[0]]:
                    runs.append(points[run])
    return runs


def _join(lines: list[np.ndarray], reach: float) -> list[np.ndarray]:
    """Joins lines end to end while any two ends lie within `reach` map units."""
    lines = list(lines)
    while True:
        for i, j in combinations(range(len(lines)), 2):
            ends = [
                (a, b)
                for a in (lines[i], lines[i][::-1])
                for b in (lines[j], lines[j][::-1])
                if np.hypot(*(a[-1] - b[0])) < reach
            ]
            if ends:
                lines[i] = np.vstack(ends[0])
                del lines[j]
                break
        else:
            return lines


def _steps(line: np.ndarray) -> np.ndarray:
    """A closed outline as points at most one map unit apart."""
    ends = np.roll(line, -1, axis=0)
    counts = np.maximum(np.ceil(np.hypot(*(ends - line).T)).astype(int), 1)
    return np.concatenate(
        [
            a + (b - a) * np.arange(n)[:, None] / n
            for a, b, n in zip(line, ends, counts, strict=True)
        ]
    )


def _runs(values: np.ndarray) -> list[tuple[int, int, int]]:
    """(value, start, stop) for each run of equal values."""
    cuts = [0, *(np.flatnonzero(np.diff(values)) + 1), len(values)]
    return [(int(values[a]), int(a), int(b)) for a, b in pairwise(cuts)]


def _ties(line: np.ndarray, targets, reach: float) -> np.ndarray:
    """The line with each loose end carried to the nearest of `targets`, if that is close by."""
    out = [line]
    for end, side in ((line[0], 0), (line[-1], 1)):
        spot = Point(end)
        nearest = nearest_points(targets, spot)[0]
        if 0.05 < nearest.distance(spot) < reach:
            out.insert(len(out) * side, np.array(nearest.coords))
    return np.vstack(out)


def land_borders(coastline: list[np.ndarray]) -> list[Border]:
    """Where two land provinces meet.

    Neighbours were not drawn point for point alike: in places they overlap a little or leave a
    gap. So each border is the first province's own outline, for as long as the second is the
    nearest land to it. That leaves no break in the line, whatever the shapes do.
    """
    shapes = {province: _shape(province) for province in LANDS}
    water = unary_union([LineString(line) for line in coastline])
    found = []
    for first in LANDS:
        near = [
            other
            for other in LANDS
            if other != first
            and shapes[first].boundary.intersection(shapes[other].buffer(TOUCH)).length >= 3
        ]
        for outline in outlines(GEOMETRY["provinces"][first]["path"]):
            points = _steps(outline)
            middles = shapely.points((points + np.roll(points, -1, axis=0)) / 2)
            away = np.stack([shapely.distance(middles, shapes[other]) for other in near])
            beside = np.where(away.min(0) <= GAP, away.argmin(0), -1)
            beside[shapely.distance(middles, water) < 0.5] = -1
            # Start where one neighbour ends, so no run is cut in two.
            start = int(np.argmax(beside != np.roll(beside, 1)))
            points, beside = np.roll(points, -start, axis=0), np.roll(beside, -start)
            for who, a, b in _runs(beside):
                if who >= 0 and first < near[who] and b - a > 1:
                    line = points[np.arange(a, b + 1) % len(points)]
                    found.append(Border((first, near[who]), line))
    found = [
        Border(pair, line)
        for pair in dict.fromkeys(border.between for border in found)
        for line in _join([border.line for border in found if border.between == pair], GAP)
    ]
    lines = [LineString(border.line) for border in found]
    for i, border in enumerate(found):
        others = unary_union([water, *lines[:i], *lines[i + 1 :]])
        border.line = _ties(border.line, others, REACH)
    return found


def sea_borders(coastline: list[np.ndarray]) -> list[Border]:
    """Where two seas meet, leaving out the runs that follow a coast."""
    shapes = {province: _shape(province) for province in SEAS}
    along_coast = unary_union([LineString(line) for line in coastline]).buffer(0.25)
    found = []
    for i, first in enumerate(SEAS):
        for second in SEAS[i + 1 :]:
            gap = shapes[first].distance(shapes[second])
            if gap > 3:
                continue
            near = shapes[second].buffer(max(1.2, gap + 0.8))
            edge = shapes[first].boundary.intersection(near).difference(along_coast)
            lines = [np.array(m.coords) for m in _merge(_strings(edge)) if m.length > 2.5]
            found += [Border((first, second), line) for line in _join(lines, JOIN)]
    return found


# --- SVG -----------------------------------------------------------------------------------------


def _paths(line: np.ndarray, tolerance: float) -> list[str]:
    points = np.array(LineString(line).simplify(tolerance).coords)
    # Each run starts one segment early, so every corner is drawn whole by one of them.
    runs = [points[max(i - 1, 0) : i + RUN + 1] for i in range(0, len(points) - 1, RUN)]
    return ["M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in run) for run in runs]


def _svg(body: list[str]) -> str:
    head = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}">'
    return "\n".join([head, *body, "</svg>"]) + "\n"


def borders_svg(borders: list[Border]) -> str:
    """The `borders` art: the app inks each path by who holds its two sides (`LandBordersLayer`)."""
    return _svg(
        [
            f'<path data-between="{" ".join(border.between)}" d="{d}"/>'
            for border in borders
            for d in _paths(border.line, 0.14)
        ]
    )


def _group(name: str, stroke: str, width: float, paths: list[str]) -> list[str]:
    style = f'stroke="{stroke}" stroke-width="{width}"'
    joins = 'stroke-linejoin="round" stroke-linecap="round"'
    lines = [f'<path d="{d}"/>' for d in paths]
    return [f'<g id="{name}" fill="none" {style} {joins}>', *lines, "</g>"]


def foreground_svg(
    seas: list[Border], coastline: list[np.ndarray], sea_ink: str, coast_ink: tuple[str, float]
) -> str:
    """The `foreground` art: sea borders under the coast they end on."""
    sea_paths = [d for border in seas for d in _paths(border.line, 0.12)]
    coast_paths = [d for line in coastline for d in _paths(line, 0.14)]
    return _svg(
        _group("sea-borders", sea_ink, 1.25, sea_paths) + _group("coast", *coast_ink, coast_paths)
    )
