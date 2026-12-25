/**
 * Fits a country's name to whatever land it holds: along the land's own length, on a gentle
 * curve, as large as the land is deep.
 */

type Pt = readonly [number, number];

/** A quadratic curve the name is set along, and the size of its capitals' font. */
export interface NameFit {
  start: Pt;
  control: Pt;
  end: Pt;
  size: number;
}

/** Land as a grid of cells: 1 where the power holds the ground, 2 where it is home land. */
export interface LandGrid {
  cells: Uint8Array;
  width: number;
  height: number;
}

/** Cap height, and the usual advance of a capital, as shares of the font size. */
const CAP_HEIGHT = 0.65;
const ADVANCE = 0.7;
/** The most a name is spread: letters further apart stop reading as one word. */
const MAX_SPREAD = 2.3;
/** How steep a name may run. */
const MAX_TILT = (45 * Math.PI) / 180;
const TILT_STEPS = 9;
/** How much more a cell of home land counts, so Germany is written over Germany, not Sweden. */
const HOME_WEIGHT = 3;
/** The share of the land's depth the capitals may fill. */
const FILL = 0.62;

/** The largest stretch of joined-up land, home land counting for more, as its cells. */
function mainLand({ cells, width, height }: LandGrid): number[] {
  const seen = new Uint8Array(cells.length);
  let best: number[] = [];
  let bestWeight = 0;
  for (let from = 0; from < cells.length; from++) {
    if (!cells[from] || seen[from]) continue;
    const found = [from];
    seen[from] = 1;
    let weight = 0;
    for (let i = 0; i < found.length; i++) {
      const at = found[i];
      weight += cells[at] === 2 ? HOME_WEIGHT : 1;
      const x = at % width;
      const y = (at - x) / width;
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (!cells[next] || seen[next]) continue;
        seen[next] = 1;
        found.push(next);
      }
    }
    if (weight > bestWeight) {
      best = found;
      bestWeight = weight;
    }
  }
  return best;
}

interface Column {
  /** Position along the name, and the middle and half depth of the land there. */
  u: number;
  mid: number;
  half: number;
}

/** The deepest run of land in each column, with the land turned by `tilt`. */
function columnsAt(land: number[], width: number, tilt: number): Column[] {
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const byColumn = new Map<number, number[]>();
  for (const at of land) {
    const x = at % width;
    const y = (at - x) / width;
    const u = Math.round(x * cos + y * sin);
    const v = -x * sin + y * cos;
    const column = byColumn.get(u);
    if (column) column.push(v);
    else byColumn.set(u, [v]);
  }
  const columns: Column[] = [];
  for (const [u, vs] of byColumn) {
    vs.sort((a, b) => a - b);
    let [from, bestFrom, bestTo] = [0, 0, 0];
    for (let i = 1; i <= vs.length; i++) {
      // Turning the grid leaves gaps of up to a cell and a half inside solid land.
      if (i < vs.length && vs[i] - vs[i - 1] < 2.6) continue;
      if (vs[i - 1] - vs[from] > vs[bestTo] - vs[bestFrom]) {
        bestFrom = from;
        bestTo = i - 1;
      }
      from = i;
    }
    const depth = vs[bestTo] - vs[bestFrom];
    columns.push({
      u,
      mid: (vs[bestFrom] + vs[bestTo]) / 2,
      half: (depth + 1) / 2,
    });
  }
  return columns.sort((a, b) => a.u - b.u);
}

/** The parabola through the middles, weighted toward the deepest land: `[a, b, c]` of a+bt+ct². */
function fitCurve(columns: Column[], u0: number, span: number) {
  const m = [0, 0, 0, 0, 0];
  const r = [0, 0, 0];
  for (const { u, mid, half } of columns) {
    const t = (u - u0) / span;
    const w = half * half;
    let p = w;
    for (let i = 0; i < 5; i++) {
      m[i] += p;
      if (i < 3) r[i] += p * mid;
      p *= t;
    }
  }
  // A little stiffness on the bend, so a ragged coast does not swing the name.
  m[4] *= 1.06;
  const det = (a: number[][]) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
    a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
    a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const rows = [
    [m[0], m[1], m[2]],
    [m[1], m[2], m[3]],
    [m[2], m[3], m[4]],
  ];
  const d = det(rows);
  if (Math.abs(d) < 1e-9) return null;
  return [0, 1, 2].map(
    (i) =>
      det(rows.map((row, y) => row.map((v, x) => (x === i ? r[y] : v)))) / d,
  );
}

/**
 * The best place for a name of `letters` letters on this land, in grid cells, or null when the
 * land is too small to hold a name of the smallest size.
 */
