import { measureMapName } from '../../data/mapTextMetrics';
import { parsePath } from '../../map/splitLongStrokes';
import type { MapNamePlacement, Point } from '../../types/mapPack';
import { autoLabelFootprints, overlapsAny } from './labelCollision';
import type { AutoLabelFootprint } from './labelCollision';

type ParsedSubpath = NonNullable<ReturnType<typeof parsePath>>[number];

const CURVE_STEPS = 8;
const MIN_AXIS_RATIO = 1.2;
const MAX_LABEL_ANGLE = 60;
const MIN_LABEL_SIZE = 13;
const MAX_LABEL_SIZE = 16;
const SIZE_SCORE_WEIGHT = 4;
const CENTER_DISTANCE_PENALTY = 0.08;
const ANGLE_PENALTY = 0.03;
const OUTSIDE_TERRITORY_PENALTY = 16;
const LABEL_CLEARANCE = 1;

function pointOnCurve(
  from: Point,
  args: number[],
  command: 'C' | 'Q',
  t: number,
): Point {
  const u = 1 - t;
  if (command === 'Q') {
    const [cx, cy, x, y] = args;
    return {
      x: u * u * from.x + 2 * u * t * cx + t * t * x,
      y: u * u * from.y + 2 * u * t * cy + t * t * y,
    };
  }
  const [c1x, c1y, c2x, c2y, x, y] = args;
  return {
    x:
      u * u * u * from.x +
      3 * u * u * t * c1x +
      3 * u * t * t * c2x +
      t * t * t * x,
    y:
      u * u * u * from.y +
      3 * u * u * t * c1y +
      3 * u * t * t * c2y +
      t * t * t * y,
  };
}

function flattenSubpath(subpath: ParsedSubpath): Point[] {
  const points: Point[] = [{ x: subpath.start[0], y: subpath.start[1] }];
  for (const segment of subpath.segs) {
    if (segment.cmd === 'L') {
      points.push({ x: segment.args[0], y: segment.args[1] });
    } else {
      for (let step = 1; step <= CURVE_STEPS; step++) {
        points.push(
          pointOnCurve(
            { x: segment.from[0], y: segment.from[1] },
            segment.args,
            segment.cmd,
            step / CURVE_STEPS,
          ),
        );
      }
    }
  }
  return points;
}

interface Axis {
  angle: number;
  ratio: number;
  area: number;
  center: Point;
}

function polygonAxis(points: Point[]): Axis | null {
  if (points.length < 3) return null;
  let twiceArea = 0;
  let cxSum = 0;
  let cySum = 0;
  let xxSum = 0;
  let yySum = 0;
  let xySum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const cross = a.x * b.y - b.x * a.y;
    twiceArea += cross;
    cxSum += (a.x + b.x) * cross;
    cySum += (a.y + b.y) * cross;
    xxSum += (a.x * a.x + a.x * b.x + b.x * b.x) * cross;
    yySum += (a.y * a.y + a.y * b.y + b.y * b.y) * cross;
    xySum += (2 * a.x * a.y + a.x * b.y + b.x * a.y + 2 * b.x * b.y) * cross;
  }
  if (Math.abs(twiceArea) < 1e-6) return null;

  const cx = cxSum / (3 * twiceArea);
  const cy = cySum / (3 * twiceArea);
  const varianceX = xxSum / (6 * twiceArea) - cx * cx;
  const varianceY = yySum / (6 * twiceArea) - cy * cy;
  const covariance = xySum / (12 * twiceArea) - cx * cy;
  const spread = Math.hypot(varianceX - varianceY, 2 * covariance);
  const major = (varianceX + varianceY + spread) / 2;
  const minor = (varianceX + varianceY - spread) / 2;
  if (major <= 0) return null;

  let angle =
    (0.5 * Math.atan2(2 * covariance, varianceX - varianceY) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  return {
    angle: Math.max(-MAX_LABEL_ANGLE, Math.min(MAX_LABEL_ANGLE, angle)),
    ratio: major / Math.max(minor, 1e-6),
    area: Math.abs(twiceArea / 2),
    center: { x: cx, y: cy },
  };
}

function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function distanceToPolygon(point: Point, polygon: Point[]): number {
  let minSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    const t = Math.max(
      0,
      Math.min(
        1,
        lengthSq
          ? ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq
          : 0,
      ),
    );
    minSq = Math.min(
      minSq,
      (point.x - (a.x + t * dx)) ** 2 +
        (point.y - (a.y + t * dy)) ** 2,
    );
  }
  const distance = Math.sqrt(minSq);
  return pointInPolygon(point, polygon) ? distance : -distance;
}

