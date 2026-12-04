import { describe, expect, it } from 'vitest';
import type { Point } from '../../types/mapPack';
import { auditBorderFidelity } from './borderFidelity';
import { generateBordersFromGraph, parsePolygonPath } from './polygonGenerator';
import {
  createAegeanStarterDraft,
  createBlankStarterDraft,
} from './studioTemplates';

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

describe('dualGraphBorders & borderFidelity', () => {
  it('achieves 100% canonical border fidelity, full-bleed extent, and centered nodes on Aegean and Blank starters', () => {
    for (const draft of [
      createAegeanStarterDraft(),
      createBlankStarterDraft(),
    ]) {
      const report = auditBorderFidelity(
        draft.nodes,
        draft.edges,
        draft.geometry,
      );
      expect(report.missingBorders).toEqual([]);
      expect(report.phantomBorders).toEqual([]);
      expect(report.matchedEdgeCount).toBe(report.canonicalEdgeCount);

      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const [pid, geom] of Object.entries(draft.geometry.provinces)) {
        const poly = parsePolygonPath(geom.path);
        for (const p of poly) {
          minX = Math.min(minX, p.x);
          maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y);
          maxY = Math.max(maxY, p.y);
        }
        expect(pointInPoly(draft.nodePositions[pid], poly)).toBe(true);
      }
      expect(minX).toBeCloseTo(draft.manifest.viewBox.x, 0);
      expect(maxX).toBeCloseTo(
        draft.manifest.viewBox.x + draft.manifest.viewBox.width,
        0,
      );
      expect(minY).toBeCloseTo(draft.manifest.viewBox.y, 0);
      expect(maxY).toBeCloseTo(
        draft.manifest.viewBox.y + draft.manifest.viewBox.height,
        0,
      );
    }
  });

  it('keeps OLY impassable adjacencies empty while using its border-only edges', () => {
    const draft = createAegeanStarterDraft();
    expect(draft.edges.some((e) => e.mode === 'border')).toBe(true);
    expect(draft.nodes.provinces.OLY.armyAdj).toEqual([]);
    expect(draft.nodes.provinces.OLY.fleetAdj).toEqual({});
  });

  it('catches missing ION-CRE border under classic Voronoi but fixes it under Canonical Organic', () => {
    const draft = createAegeanStarterDraft();
    const voronoi = generateBordersFromGraph(
      draft.nodes,
      draft.nodePositions,
      draft.style.provinces,
      draft.manifest.viewBox,
      {
        style: 'classic',
        smoothing: 0,
        organicJitter: 0,
        seed: 42,
        autoPlaceAnchors: true,
      },
      draft.edges,
    );
    const voronoiAudit = auditBorderFidelity(
      draft.nodes,
      draft.edges,
      voronoi.geometry,
    );
    expect(voronoiAudit.missingBorders).toContainEqual(['CRE', 'ION']);

    const dual = generateBordersFromGraph(
      draft.nodes,
      draft.nodePositions,
      draft.style.provinces,
      draft.manifest.viewBox,
      {
        style: 'dual',
        smoothing: 2,
        organicJitter: 0.18,
        coastRoughness: 0.6,
        inlandMeander: 0.35,
        curveSmoothing: 1,
        straightSeaLanes: true,
        seed: 42,
        autoPlaceAnchors: true,
      },
      draft.edges,
    );
    const dualAudit = auditBorderFidelity(
      draft.nodes,
      draft.edges,
      dual.geometry,
    );
    expect(dualAudit.missingBorders).toEqual([]);
    expect(dualAudit.phantomBorders).toEqual([]);
  });
});
