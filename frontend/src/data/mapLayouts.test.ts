import { describe, expect, it } from 'vitest';
import { getPieceFrame } from '../components/MapPiece';
import { PIECE_STYLES } from '../utils/displayPrefs';
import { EUROPE_PROVINCE_GEOMETRY, type Point } from './europeMapGeometry';
import {
  CANONICAL_COAST_TAGS_SVG,
  CANONICAL_LAYOUT,
  COAST_TAGS_SVG,
  getMapLayout,
  LAND_PROVINCE_NAMES,
  SEA_SHORT_NAMES,
} from './mapLayouts';
import { NAME_TYPOGRAPHY } from './mapNameTypography';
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

/** The server's sea names, which the map sets in capitals along the water. */
const SEA_NAMES: Record<string, string> = {
  ADR: 'Adriatic Sea',
  AEG: 'Aegean Sea',
  BAL: 'Baltic Sea',
  BAR: 'Barents Sea',
  BLA: 'Black Sea',
  BOT: 'Gulf of Bothnia',
  EAS: 'Eastern Mediterranean',
  ENG: 'English Channel',
  HEL: 'Helgoland Bight',
  ION: 'Ionian Sea',
  IRI: 'Irish Sea',
  LYO: 'Gulf of Lyon',
  MAO: 'Mid-Atlantic Ocean',
  NAO: 'North Atlantic Ocean',
  NTH: 'North Sea',
  NWG: 'Norwegian Sea',
  SKA: 'Skagerrak',
  TYS: 'Tyrrhenian Sea',
  WES: 'Western Mediterranean',
};

// Sea names run along coasts, so a few letters may touch land.
const SEA_NAME_SPILL = 0.1;

/** Sample points over a sea name's lines, with the same box as `nameBox` makes for land. */
function seaNameBox(seaId: string): Point[] {
  const placement = CANONICAL_LAYOUT[seaId].name!;
  const spacing = placement.spacing ?? 0;
  const words = SEA_NAMES[seaId].toUpperCase().split(' ');
  const { wrap } = placement;
  const lines = wrap
    ? [
        {
          text: words.slice(0, wrap.after).join(' '),
          size: placement.size,
          spacing,
          dy: -wrap.leading / 2,
        },
        {
          text: words.slice(wrap.after).join(' '),
          size: wrap.size2 ?? placement.size,
          spacing: wrap.spacing2 ?? spacing,
          dy: wrap.leading / 2,
        },
      ]
    : [{ text: words.join(' '), size: placement.size, spacing, dy: 0 }];
  const cos = Math.cos((placement.angle * Math.PI) / 180);
  const sin = Math.sin((placement.angle * Math.PI) / 180);
  const points: Point[] = [];
  for (const line of lines) {
    const width =
      measureMapName(line.text, line.size) +
      line.spacing * (line.text.length - 1);
    const height = line.size * 0.8;
    const samples = Math.max(6, Math.round(width / 4));
    for (let i = 0; i <= samples; i++) {
      for (const v of [-0.5, 0, 0.5]) {
        const localX = (i / samples - 0.5) * width;
        const localY = line.dy + v * height;
        points.push({
          x: placement.x + cos * localX - sin * localY,
          y: placement.y + sin * localX + cos * localY,
        });
      }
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

  it('shares the coast tags, and no province names, across all piece styles', () => {
    const texts = [
      ...COAST_TAGS_SVG.matchAll(/<tspan\b[^>]*>(.*?)<\/tspan>/gs),
    ].map(([, inner]) => inner.replace(/<[^>]+>/g, '').trim());
    expect(
      texts.filter((text) => ['NC', 'SC', 'EC'].includes(text)),
    ).toHaveLength(6);
    expect(texts).toHaveLength(6);
    expect(texts).not.toContain('NORTH SEA');
    expect(texts).not.toContain('Liverpool');
  });

  it('offsets the coast tags that need it', () => {
    expect(CANONICAL_COAST_TAGS_SVG).not.toBe(COAST_TAGS_SVG);
    const openTagById = (svg: string, id: string) =>
      svg.match(new RegExp(`<text\\b[^>]*\\bid="${id}"[^>]*>`))?.[0] ?? '';

    expect(openTagById(CANONICAL_COAST_TAGS_SVG, 'SC')).toContain(
      'translate(-0.5 -2.5)',
    );
    expect(openTagById(CANONICAL_COAST_TAGS_SVG, 'EC')).toContain(
      'translate(-2.5 -1)',
    );
    // STP SC (text128) and SPA SC (text135) must remain untouched
    expect(openTagById(CANONICAL_COAST_TAGS_SVG, 'text128')).toBe(
      openTagById(COAST_TAGS_SVG, 'text128'),
    );
    expect(openTagById(CANONICAL_COAST_TAGS_SVG, 'text135')).toBe(
      openTagById(COAST_TAGS_SVG, 'text135'),
    );
  });

  describe('canonical layout', () => {
    it('places a name in every land and sea province, and none on impassable terrain', () => {
      expect(failing(LAND, (id) => !CANONICAL_LAYOUT[id].name)).toEqual([]);
      expect(failing(SEAS, (id) => !CANONICAL_LAYOUT[id].name)).toEqual([]);
      expect(CANONICAL_LAYOUT.SWI.name).toBeUndefined();
    });

    it('sets sea names in italic capitals and land names in bold', () => {
      expect(NAME_TYPOGRAPHY.SEA).toMatchObject({
        fontStyle: 'italic',
        uppercase: true,
      });
      expect(NAME_TYPOGRAPHY.LAND).toMatchObject({
        fontWeight: 700,
        uppercase: false,
      });
      expect(NAME_TYPOGRAPHY.COAST).toBe(NAME_TYPOGRAPHY.LAND);
    });

    it('only wraps a sea name that has words to break after', () => {
      for (const id of SEAS) {
        const { wrap } = CANONICAL_LAYOUT[id].name!;
        if (!wrap) continue;
        const words = SEA_NAMES[id].split(' ');
        expect(words.length, id).toBeGreaterThan(wrap.after);
      }
    });

    it('keeps every sea name inside its own sea', () => {
      const spilled = failing(SEAS, (id) => {
        const points = seaNameBox(id);
        return (
          points.filter((point) => !isInside(id, point)).length /
            points.length >
          SEA_NAME_SPILL
        );
      });
      expect(spilled).toEqual([]);
    });

    it('never lets two sea names overlap', () => {
      const clashes: string[] = [];
      const boxes = SEAS.map((id) => ({ id, points: seaNameBox(id) }));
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
