import type {
  GeometryLayer,
  NodeLayer,
  Point,
  ProvinceStyle,
} from '../../types/mapPack';
import {
  parseMultiPolygonPath,
  serializePolygonPath,
} from './polygonGenerator';
import type { StudioEdge } from './studioTypes';

function ptToSegDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2),
  );
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function segOverlap(a1: Point, a2: Point, b1: Point, b2: Point): number {
  const da = Math.hypot(a2.x - a1.x, a2.y - a1.y);
  const db = Math.hypot(b2.x - b1.x, b2.y - b1.y);
  if (da < 0.5 || db < 0.5) return 0;
  const ux = (a2.x - a1.x) / da;
  const uy = (a2.y - a1.y) / da;
  const cross = Math.abs(ux * ((b2.y - b1.y) / db) - uy * ((b2.x - b1.x) / db));
  if (cross > 0.3) return 0;
  const t1 = (b1.x - a1.x) * ux + (b1.y - a1.y) * uy;
  const t2 = (b2.x - a1.x) * ux + (b2.y - a1.y) * uy;
  const lo = Math.max(0, Math.min(t1, t2));
  const hi = Math.min(da, Math.max(t1, t2));
  if (hi - lo <= 0.5) return 0;
  const mid = {
    x: a1.x + ((lo + hi) / 2) * ux,
    y: a1.y + ((lo + hi) / 2) * uy,
  };
  return ptToSegDist(mid, b1, b2) <= 2.5 ? hi - lo : 0;
}

interface SeaRun {
  seas: Set<string>;
  pts: Point[];
  anchor: Point;
  coastDir: 'NC' | 'SC' | 'EC' | 'WC';
}

function pickCoastNames(
  runs: { centroid: Point }[],
  center: Point,
): ('NC' | 'SC' | 'EC' | 'WC')[] {
  const names: ('NC' | 'SC' | 'EC' | 'WC')[] = [];
  const used = new Set<string>();
  const allDirs: ('NC' | 'SC' | 'EC' | 'WC')[] = ['NC', 'SC', 'EC', 'WC'];
  for (const run of runs) {
    const dx = run.centroid.x - center.x;
    const dy = run.centroid.y - center.y;
    const ranked = [
      { d: 'EC' as const, s: dx },
      { d: 'WC' as const, s: -dx },
      { d: 'SC' as const, s: dy },
      { d: 'NC' as const, s: -dy },
    ].sort((a, b) => b.s - a.s);
    const chosen =
      ranked.find((r) => !used.has(r.d))?.d ??
      allDirs.find((d) => !used.has(d)) ??
      'NC';
    used.add(chosen);
    names.push(chosen);
  }
  return names;
}

/**
 * Inspect every COAST province's outer shoreline ring and detect separate sea runs
 * divided by land neighbors or the map frame edge. For any province with >= 2
 * disconnected coastlines, automatically assign DATC-valid split coasts (NC/SC/EC/WC),
 * symmetric `PROV/COAST` fleetAdj references, coastPaths, and coast anchors.
 */
