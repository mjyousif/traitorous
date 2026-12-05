import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type {
  MapManifest,
  NodeLayer,
  Point,
  StyleLayer,
} from '../../types/mapPack';
import { auditBorderFidelity } from './borderFidelity';
import { buildOrganicBorderCells } from './organicBorderEngine';
import { edgesFromNodeLayer } from './planarGraph';
import {
  generateBordersFromGraph,
  parsePolygonPath,
  serializePolygonPath,
} from './polygonGenerator';
import {
  createAegeanStarterDraft,
  createBlankStarterDraft,
} from './studioTemplates';
import type { BorderGenOptions, StudioEdge } from './studioTypes';

const DEFAULT_OPTS: BorderGenOptions = {
  style: 'dual',
  smoothing: 2,
  organicJitter: 0.18,
  coastRoughness: 0.6,
  inlandMeander: 0.35,
  curveSmoothing: 1,
  straightSeaLanes: true,
  seed: 42,
  autoPlaceAnchors: true,
};

function pointInPoly(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if (
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function loadEurope1901Graph(): {
  manifest: MapManifest;
  nodes: NodeLayer;
  nodePositions: Record<string, Point>;
  edges: StudioEdge[];
} {
  const root = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../maps/europe_1901',
  );
  const manifest = JSON.parse(
    readFileSync(join(root, 'manifest.json'), 'utf8'),
  ) as MapManifest;
  const nodes = JSON.parse(
    readFileSync(join(root, 'nodes.json'), 'utf8'),
  ) as NodeLayer;
  const style = JSON.parse(
    readFileSync(join(root, 'style.json'), 'utf8'),
  ) as StyleLayer;

  const nodePositions: Record<string, Point> = {};
  for (const pid of Object.keys(nodes.provinces)) {
    const unit = style.provinces[pid]?.unit;
    if (unit) nodePositions[pid] = { x: unit[0], y: unit[1] };
  }
  const swiBorders: StudioEdge[] = ['BUR', 'MAR', 'PIE', 'TYR', 'MUN'].map(
    (nbr) => ({
      id: `e_${nbr < 'SWI' ? `${nbr}_SWI` : `SWI_${nbr}`}`,
      from: nbr < 'SWI' ? nbr : 'SWI',
      to: nbr < 'SWI' ? 'SWI' : nbr,
      mode: 'border',
    }),
  );
  return {
    manifest,
    nodes,
    nodePositions,
    edges: [...edgesFromNodeLayer(nodes), ...swiBorders],
  };
}

describe('organicBorderEngine & 1901 Europe Benchmark', () => {
  it('achieves 100% canonical fidelity on Aegean and Blank starters within interactive budget', () => {
    for (const [label, draft] of [
      ['Aegean', createAegeanStarterDraft()],
      ['Blank', createBlankStarterDraft()],
    ] as const) {
      const t0 = performance.now();
      const built = buildOrganicBorderCells(
        draft.nodes,
        draft.nodePositions,
        draft.manifest.viewBox,
        DEFAULT_OPTS,
        draft.edges,
      );
      const ms = Math.round(performance.now() - t0);
      expect(built.unclaimedCells).toBe(0);

      const geomProvs: Record<string, { path: string }> = {};
      for (const [pid, poly] of built.cells.entries()) {
        expect(poly.length).toBeGreaterThanOrEqual(3);
        expect(pointInPoly(draft.nodePositions[pid], poly)).toBe(true);
        geomProvs[pid] = { path: serializePolygonPath(poly) };
      }
      const report = auditBorderFidelity(draft.nodes, draft.edges, {
        provinces: geomProvs,
        impassableShapes: [],
      });
      console.info(
        `[Organic ${label}] cells=${built.meshCells} ms=${ms} fidelity=${report.matchedEdgeCount}/${report.canonicalEdgeCount} missing=${report.missingBorders.length} phantom=${report.phantomBorders.length}`,
      );
      expect(report.missingBorders).toEqual([]);
      // Degree-3 Voronoi meshes resolve chordless 4-cycles (e.g. Blank ALF-BET-BAY-MID; Aegean ATH-THS-NAE-AEG, ION-LAC-AEG-CRE) across one diagonal
      expect(report.phantomBorders.length).toBeLessThanOrEqual(
        label === 'Blank' ? 1 : 2,
      );
      expect(ms).toBeLessThan(600);
    }
  });

  it('benchmarks 76-province 1901 Europe (curved edges + SWI borders) vs old algorithm', () => {
    const europe = loadEurope1901Graph();
    const tOld0 = performance.now();
    const oldGeom = generateBordersFromGraph(
      europe.nodes,
      europe.nodePositions,
      {},
      europe.manifest.viewBox,
      DEFAULT_OPTS,
      europe.edges,
    );
    const oldMs = Math.round(performance.now() - tOld0);
    const oldAudit = auditBorderFidelity(
      europe.nodes,
      europe.edges,
      oldGeom.geometry,
    );

    const tNew0 = performance.now();
    const built = buildOrganicBorderCells(
      europe.nodes,
      europe.nodePositions,
      europe.manifest.viewBox,
      DEFAULT_OPTS,
      europe.edges,
    );
    const newMs = Math.round(performance.now() - tNew0);

    const newGeomProvs: Record<string, { path: string }> = {};
    let insideCount = 0;
    for (const [pid, poly] of built.cells.entries()) {
      expect(poly.length).toBeGreaterThanOrEqual(3);
      for (const pt of poly) {
        expect(Number.isFinite(pt.x)).toBe(true);
        expect(Number.isFinite(pt.y)).toBe(true);
      }
      if (pointInPoly(europe.nodePositions[pid], poly)) insideCount++;
      newGeomProvs[pid] = { path: serializePolygonPath(poly) };
    }
    const newAudit = auditBorderFidelity(europe.nodes, europe.edges, {
      provinces: newGeomProvs,
      impassableShapes: [],
    });

    console.info(
      `[Europe 1901 OLD] ms=${oldMs} polys=${Object.keys(oldGeom.geometry.provinces).length}/76 matched=${oldAudit.matchedEdgeCount}/${oldAudit.canonicalEdgeCount} missing=${oldAudit.missingBorders.length} phantom=${oldAudit.phantomBorders.length}`,
    );
    console.info(
      `[Europe 1901 NEW] ms=${newMs} cells=${built.meshCells} unclaimed=${built.unclaimedCells} polys=${built.cells.size}/76 nodesInside=${insideCount}/76 matched=${newAudit.matchedEdgeCount}/${newAudit.canonicalEdgeCount} missing=${newAudit.missingBorders.length} phantom=${newAudit.phantomBorders.length}`,
    );
    if (newAudit.missingBorders.length > 0) {
      console.info(
        '[Europe 1901 NEW missing sample]:',
        newAudit.missingBorders.slice(0, 12),
      );
    }
    if (newAudit.phantomBorders.length > 0) {
      console.info(
        '[Europe 1901 NEW phantom sample]:',
        newAudit.phantomBorders.slice(0, 12),
      );
    }

    expect(built.cells.size).toBe(76);
    expect(built.unclaimedCells).toBe(0);
    expect(insideCount).toBe(76);
    // The seeds are the map pack's unit spots, so moving a unit in style.json
    // can shift this count by a border or two.
    expect(newAudit.matchedEdgeCount).toBeGreaterThanOrEqual(203);
    expect(newAudit.matchedEdgeCount).toBeGreaterThan(
      oldAudit.matchedEdgeCount,
    );
    expect(newAudit.phantomBorders).toEqual([]);
    expect(
      parsePolygonPath(newGeomProvs.SWI.path).length,
    ).toBeGreaterThanOrEqual(3);
  });
});