export function fitCountryName(
  grid: LandGrid,
  letters: number,
  { min: minSize, max: maxSize }: { min: number; max: number },
): NameFit | null {
  const land = mainLand(grid);
  if (land.length < minSize * minSize) return null;
  let best: (NameFit & { score: number }) | null = null;
  for (let step = 0; step < TILT_STEPS; step++) {
    const tilt = ((step / (TILT_STEPS - 1)) * 2 - 1) * MAX_TILT;
    const columns = columnsAt(land, grid.width, tilt);
    const n = columns.length;
    const stride = Math.max(1, Math.floor(n / 24));
    for (let i = 0; i < n; i += stride) {
      for (let j = i + stride * 3; j <= n; j += stride) {
        const part = columns.slice(i, j);
        const u0 = part[0].u;
        const span = part[part.length - 1].u - u0;
        // A gap in the columns is a strait the name would jump.
        if (span < 4 || span > part.length * 1.15) continue;
        const curve = fitCurve(part, u0, span);
        if (!curve) continue;
        const [a, b, c] = curve;
        if (Math.abs(c) > span * 0.55) continue;
        const room = part
          .map(({ u, mid, half }) => {
            const t = (u - u0) / span;
            return half - Math.abs(a + b * t + c * t * t - mid);
          })
          .sort((p, q) => p - q);
        // A narrow neck here and there is fine; most of the name must sit on land.
        const clear = room[Math.floor(room.length * 0.12)];
        const size = Math.min(
          (clear * 2 * FILL) / CAP_HEIGHT,
          span / (letters * ADVANCE),
          maxSize,
        );
        if (size < minSize) continue;
        const spread = span / (letters * ADVANCE * size);
        const tooWide = Math.max(0, spread - MAX_SPREAD);
        const steep = Math.abs(tilt + Math.atan((b + c) / span));
        const score =
          size * Math.sqrt(span) * Math.exp(-tooWide * 0.8 - steep * 0.55);
        if (best && score <= best.score) continue;
        const back = (u: number, v: number): Pt => [
          u * Math.cos(tilt) - v * Math.sin(tilt),
          u * Math.sin(tilt) + v * Math.cos(tilt),
        ];
        best = {
          start: back(u0, a),
          control: back(u0 + span / 2, a + b / 2),
          end: back(u0 + span, a + b + c),
          size,
          score,
        };
      }
    }
  }
  if (!best) return null;
  const { score: _, ...fit } = best;
  return fit;
}

/** Points along the curve with the distance walked to each. */
function walk({ start, control, end }: NameFit, steps = 160) {
  const points: Pt[] = [];
  const walked: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const at = [0, 1].map(
      (k) =>
        (1 - t) ** 2 * start[k] + 2 * t * (1 - t) * control[k] + t * t * end[k],
    ) as [number, number];
    const last = points[i - 1];
    points.push(at);
    walked.push(
      last ? walked[i - 1] + Math.hypot(at[0] - last[0], at[1] - last[1]) : 0,
    );
  }
  return { points, walked };
}

/** Draws a name along its curve in the context's current ink, its letters spread to fill it. */
export function drawCountryName(
  ctx: CanvasRenderingContext2D,
  name: string,
  fit: NameFit,
  font: (size: number) => string,
) {
  const letters = [...name];
  const { points, walked } = walk(fit);
  const length = walked[walked.length - 1];
  ctx.font = font(fit.size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const widths = letters.map((letter) => ctx.measureText(letter).width);
  const set = widths.reduce((sum, w) => sum + w, 0);
  const gaps = Math.max(1, letters.length - 1);
  const gap = Math.min(
    Math.max(0, (length * 0.92 - set) / gaps),
    (set / letters.length) * (MAX_SPREAD - 1),
  );
  let at = (length - set - gap * gaps) / 2;
  letters.forEach((letter, i) => {
    const middle = at + widths[i] / 2;
    at += widths[i] + gap;
    const j = Math.max(
      1,
      walked.findIndex((w) => w >= middle),
    );
    const [p, q] = [points[j - 1], points[j]];
    const share = (middle - walked[j - 1]) / (walked[j] - walked[j - 1] || 1);
    ctx.save();
    ctx.translate(p[0] + (q[0] - p[0]) * share, p[1] + (q[1] - p[1]) * share);
    ctx.rotate(Math.atan2(q[1] - p[1], q[0] - p[0]));
    ctx.fillText(letter, 0, (fit.size * CAP_HEIGHT) / 2);
    ctx.restore();
  });
}