export function assignAutoSplitCoasts(
  nodes: NodeLayer,
  geometry: GeometryLayer,
  provinceStyles: Record<string, ProvinceStyle>,
  edges: StudioEdge[],
): {
  nodes: NodeLayer;
  geometry: GeometryLayer;
  provinceStyles: Record<string, ProvinceStyle>;
  edges: StudioEdge[];
  splitCount: number;
} {
  const provIds = Object.keys(nodes.provinces);
  const ringsByProv = new Map<string, Point[][]>();
  for (const id of provIds) {
    ringsByProv.set(
      id,
      parseMultiPolygonPath(geometry.provinces[id]?.path ?? ''),
    );
  }

  const nextProvs = Object.fromEntries(
    Object.entries(nodes.provinces).map(([k, v]) => [
      k,
      {
        ...v,
        coasts: [...v.coasts],
        armyAdj: [...v.armyAdj],
        fleetAdj: Object.fromEntries(
          Object.entries(v.fleetAdj).map(([ck, arr]) => [ck, [...arr]]),
        ),
      },
    ]),
  );
  const nextGeomProvs = { ...geometry.provinces };
  const nextStyles = { ...provinceStyles };
  let splitCount = 0;

  // Map from "provId|seaId" -> assigned coast code for mirrored references
  const coastByProvSea = new Map<string, string>();
  const splitRunsByProv = new Map<string, SeaRun[]>();

  for (const id of provIds) {
    const prov = nextProvs[id];
    if (prov.type !== 'COAST') continue;
    const poly = ringsByProv.get(id)?.[0];
    if (!poly || poly.length < 3) continue;
    const adjSeas = (prov.fleetAdj[''] ?? []).filter(
      (nb) => nextProvs[nb]?.type === 'SEA',
    );
    const adjLands = prov.armyAdj.filter((nb) => nextProvs[nb]?.type !== 'SEA');
    if (adjSeas.length < 2) continue;

    // Classify each boundary segment by its dominant contacting neighbor
    const edgeInfo: {
      kind: 'sea' | 'land' | 'frame';
      sea?: string;
      pt: Point;
    }[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      let bestSea = '';
      let bestSeaOv = 0;
      let landOv = 0;
      for (const sId of adjSeas) {
        for (const r of ringsByProv.get(sId) ?? []) {
          for (let j = 0; j < r.length; j++) {
            const ov = segOverlap(a, b, r[j], r[(j + 1) % r.length]);
            if (ov > bestSeaOv) {
              bestSeaOv = ov;
              bestSea = sId;
            }
          }
        }
      }
      for (const lId of adjLands) {
        for (const r of ringsByProv.get(lId) ?? []) {
          for (let j = 0; j < r.length; j++) {
            const ov = segOverlap(a, b, r[j], r[(j + 1) % r.length]);
            if (ov > landOv) landOv = ov;
          }
        }
      }
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (bestSeaOv > landOv && bestSeaOv > 0.5) {
        edgeInfo.push({ kind: 'sea', sea: bestSea, pt: mid });
      } else if (landOv > 0.5) {
        edgeInfo.push({ kind: 'land', pt: mid });
      } else {
        edgeInfo.push({ kind: 'frame', pt: mid });
      }
    }

    // Group maximal contiguous 'sea' runs around the cyclic ring (merge wrap-around!)
    const n = edgeInfo.length;
    const rawRuns: { seas: Set<string>; pts: Point[] }[] = [];
    let cur: { seas: Set<string>; pts: Point[] } | null = null;
    for (let i = 0; i < n; i++) {
      const ei = edgeInfo[i];
      if (ei.kind === 'sea' && ei.sea) {
        if (!cur) {
          cur = { seas: new Set(), pts: [] };
          rawRuns.push(cur);
        }
        cur.seas.add(ei.sea);
        cur.pts.push(ei.pt);
      } else {
        cur = null;
      }
    }
    if (
      rawRuns.length >= 2 &&
      edgeInfo[0].kind === 'sea' &&
      edgeInfo[n - 1].kind === 'sea'
    ) {
      const last = rawRuns.pop() as { seas: Set<string>; pts: Point[] };
      for (const s of last.seas) rawRuns[0].seas.add(s);
      rawRuns[0].pts = [...last.pts, ...rawRuns[0].pts];
    }

    if (rawRuns.length < 2) continue;

    // Assign any adjacent sea missed on tiny segments to the nearest run by distance
    for (const sId of adjSeas) {
      if (rawRuns.some((r) => r.seas.has(sId))) continue;
      const sPts = ringsByProv.get(sId)?.[0] ?? [];
      if (!sPts.length) continue;
      let bestR = rawRuns[0];
      let bestD = Number.POSITIVE_INFINITY;
      for (const r of rawRuns) {
        for (const p of r.pts) {
          for (const sp of sPts) {
            const d = Math.hypot(p.x - sp.x, p.y - sp.y);
            if (d < bestD) {
              bestD = d;
              bestR = r;
            }
          }
        }
      }
      bestR.seas.add(sId);
    }

    // Deduplicate runs that ended up covering the exact same sea set
    // Only split if there are at most 4 distinct coastlines (DATC supports NC/SC/EC/WC)
    const unitPt = nextStyles[id]?.unit ?? [0, 0];
    const center = { x: unitPt[0], y: unitPt[1] };
    const runMeta = rawRuns.slice(0, 4).map((r) => {
      const cx = r.pts.reduce((s, p) => s + p.x, 0) / Math.max(1, r.pts.length);
      const cy = r.pts.reduce((s, p) => s + p.y, 0) / Math.max(1, r.pts.length);
      return { ...r, centroid: { x: cx, y: cy } };
    });
    const dirNames = pickCoastNames(runMeta, center);
    const runs: SeaRun[] = runMeta.map((r, idx) => ({
      seas: r.seas,
      pts: r.pts,
      anchor: {
        x: Math.round(center.x * 0.45 + r.centroid.x * 0.55),
        y: Math.round(center.y * 0.45 + r.centroid.y * 0.55),
      },
      coastDir: dirNames[idx],
    }));

    // Replace fleetAdj[''] with keyed split coasts
    prov.coasts = runs.map((r) => r.coastDir);
    prov.fleetAdj = {};
    const coastPaths: Record<string, string> = {};
    const coastAnchors: Record<string, [number, number]> = {};

    for (const run of runs) {
      const seaList = Array.from(run.seas).sort();
      prov.fleetAdj[run.coastDir] = seaList;
      for (const sId of seaList)
        coastByProvSea.set(`${id}|${sId}`, run.coastDir);
      coastAnchors[run.coastDir] = [run.anchor.x, run.anchor.y];
      if (run.pts.length >= 2) {
        const ribbon: Point[] = [
          run.pts[0],
          ...run.pts.slice(1),
          {
            x: Math.round(run.pts[run.pts.length - 1].x * 0.7 + center.x * 0.3),
            y: Math.round(run.pts[run.pts.length - 1].y * 0.7 + center.y * 0.3),
          },
          {
            x: Math.round(run.pts[0].x * 0.7 + center.x * 0.3),
            y: Math.round(run.pts[0].y * 0.7 + center.y * 0.3),
          },
        ];
        coastPaths[run.coastDir] = serializePolygonPath(ribbon);
      }
    }
    nextGeomProvs[id] = { ...nextGeomProvs[id], coastPaths };
    if (nextStyles[id]) {
      nextStyles[id] = { ...nextStyles[id], coasts: coastAnchors };
    }
    splitRunsByProv.set(id, runs);
    splitCount++;
  }

  // Mirror split-coast references symmetrically into adjacent SEA provinces' fleetAdj
  for (const [id, runs] of splitRunsByProv.entries()) {
    // Strip bare `id` from all neighbors' fleetAdj[''] first
    for (const other of Object.values(nextProvs)) {
      if (other.id === id) continue;
      for (const ck of Object.keys(other.fleetAdj)) {
        other.fleetAdj[ck] = other.fleetAdj[ck].filter(
          (t) => t !== id && !t.startsWith(`${id}/`),
        );
      }
    }
    for (const run of runs) {
      const target = `${id}/${run.coastDir}`;
      for (const sId of run.seas) {
        const seaProv = nextProvs[sId];
        if (!seaProv) continue;
        const arr = seaProv.fleetAdj[''] ?? [];
        if (!arr.includes(target))
          seaProv.fleetAdj[''] = [...arr, target].sort();
      }
    }
  }

  // Ensure any starting fleet on a split-coast province specifies a valid coast
  const nextStartingUnits = nodes.startingUnits.map((u) => {
    if (u.unitType !== 'F') return u;
    const p = nextProvs[u.province];
    if (p && p.coasts.length > 0 && (!u.coast || !p.coasts.includes(u.coast))) {
      return { ...u, coast: p.coasts[0] };
    }
    return u;
  });

  // Also drop inland coast-to-coast fleetAdj links on ANY split-coast province's neighbor
  const nextEdges: StudioEdge[] = [];
  for (const e of edges) {
    const aSplit = splitRunsByProv.has(e.from);
    const bSplit = splitRunsByProv.has(e.to);
    if (!aSplit && !bSplit) {
      nextEdges.push(e);
      continue;
    }
    if (e.mode === 'army') {
      nextEdges.push(e);
      continue;
    }
    const pa = nextProvs[e.from];
    const pb = nextProvs[e.to];
    if (pa.type !== 'SEA' && pb.type !== 'SEA') {
      // Split-coast province <-> land neighbor: keep army only (fleets use sea zones)
      nextEdges.push({ ...e, mode: 'army' });
      continue;
    }
    const landId = pa.type === 'SEA' ? e.to : e.from;
    const seaId = pa.type === 'SEA' ? e.from : e.to;
    const coast = coastByProvSea.get(`${landId}|${seaId}`);
    nextEdges.push({
      ...e,
      ...(e.from === landId ? { fromCoast: coast } : { toCoast: coast }),
    });
  }

  return {
    nodes: { ...nodes, provinces: nextProvs, startingUnits: nextStartingUnits },
    geometry: { ...geometry, provinces: nextGeomProvs },
    provinceStyles: nextStyles,
    edges: nextEdges,
    splitCount,
  };
}