/** Finds a stable interior point near the center of the territory. */
function visualCenter(polygon: Point[], centroid: Point): Point {
  const xs = polygon.map((point) => point.x);
  const ys = polygon.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  let best = centroid;
  let bestDistance = distanceToPolygon(best, polygon);
  const stepX = (maxX - minX) / 16;
  const stepY = (maxY - minY) / 16;

  for (let x = 0; x <= 16; x++) {
    for (let y = 0; y <= 16; y++) {
      const candidate = { x: minX + x * stepX, y: minY + y * stepY };
      const distance = distanceToPolygon(candidate, polygon);
      if (distance > bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }

  let step = Math.max(stepX, stepY) / 2;
  for (let pass = 0; pass < 6; pass++) {
    for (let x = -2; x <= 2; x++) {
      for (let y = -2; y <= 2; y++) {
        const candidate = { x: best.x + x * step, y: best.y + y * step };
        const distance = distanceToPolygon(candidate, polygon);
        if (distance > bestDistance) {
          best = candidate;
          bestDistance = distance;
        }
      }
    }
    step /= 2;
  }
  return { x: Math.round(best.x * 10) / 10, y: Math.round(best.y * 10) / 10 };
}

function labelFits(
  polygon: Point[],
  text: string,
  placement: MapNamePlacement,
  angle: number,
): boolean {
  const words = text.split(' ');
  const lines =
    placement.wrap && words.length > placement.wrap.after
      ? [
          {
            text: words.slice(0, placement.wrap.after).join(' '),
            size: placement.size,
            spacing: placement.spacing ?? 0,
            dy: -placement.wrap.leading / 2,
          },
          {
            text: words.slice(placement.wrap.after).join(' '),
            size: placement.wrap.size2 ?? placement.size,
            spacing: placement.wrap.spacing2 ?? placement.spacing ?? 0,
            dy: placement.wrap.leading / 2,
          },
        ]
      : [
          {
            text,
            size: placement.size,
            spacing: placement.spacing ?? 0,
            dy: 0,
          },
        ];
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  return lines.every((line) => {
    const width =
      measureMapName(line.text, line.size) + line.spacing * line.text.length;
    const height = line.size * 1.1;
    const center = {
      x: placement.x - line.dy * sin,
      y: placement.y + line.dy * cos,
    };
    const corners = [
      [-width / 2, -height / 2],
      [width / 2, -height / 2],
      [width / 2, height / 2],
      [-width / 2, height / 2],
    ].map(([x, y]) => ({
      x: center.x + x * cos - y * sin,
      y: center.y + x * sin + y * cos,
    }));
    return corners.every((corner) => pointInPolygon(corner, polygon));
  });
}

export interface AutoLabelLayout {
  x: number;
  y: number;
  size: number;
  angle: number;
  wrap?: MapNamePlacement['wrap'];
}

function lineWidth(text: string, size: number, spacing: number): number {
  return measureMapName(text, size) + spacing * text.length;
}

function wrapCandidates(
  text: string,
  placement: MapNamePlacement,
  size: number,
  sizeScale: number,
): NonNullable<MapNamePlacement['wrap']>[] {
  const words = text.split(' ');
  if (words.length < 2) return [];
  const leading = size * 1.2;
  const spacing = placement.spacing ?? 0;
  return Array.from({ length: words.length - 1 }, (_, i) => i + 1)
    .map((after) => ({
      after,
      leading,
    }))
    .sort((a, b) => {
      const width = (wrap: NonNullable<MapNamePlacement['wrap']>) => {
        const first = words.slice(0, wrap.after).join(' ');
        const second = words.slice(wrap.after).join(' ');
        return Math.max(
          lineWidth(first, size * sizeScale, spacing),
          lineWidth(
            second,
            size * sizeScale,
            spacing,
          ),
        );
      };
      return width(a) - width(b);
    });
}

/** Finds a readable label angle and optional two-line wrap from territory geometry. */
export function autoLabelLayout(
  path: string,
  name: string,
  placement: MapNamePlacement,
  sizeScale = 1,
  occupied: readonly AutoLabelFootprint[] = [],
): AutoLabelLayout | null {
  const parsed = parsePath(path);
  if (!parsed) return null;
  const components = parsed
    .filter((subpath) => subpath.closed)
    .map((subpath) => {
      const points = flattenSubpath(subpath);
      return { points, axis: polygonAxis(points) };
    })
    .filter((component) => component.axis !== null)
    .sort((a, b) => b.axis!.area - a.axis!.area);
  const largest = components[0];
  if (!largest?.axis) return null;

  const principal =
    largest.axis.ratio >= MIN_AXIS_RATIO ? Math.round(largest.axis.angle) : 0;
  const center = visualCenter(largest.points, largest.axis.center);
  const positions = [center];
  const offsetStep = 4;
  for (let ring = 1; ring <= 16; ring++) {
    const radius = ring * offsetStep;
    for (let direction = 0; direction < 8; direction++) {
      const radians = (direction * Math.PI) / 4;
      positions.push({
        x: center.x + Math.cos(radians) * radius,
        y: center.y + Math.sin(radians) * radius,
      });
    }
  }

  const angles = principal === 0 ? [0] : [0, principal];
  const scaled = (candidate: MapNamePlacement): MapNamePlacement => ({
    ...candidate,
    size: candidate.size * sizeScale,
    wrap: candidate.wrap && {
      ...candidate.wrap,
      leading: candidate.wrap.leading * sizeScale,
      size2: candidate.wrap.size2 && candidate.wrap.size2 * sizeScale,
    },
  });
  const best: { layout: AutoLabelLayout | null; score: number } = {
    layout: null,
    score: Number.NEGATIVE_INFINITY,
  };
  const consider = (candidate: AutoLabelLayout, contained: boolean) => {
    const distance = Math.hypot(candidate.x - center.x, candidate.y - center.y);
    const score =
      SIZE_SCORE_WEIGHT * candidate.size -
      CENTER_DISTANCE_PENALTY * distance -
      ANGLE_PENALTY * Math.abs(candidate.angle) -
      (contained ? 0 : OUTSIDE_TERRITORY_PENALTY);
    if (score > best.score) {
      best.layout = candidate;
      best.score = score;
    }
  };

  for (const angle of angles) {
    for (const position of positions) {
      for (let size = MAX_LABEL_SIZE; size >= MIN_LABEL_SIZE; size -= 0.5) {
        const oneLine: MapNamePlacement = {
          ...placement,
          x: position.x,
          y: position.y,
          size,
          wrap: undefined,
        };
        const oneLineLayout = { ...position, size, angle };
        const oneLineFootprint = autoLabelFootprints(
          name,
          oneLineLayout,
          placement,
          sizeScale,
        );
        if (!overlapsAny(oneLineFootprint, occupied)) {
          const contained = labelFits(largest.points, name, scaled(oneLine), angle);
          consider(oneLineLayout, contained);
        }

        for (const wrap of wrapCandidates(name, placement, size, sizeScale)) {
          const candidate = scaled({ ...oneLine, wrap });
          const wrappedLayout = { ...position, size, angle, wrap };
          const wrappedFootprint = autoLabelFootprints(
            name,
            wrappedLayout,
            placement,
            sizeScale,
          );
          if (!overlapsAny(wrappedFootprint, occupied)) {
            const contained = labelFits(largest.points, name, candidate, angle);
            consider(wrappedLayout, contained);
          }
        }
      }
    }
  }

  if (best.layout) return best.layout;

  const fallbackWraps = wrapCandidates(
    name,
    placement,
    MIN_LABEL_SIZE,
    sizeScale,
  );
  for (let ring = 17; ; ring++) {
    const radius = ring * offsetStep;
    for (let direction = 0; direction < 8; direction++) {
      const radians = (direction * Math.PI) / 4;
      const position = {
        x: center.x + Math.cos(radians) * radius,
        y: center.y + Math.sin(radians) * radius,
      };
      const candidates: AutoLabelLayout[] = [
        { ...position, size: MIN_LABEL_SIZE, angle: 0 },
        ...fallbackWraps.map((wrap) => ({
          ...position,
          size: MIN_LABEL_SIZE,
          angle: 0,
          wrap,
        })),
      ];
      const available = candidates.find(
        (candidate) =>
          !overlapsAny(
            autoLabelFootprints(name, candidate, placement, sizeScale),
            occupied,
          ),
      );
      if (available) return available;
    }
  }
}
