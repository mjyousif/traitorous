import { describe, expect, it } from 'vitest';
import { getPieceFrame } from '../components/MapPiece';
import { PIECE_STYLES } from '../utils/displayPrefs';
import { EUROPE_PROVINCE_GEOMETRY, type Point } from './europeMapGeometry';
import {
  CANONICAL_LAYOUT,
  getMapLayout,
  getSharedMapNamesSvg,
  LAND_PROVINCE_NAMES,
  SEA_SHORT_NAMES,
  SHARED_MAP_NAMES_SVG,
} from './mapLayouts';
import { measureMapName } from './mapTextMetrics';

const SEAS = Object.keys(SEA_SHORT_NAMES);
const LAND = Object.keys(EUROPE_PROVINCE_GEOMETRY).filter(
  (id) => id !== 'SWI' && !SEAS.includes(id),
);

// The screen shows the map below full size, so smaller text gets too small to read at default zoom
const MIN_NAME_SIZE = 12;
// The few provinces too small for that, which all sit on thin coastlines
const NAME_SIZE_EXCEPTIONS = ['EDI', 'DEN', 'LVP'];
const SMALLEST_NAME_SIZE = 11;
const STEEPEST_NAME_ANGLE = 85;

// Largest canonical token reach (Star seat is 14, Compact pieces is 12)
const TOKEN_REACH = 14;
const STAR_REACH = 6.5;
const BASE_REACH = 5;
const MAP_RIGHT_EDGE = 1524;

/** Turns an SVG path into polygons, covering every command the map geometry uses. */
function flattenPath(path: string): Point[][] {
  const tokens = path.match(/[a-df-zA-DF-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const polygons: Point[][] = [];
  let polygon: Point[] = [];
  let index = 0;
  let command = '';
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  const next = () => parseFloat(tokens[index++]);

  while (index < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[index])) command = tokens[index++];
    switch (command) {
      case 'M':
      case 'm': {
        const relative = command === 'm';
        x = next() + (relative ? x : 0);
        y = next() + (relative ? y : 0);
        startX = x;
        startY = y;
        polygon = [{ x, y }];
        polygons.push(polygon);
        command = relative ? 'l' : 'L';
        break;
      }
      case 'L':
        x = next();
        y = next();
        polygon.push({ x, y });
        break;
      case 'l':
        x += next();
        y += next();
        polygon.push({ x, y });
        break;
      case 'H':
        x = next();
        polygon.push({ x, y });
        break;
      case 'h':
        x += next();
        polygon.push({ x, y });
        break;
      case 'V':
        y = next();
        polygon.push({ x, y });
        break;
      case 'v':
        y += next();
        polygon.push({ x, y });
        break;
      case 'C':
      case 'c': {
        const base = command === 'c' ? { x, y } : { x: 0, y: 0 };
        const [c1x, c1y, c2x, c2y, ex, ey] = [
          next() + base.x,
          next() + base.y,
          next() + base.x,
          next() + base.y,
          next() + base.x,
          next() + base.y,
        ];
        for (let step = 1; step <= 8; step++) {
          const t = step / 8;
          const u = 1 - t;
          polygon.push({
            x:
              u * u * u * x +
              3 * u * u * t * c1x +
              3 * u * t * t * c2x +
              t * t * t * ex,
            y:
              u * u * u * y +
              3 * u * u * t * c1y +
              3 * u * t * t * c2y +
              t * t * t * ey,
          });
        }
        x = ex;
        y = ey;
        break;
      }
      case 'Z':
      case 'z':
        x = startX;
        y = startY;
        break;
      default:
        throw new Error(`Unhandled path command ${command}`);
    }
  }
  return polygons;
}

const POLYGONS = Object.fromEntries(
  Object.entries(EUROPE_PROVINCE_GEOMETRY).map(([id, geom]) => [
    id,
    flattenPath(geom.path),
  ]),
);

/** Even-odd test across all of a province's polygons, matching how SVG fills it. */
function isInside(provinceId: string, { x, y }: Point): boolean {
  let inside = false;
  for (const polygon of POLYGONS[provinceId]) {
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i];
      const b = polygon[j];
      if (
        a.y > y !== b.y > y &&
        x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
      ) {
        inside = !inside;
      }
    }
  }
  return inside;
}

