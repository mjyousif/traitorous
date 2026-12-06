import type { NodeLayer, Point } from '../../types/mapPack';
import type { FineMesh } from './fineMesh';
import type { BorderGenOptions, StudioEdge } from './studioTypes';

function hash2i(ix: number, iy: number, seed: number): number {
  let h =
    (Math.imul(ix, 374761393) +
      Math.imul(iy, 668265263) +
      Math.imul(seed, 1274126177)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Deterministic 2D multi-octave fBm noise in [-1, 1]. */
export function fbm2d(x: number, y: number, seed: number, octaves = 4): number {
  let total = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const fx = x * freq;
    const fy = y * freq;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = smoothstep(fx - ix);
    const ty = smoothstep(fy - iy);
    const s = seed + o * 1013;
    const v00 = hash2i(ix, iy, s);
    const v10 = hash2i(ix + 1, iy, s);
    const v01 = hash2i(ix, iy + 1, s);
    const v11 = hash2i(ix + 1, iy + 1, s);
    const nx0 = v00 + (v10 - v00) * tx;
    const nx1 = v01 + (v11 - v01) * tx;
    total += (nx0 + (nx1 - nx0) * ty) * 2 * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return norm > 0 ? total / norm : 0;
}

/** Ridged multi-octave noise in [0, 1] peaking along geological watershed lines. */
export function ridgedFbm2d(
  x: number,
  y: number,
  seed: number,
  octaves = 3,
): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = Math.abs(fbm2d(x * freq, y * freq, seed + o * 7919, 2));
    const ridge = Math.max(0, 1 - n * 1.6);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return norm > 0 ? Math.min(1, sum / norm) : 0;
}

export interface DensityMetrics {
  localSpacing: Record<string, number>;
  medianSpacing: number;
  weight: Record<string, number>;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 100;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) * 0.5
    : sorted[mid];
}

/** Derive automatic territory growth weights purely from local graph spacing + terrain. */
export function computeDensityMetrics(
  nodes: NodeLayer,
  nodePositions: Record<string, Point>,
  edges: StudioEdge[],
): DensityMetrics {
  const pids = Object.keys(nodes.provinces).filter((id) =>
    Boolean(nodePositions[id]),
  );
  const nbrMap: Record<string, string[]> = {};
  for (const id of pids) nbrMap[id] = [];
  for (const e of edges) {
    if (!nodePositions[e.from] || !nodePositions[e.to] || e.from === e.to) {
      continue;
    }
    nbrMap[e.from]?.push(e.to);
    nbrMap[e.to]?.push(e.from);
  }

  const localSpacing: Record<string, number> = {};
  for (const pid of pids) {
    const p = nodePositions[pid];
    const nbrs = nbrMap[pid];
    if (nbrs.length > 0) {
      const dists = nbrs.map((nid) => {
        const q = nodePositions[nid];
        return Math.hypot(q.x - p.x, q.y - p.y);
      });
      localSpacing[pid] = Math.max(20, medianOf(dists));
    } else {
      const dists = pids
        .filter((other) => other !== pid)
        .map((other) => {
          const q = nodePositions[other];
          return Math.hypot(q.x - p.x, q.y - p.y);
        })
        .sort((a, b) => a - b)
        .slice(0, 3);
      localSpacing[pid] = Math.max(20, medianOf(dists));
    }
  }

  const medianSpacing = Math.max(25, medianOf(Object.values(localSpacing)));
  const weight: Record<string, number> = {};
  for (const pid of pids) {
    const ptype = nodes.provinces[pid].type;
    const ratio = localSpacing[pid] / medianSpacing;
    const clampedRatio = Math.max(0.42, Math.min(2.0, ratio));
    const terrainMult =
      ptype === 'SEA'
        ? 1.15
        : ptype === 'IMPASSABLE'
          ? 0.72
          : ptype === 'COAST'
            ? 0.96
            : 1.0;
    weight[pid] = clampedRatio * terrainMult;
  }
  return { localSpacing, medianSpacing, weight };
}

export interface PhysicalFields {
  elevation: Float32Array;
  ridge: Float32Array;
}

/** Synthesize coherent continuous landmass/sea elevation and ridge watershed fields across all micro-cells. */
export function computePhysicalFields(
  mesh: FineMesh,
  nodes: NodeLayer,
  nodePositions: Record<string, Point>,
  localSpacing: Record<string, number>,
  medianSpacing: number,
  options: BorderGenOptions,
): PhysicalFields {
  const nCells = mesh.cells.length;
  const elevation = new Float32Array(nCells);
  const ridge = new Float32Array(nCells);
  const pids = Object.keys(nodes.provinces).filter((id) =>
    Boolean(nodePositions[id]),
  );

  const nodeInfos = pids.map((pid) => {
    const ptype = nodes.provinces[pid].type;
    const polarity =
      ptype === 'SEA'
        ? -1.35
        : ptype === 'IMPASSABLE'
          ? 0.95
          : ptype === 'COAST'
            ? 0.58
            : 1.05;
    const radius = Math.max(22, (localSpacing[pid] ?? medianSpacing) * 0.68);
    return {
      pt: nodePositions[pid],
      polarity,
      invRadius: 1 / radius,
    };
  });

  const rough = options.coastRoughness ?? 0.6;
  const noiseAmp = 0.22 + rough * 0.34;
  const elevFreq = 1 / Math.max(28, medianSpacing * 1.15);
  const ridgeFreq = 1 / Math.max(24, medianSpacing * 0.85);

  for (let i = 0; i < nCells; i++) {
    const c = mesh.cells[i].center;
    let wSum = 0;
    let vSum = 0;
    for (let j = 0; j < nodeInfos.length; j++) {
      const node = nodeInfos[j];
      const dx = c.x - node.pt.x;
      const dy = c.y - node.pt.y;
      const dScaled = Math.hypot(dx, dy) * node.invRadius;
      const d2 = dScaled * dScaled;
      const w = 1 / (0.02 + d2 * d2);
      wSum += w;
      vSum += w * node.polarity;
    }
    const baseElev = wSum > 0 ? vSum / wSum : 0;
    const nVal = fbm2d(c.x * elevFreq, c.y * elevFreq, options.seed + 17, 4);
    elevation[i] = baseElev + nVal * noiseAmp;
    ridge[i] = ridgedFbm2d(
      c.x * ridgeFreq,
      c.y * ridgeFreq,
      options.seed + 307,
      3,
    );
  }

  return { elevation, ridge };
}
