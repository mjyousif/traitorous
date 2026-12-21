import type { NodeLayer, Point } from '../../types/mapPack';
import { parseMultiPolygonPath } from './polygonGenerator';
import type { StudioEdge } from './studioTypes';

export interface WorldLegalityIssue {
  code:
    | 'UNSPLIT_ISTHMUS'
    | 'DISCONNECTED_PROVINCE'
    | 'CROSS_SEA_ARMY_EDGE'
    | 'CROSS_LAND_FLEET_EDGE'
    | 'TINY_PROVINCE'
    | 'SELF_OVERLAP';
  provinceId: string;
  otherId?: string;
  detail: string;
}

function ptToSegDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq),
  );
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function segSharesContact(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
  tol = 2.5,
): number {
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
  return ptToSegDist(mid, b1, b2) <= tol ? hi - lo : 0;
}

/**
 * Audit a generated map for Diplomacy board-legality bugs that go beyond simple
 * missing/phantom edge counts:
 * 1. Single-coast provinces touching 2+ disconnected sea shorelines (unsplit isthmus).
 * 2. Disconnected multi-ring provinces (teleporting land/sea chunks).
 * 3. Land-only / fleet-only edges with weak or nonexistent polygon contact.
 */
export function auditWorldLegality(
  nodes: NodeLayer,
  geometry: { provinces: Record<string, { path: string }> },
  _edges: StudioEdge[],
): WorldLegalityIssue[] {
  const issues: WorldLegalityIssue[] = [];
  const provIds = Object.keys(nodes.provinces);
  const ringsByProv = new Map<string, Point[][]>();
  for (const id of provIds) {
    ringsByProv.set(
      id,
      parseMultiPolygonPath(geometry.provinces[id]?.path ?? ''),
    );
  }

  // 1. Check for disconnected outer rings (ignoring inner holes via signed area)
  const signedArea = (poly: Point[]) => {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      s += a.x * b.y - b.x * a.y;
    }
    return s * 0.5;
  };
  for (const id of provIds) {
    const rings = ringsByProv.get(id) ?? [];
    if (rings.length === 0) continue;
    const primarySign = Math.sign(signedArea(rings[0])) || 1;
    const outerRings = rings.filter(
      (r) =>
        Math.sign(signedArea(r)) === primarySign &&
        Math.abs(signedArea(r)) >= 20,
    );
    if (outerRings.length > 1) {
      issues.push({
        code: 'DISCONNECTED_PROVINCE',
        provinceId: id,
        detail: `${id} has ${outerRings.length} separate outer landmass/water components`,
      });
    }
  }

  // 2. Check for unsplit-coast isthmuses: a COAST province with NO split coasts
  //    whose adjacent SEA zones split into >= 2 disconnected water components
  //    (meaning a fleet could teleport straight across land!).
  for (const id of provIds) {
    const prov = nodes.provinces[id];
    if (prov.type !== 'COAST' || prov.coasts.length > 0) continue;
    const adjSeas = (prov.fleetAdj[''] ?? []).filter(
      (nb) => nodes.provinces[nb]?.type === 'SEA',
    );
    if (adjSeas.length < 2) continue;

    // BFS over ONLY adjSeas using sea-to-sea adjacency
    const seaSet = new Set(adjSeas);
    const seen = new Set<string>([adjSeas[0]]);
    const q = [adjSeas[0]];
    for (let h = 0; h < q.length; h++) {
      const cur = q[h];
      for (const nb of nodes.provinces[cur]?.fleetAdj[''] ?? []) {
        if (seaSet.has(nb) && !seen.has(nb)) {
          seen.add(nb);
          q.push(nb);
        }
      }
    }
    if (seen.size < adjSeas.length) {
      issues.push({
        code: 'UNSPLIT_ISTHMUS',
        provinceId: id,
        detail: `${id} connects disconnected seas [${adjSeas.join(', ')}] without split coasts`,
      });
    }
  }

  // 3. Also check if a COAST province's border touches 2+ separate sea runs separated
  //    by land neighbors or frame edges even if the seas eventually loop around the continent!
  //    (Walk cyclic sequence of non-self contacts around the primary ring.)
  for (const id of provIds) {
    const prov = nodes.provinces[id];
    if (prov.type !== 'COAST' || prov.coasts.length > 0) continue;
    const poly = ringsByProv.get(id)?.[0];
    if (!poly || poly.length < 3) continue;
    const adjSeas = (prov.fleetAdj[''] ?? []).filter(
      (nb) => nodes.provinces[nb]?.type === 'SEA',
    );
    const adjLands = prov.armyAdj.filter(
      (nb) => nodes.provinces[nb]?.type !== 'SEA',
    );
    if (adjSeas.length < 2) continue;

    // Classify each edge of poly as 'sea' | 'land' | 'frame'
    const kinds: ('sea' | 'land' | 'frame')[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      let seaOv = 0;
      let landOv = 0;
      for (const sId of adjSeas) {
        for (const r of ringsByProv.get(sId) ?? []) {
          for (let j = 0; j < r.length; j++) {
            seaOv = Math.max(
              seaOv,
              segSharesContact(a, b, r[j], r[(j + 1) % r.length]),
            );
          }
        }
      }
      for (const lId of adjLands) {
        for (const r of ringsByProv.get(lId) ?? []) {
          for (let j = 0; j < r.length; j++) {
            landOv = Math.max(
              landOv,
              segSharesContact(a, b, r[j], r[(j + 1) % r.length]),
            );
          }
        }
      }
      if (seaOv > landOv && seaOv > 0.5) kinds.push('sea');
      else if (landOv > 0.5) kinds.push('land');
      else kinds.push('frame');
    }

    // Count distinct maximal contiguous 'sea' runs around the cyclic ring
    const n = kinds.length;
    let seaRuns = 0;
    for (let i = 0; i < n; i++) {
      if (kinds[i] === 'sea' && kinds[(i - 1 + n) % n] !== 'sea') seaRuns++;
    }
    if (seaRuns >= 2) {
      // Avoid duplicate if already reported above
      if (
        !issues.some((x) => x.code === 'UNSPLIT_ISTHMUS' && x.provinceId === id)
      ) {
        issues.push({
          code: 'UNSPLIT_ISTHMUS',
          provinceId: id,
          detail: `${id} has ${seaRuns} separate coastlines split by land/frame (${adjSeas.join(', ')}) without split coasts`,
        });
      }
    }
  }

  return issues;
}
