import { describe, expect, it } from 'vitest';
import {
  buildStandaloneCoastlineSvg,
  countPolygonVertices,
  createLocalProjector,
  enforceVertexBudget,
  normalizeProjectedCoords,
  polygonsToSvgPath,
  simplifyRing,
} from './geoProject';
import { DEFAULT_VIEWBOX, type GeoBBox, type ProjectedPolygon } from './types';

describe('geoProject', () => {
  it('compresses east-west width at high latitudes with equirectangular projection', () => {
    const bbox: GeoBBox = { minLon: 10, minLat: 58, maxLon: 20, maxLat: 62 };
    const project = createLocalProjector(bbox, 'equirectangular');
    const west = project([10, 60]);
    const east = project([20, 60]);
    const south = project([15, 58]);
    const north = project([15, 62]);

    const dx = east.x - west.x;
    const dy = south.y - north.y; // y inverted
    // 10 deg lon * cos(60°) == 5, vs 4 deg lat == 4 -> ratio ~1.25 (not 2.5!)
    expect(dx).toBeCloseTo(5, 2);
    expect(dy).toBeCloseTo(4, 2);
    expect(dx / dy).toBeCloseTo(1.25, 2);
  });

  it('supports Albers Equal Area and safely falls back near the equator', () => {
    const med: GeoBBox = { minLon: -10, minLat: 30, maxLon: 40, maxLat: 48 };
    const albers = createLocalProjector(med, 'albers');
    const center = albers([15, 39]);
    expect(Number.isFinite(center.x)).toBe(true);
    expect(Number.isFinite(center.y)).toBe(true);
    expect(center.x).toBeCloseTo(0, 5);
    expect(center.y).toBeCloseTo(0, 5);

    const eq: GeoBBox = { minLon: -10, minLat: -5, maxLon: 10, maxLat: 5 };
    const eqProj = createLocalProjector(eq, 'albers');
    const p = eqProj([5, 2]);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
  });

  it('normalizes bbox corners cleanly inside 0 0 1200 900 viewBox', () => {
    const bbox: GeoBBox = { minLon: -10, minLat: 30, maxLon: 40, maxLat: 48 };
    const { toViewBox } = normalizeProjectedCoords(
      bbox,
      'albers',
      DEFAULT_VIEWBOX,
    );
    const corners: [number, number][] = [
      [bbox.minLon, bbox.minLat],
      [bbox.maxLon, bbox.minLat],
      [bbox.maxLon, bbox.maxLat],
      [bbox.minLon, bbox.maxLat],
    ];
    for (const c of corners) {
      const p = toViewBox(c);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1200);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(900);
    }
  });

  it('simplifies noisy rings to fit within the vertex budget while keeping >= 3 vertices', () => {
    const ring = Array.from({ length: 120 }, (_, i) => {
      const angle = (i / 120) * Math.PI * 2;
      const r = 100 + (i % 2 === 0 ? 1.5 : -1.5);
      return { x: 400 + Math.cos(angle) * r, y: 400 + Math.sin(angle) * r };
    });
    expect(simplifyRing(ring, 5).length).toBeLessThan(ring.length);

    const polys: ProjectedPolygon[] = [{ outer: ring, holes: [] }];
    const simplified = enforceVertexBudget(polys, 28);
    expect(countPolygonVertices(simplified)).toBeLessThanOrEqual(28);
    expect(simplified[0].outer.length).toBeGreaterThanOrEqual(3);
  });

  it('builds a clean standalone filter-free SVG coastline document', () => {
    const d = polygonsToSvgPath([
      {
        outer: [
          { x: 10, y: 10 },
          { x: 100, y: 10 },
          { x: 100, y: 100 },
        ],
        holes: [],
      },
    ]);
    const svg = buildStandaloneCoastlineSvg(DEFAULT_VIEWBOX, d);
    expect(svg).toContain('viewBox="0 0 1200 900"');
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg).not.toContain('<filter');
  });
});
