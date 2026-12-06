/**
 * Hand-drawn order lines without an SVG filter: a straight or quadratic path is sampled into
 * short steps and each point is nudged sideways by smooth, seeded noise. The result is a plain
 * polyline, so it costs nothing at draw time and the same order always wobbles the same way.
 */

interface Pt {
  x: number;
  y: number;
}

/** Distance between samples along the line, in map units. */
const STEP = 6;

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Points of an `M … L …` / `M … Q …` path, the only shapes the order layers build. */
function samplePath(d: string): Pt[] | null {
  const tokens = d.match(/[MLQ]|-?\d*\.?\d+(?:e-?\d+)?/gi);
  if (!tokens) return null;
  const pts: Pt[] = [];
  let i = 0;
  let cur: Pt | null = null;
  const num = () => Number(tokens[i++]);
  const line = (to: Pt) => {
    if (!cur) return;
    const n = Math.max(
      1,
      Math.ceil(Math.hypot(to.x - cur.x, to.y - cur.y) / STEP),
    );
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      pts.push({
        x: cur.x + (to.x - cur.x) * t,
        y: cur.y + (to.y - cur.y) * t,
      });
    }
  };
  while (i < tokens.length) {
    const cmd = tokens[i++].toUpperCase();
    if (cmd === 'M') {
      cur = { x: num(), y: num() };
      pts.push(cur);
    } else if (cmd === 'L') {
      const to = { x: num(), y: num() };
      line(to);
      cur = to;
    } else if (cmd === 'Q') {
      const c = { x: num(), y: num() };
      const to = { x: num(), y: num() };
      if (!cur) return null;
      const from: Pt = cur;
      const length =
        Math.hypot(c.x - from.x, c.y - from.y) +
        Math.hypot(to.x - c.x, to.y - c.y);
      const n = Math.max(2, Math.ceil(length / STEP));
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const u = 1 - t;
        pts.push({
          x: u * u * from.x + 2 * u * t * c.x + t * t * to.x,
          y: u * u * from.y + 2 * u * t * c.y + t * t * to.y,
        });
      }
      cur = to;
    } else {
      return null;
    }
  }
  return pts.length >= 2 ? pts : null;
}

/**
 * `d` redrawn with a sideways wobble of at most `amplitude` map units, seeded by `seed`. The
 * ends stay where they were, so arrowheads and rings still meet the line. An amplitude of 0, or
 * a path this cannot read, returns `d` unchanged.
 */
export function wobblePath(d: string, amplitude: number, seed: string): string {
  if (!(amplitude > 0)) return d;
  const pts = samplePath(d);
  if (!pts) return d;
  const h = hashSeed(seed);
  const phase1 = ((h & 0xffff) / 0xffff) * Math.PI * 2;
  const phase2 = ((h >>> 16) / 0xffff) * Math.PI * 2;
  let travelled = 0;
  const out = pts.map((p, idx) => {
    if (idx > 0)
      travelled += Math.hypot(p.x - pts[idx - 1].x, p.y - pts[idx - 1].y);
    return travelled;
  });
  const total = out[out.length - 1] || 1;
  const coords = pts.map((p, idx) => {
    const prev = pts[Math.max(0, idx - 1)];
    const next = pts[Math.min(pts.length - 1, idx + 1)];
    const len = Math.hypot(next.x - prev.x, next.y - prev.y) || 1;
    const nx = -(next.y - prev.y) / len;
    const ny = (next.x - prev.x) / len;
    const s = out[idx];
    // Two slow waves for drift and one quick one for the tremor of a pencil.
    const noise =
      0.6 * Math.sin(s / 23 + phase1) +
      0.3 * Math.sin(s / 9.5 + phase2) +
      0.1 * Math.sin(s / 3.1 + phase1 * 2);
    const taper = Math.min(1, s / 12, (total - s) / 12);
    const off = amplitude * noise * Math.max(0, taper);
    return `${(p.x + nx * off).toFixed(1)},${(p.y + ny * off).toFixed(1)}`;
  });
  return `M ${coords[0]} L ${coords.slice(1).join(' ')}`;
}