function nameBox(provinceId: string): Point[] {
  const placement = CANONICAL_LAYOUT[provinceId].name!;
  const width = measureMapName(LAND_PROVINCE_NAMES[provinceId], placement.size);
  const height = placement.size * 0.8;
  const cos = Math.cos((placement.angle * Math.PI) / 180);
  const sin = Math.sin((placement.angle * Math.PI) / 180);
  const samples = Math.max(6, Math.round(width / 4));
  const points: Point[] = [];
  for (let i = 0; i <= samples; i++) {
    for (const v of [-0.5, 0, 0.5]) {
      const localX = (i / samples - 0.5) * width;
      const localY = v * height;
      points.push({
        x: placement.x + cos * localX - sin * localY,
        y: placement.y + sin * localX + cos * localY,
      });
    }
  }
  return points;
}

const nearestDistance = (points: Point[], to: Point) =>
  Math.min(
    ...points.map((point) => Math.hypot(point.x - to.x, point.y - to.y)),
  );

/** Failures read as a list of province ids, so a broken edit names what to fix. */
const failing = (provinces: string[], breaks: (id: string) => boolean) =>
  provinces.filter(breaks);

describe('map layouts', () => {
  it('checks every land province', () => {
    expect(Object.keys(LAND_PROVINCE_NAMES).sort()).toEqual([...LAND].sort());
    expect(LAND).toHaveLength(56);
  });

  it('shares the exact same canonical layout object across all piece styles', () => {
    for (const style of PIECE_STYLES) {
      expect(getMapLayout(style)).toBe(CANONICAL_LAYOUT);
    }
  });

  it('shares the sea names and coast tags, and no land names, across all piece styles', () => {
    const texts = [
      ...SHARED_MAP_NAMES_SVG.matchAll(/<tspan\b[^>]*>(.*?)<\/tspan>/gs),
    ].map(([, inner]) => inner.replace(/<[^>]+>/g, '').trim());
    expect(texts).toContain('NORTH SEA');
    expect(
      texts.filter((text) => ['NC', 'SC', 'EC'].includes(text)),
    ).toHaveLength(6);
    expect(texts).not.toContain('Liverpool');
    expect(texts).not.toContain('LVP');
  });

  it('applies canonical offsets to selected shared sea names and Bulgaria coast tags for all piece styles', () => {
    const first = getSharedMapNamesSvg(PIECE_STYLES[0]);
    expect(first).not.toBe(SHARED_MAP_NAMES_SVG);
    for (const style of PIECE_STYLES) {
      expect(getSharedMapNamesSvg(style)).toBe(first);
    }

    const openTagById = (svg: string, id: string) =>
      svg.match(new RegExp(`<text\\b[^>]*\\bid="${id}"[^>]*>`))?.[0] ?? '';

    expect(openTagById(first, 'Helgoland-Bight')).toContain('translate(0 5)');
    expect(openTagById(first, 'Tyrhennian-Sea')).toContain('translate(10 -5)');
    expect(openTagById(first, 'ADRIATIC-SEA')).toContain('translate(-10 -15)');
    expect(openTagById(first, 'SC')).toContain('translate(-0.5 -2.5)');
    expect(openTagById(first, 'EC')).toContain('translate(-2.5 -1)');
    // STP SC (text128) and SPA SC (text135) must remain untouched
    expect(openTagById(first, 'text128')).toBe(
      openTagById(SHARED_MAP_NAMES_SVG, 'text128'),
    );
    expect(openTagById(first, 'text135')).toBe(
      openTagById(SHARED_MAP_NAMES_SVG, 'text135'),
    );
  });

  describe('canonical layout', () => {
    it('places a name in every land province, and none at sea', () => {
      expect(failing(LAND, (id) => !CANONICAL_LAYOUT[id].name)).toEqual([]);
      expect(failing(SEAS, (id) => Boolean(CANONICAL_LAYOUT[id].name))).toEqual(
        [],
      );
    });

    it('keeps every land unit on its own province', () => {
      expect(
        failing(LAND, (id) => !isInside(id, CANONICAL_LAYOUT[id].unit)),
      ).toEqual([]);
    });

    it('keeps every sea unit at sea', () => {
      expect(
        failing(SEAS, (id) => !isInside(id, CANONICAL_LAYOUT[id].unit)),
      ).toEqual([]);
    });

    it('keeps every star inside its own province', () => {
      expect(
        failing(LAND, (id) => {
          const star = CANONICAL_LAYOUT[id].star;
          return Boolean(star) && !isInside(id, star!);
        }),
      ).toEqual([]);
    });

    it('keeps names readable', () => {
      const tooSmall = failing(LAND, (id) => {
        const floor = NAME_SIZE_EXCEPTIONS.includes(id)
          ? SMALLEST_NAME_SIZE
          : MIN_NAME_SIZE;
        return CANONICAL_LAYOUT[id].name!.size < floor;
      });
      const tooSteep = failing(
        LAND,
        (id) =>
          Math.abs(CANONICAL_LAYOUT[id].name!.angle) > STEEPEST_NAME_ANGLE,
      );
      expect(tooSmall).toEqual([]);
      expect(tooSteep).toEqual([]);
    });

    it('keeps every name inside its province', () => {
      const spilled = failing(LAND, (id) => {
        const points = nameBox(id);
        return (
          points.filter((point) => !isInside(id, point)).length /
            points.length >
          0.04
        );
      });
      expect(spilled).toEqual([]);
    });

    it('never lets two names overlap', () => {
      const clashes: string[] = [];
      const boxes = LAND.map((id) => ({ id, points: nameBox(id) }));
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const near = boxes[i].points.some(
            (point) => nearestDistance(boxes[j].points, point) < 1.5,
          );
          if (near) clashes.push(`${boxes[i].id}/${boxes[j].id}`);
        }
      }
      expect(clashes).toEqual([]);
    });

    it('never puts a token on its own province name', () => {
      const covered = failing(
        LAND,
        (id) =>
          nearestDistance(nameBox(id), CANONICAL_LAYOUT[id].unit) < TOKEN_REACH,
      );
      expect(covered).toEqual([]);
    });

    it('never puts a star on its own province name', () => {
      const covered = failing(LAND, (id) => {
        const star = CANONICAL_LAYOUT[id].star;
        return (
          Boolean(star) && nearestDistance(nameBox(id), star!) < STAR_REACH
        );
      });
      expect(covered).toEqual([]);
    });

    it('keeps every flag base off its name, inside the right board edge, and oriented toward fewer name overlaps', () => {
      const clothHits = (unit: Point, box: Point[], dir: 1 | -1) => {
        const xMin = Math.min(unit.x, unit.x + 45 * dir) - 2;
        const xMax = Math.max(unit.x, unit.x + 45 * dir) + 2;
        return box.filter(
          (point) =>
            point.x >= xMin &&
            point.x <= xMax &&
            point.y >= unit.y - 43.5 - 2 &&
            point.y <= unit.y - 22.5 + 2,
        ).length;
      };

      const badBaseOrEdge = failing(LAND, (id) => {
        const { unit, flagDirection } = CANONICAL_LAYOUT[id];
        const frame = getPieceFrame('flags', flagDirection);
        const box = nameBox(id);
        const offRightEdge =
          flagDirection === 1 && unit.x + (frame.box?.x1 ?? 0) > MAP_RIGHT_EDGE;
        return offRightEdge || nearestDistance(box, unit) < BASE_REACH;
      });
      expect(badBaseOrEdge).toEqual([]);

      const badDirection = failing(LAND, (id) => {
        const { unit, flagDirection } = CANONICAL_LAYOUT[id];
        if (unit.x + 48 > MAP_RIGHT_EDGE) return flagDirection !== -1;
        const box = nameBox(id);
        const other: 1 | -1 = flagDirection === 1 ? -1 : 1;
        return (
          clothHits(unit, box, flagDirection) > clothHits(unit, box, other)
        );
      });
      expect(badDirection).toEqual([]);
    });
  });
});
