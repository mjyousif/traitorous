import { describe, expect, it } from 'vitest';
import { bridgeMissingLandEdges } from './bridgeMissingLandEdges';
import {
  computeGeodesicLandFlood,
  UNSEEDED_IMPASSABLE_OWNER,
} from './geodesicLandFlood';
import { extractOwnerMaskPolygons } from './ownerMaskRings';
import type { ProjectedPolygon } from './types';

describe('geodesicLandFlood (Weighted Fast Marching)', () => {
  it('never crosses a water strait between two separate landmasses', () => {
    const viewBox = { x: 0, y: 0, width: 100, height: 60 };
    const leftIsland: ProjectedPolygon = {
      outer: [
        { x: 5, y: 5 },
        { x: 40, y: 5 },
        { x: 40, y: 55 },
        { x: 5, y: 55 },
      ],
      holes: [],
    };
    const rightIsland: ProjectedPolygon = {
      outer: [
        { x: 60, y: 5 },
        { x: 95, y: 5 },
        { x: 95, y: 55 },
        { x: 60, y: 55 },
      ],
      holes: [],
    };
    const grid = computeGeodesicLandFlood(
      viewBox,
      [leftIsland, rightIsland],
      [
        { x: 20, y: 30 },
        { x: 80, y: 30 },
      ],
      100,
    );

    expect(grid.owner[30 * grid.width + 38]).toBe(0);
    expect(grid.owner[30 * grid.width + 62]).toBe(1);
    expect(grid.owner[30 * grid.width + 50]).toBe(-1);
  });

  it('snaps the border toward a high-cost country border line even when nodes are off-center', () => {
    const viewBox = { x: 0, y: 0, width: 100, height: 60 };
    const land: ProjectedPolygon = {
      outer: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 0, y: 60 },
      ],
      holes: [],
    };
    const grid = computeGeodesicLandFlood(
      viewBox,
      [land],
      [
        { x: 15, y: 30 },
        { x: 75, y: 30 },
      ],
      100,
      {
        borderLines: [
          [
            { x: 55, y: 0 },
            { x: 55, y: 60 },
          ],
        ],
      },
      { borderCost: 30 },
    );

    expect(grid.owner[30 * grid.width + 52]).toBe(0);
    expect(grid.owner[30 * grid.width + 58]).toBe(1);
  });

  it('preserves interior enclave holes instead of swallowing them into the outer polygon', () => {
    const viewBox = { x: 0, y: 0, width: 100, height: 60 };
    const land: ProjectedPolygon = {
      outer: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 0, y: 60 },
      ],
      holes: [],
    };
    // Center node surrounded by a high-cost box ring; outer node floods around it.
    const ring: ProjectedPolygon = {
      outer: [
        { x: 35, y: 15 },
        { x: 65, y: 15 },
        { x: 65, y: 45 },
        { x: 35, y: 45 },
      ],
      holes: [],
    };
    const grid = computeGeodesicLandFlood(
      viewBox,
      [land],
      [
        { x: 10, y: 30 },
        { x: 50, y: 30 },
      ],
      100,
      {
        borderLines: [[...ring.outer, ring.outer[0]]],
      },
      { borderCost: 50 },
    );

    // Build an artificial enclave directly to guarantee owner 1 is fully encircled by owner 0.
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const inside = x >= 40 && x <= 60 && y >= 20 && y <= 40;
        grid.owner[y * grid.width + x] = inside ? 1 : 0;
      }
    }

    const outerPolys = extractOwnerMaskPolygons(grid, 0, 1);
    expect(outerPolys).toHaveLength(1);
    expect(outerPolys[0].holes).toHaveLength(1);
    expect(outerPolys[0].holes[0].length).toBeGreaterThanOrEqual(4);

    const innerPolys = extractOwnerMaskPolygons(grid, 1, 1);
    expect(innerPolys).toHaveLength(1);
    expect(innerPolys[0].holes).toHaveLength(0);
  });

  it('lowers crossing friction along landCorridors when corridorFactor < 1', () => {
    const viewBox = { x: 0, y: 0, width: 100, height: 60 };
    const land: ProjectedPolygon = {
      outer: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 0, y: 60 },
      ],
      holes: [],
    };
    const borderWall = [
      [
        { x: 40, y: 0 },
        { x: 40, y: 60 },
      ],
    ];
    const nodes = [
      { x: 10, y: 30 },
      { x: 80, y: 30 },
    ];
    const corridors: [{ x: number; y: number }, { x: number; y: number }][] = [
      [nodes[0], nodes[1]],
    ];

    const withBias = computeGeodesicLandFlood(
      viewBox,
      [land],
      nodes,
      100,
      { borderLines: borderWall, landCorridors: corridors },
      { borderCost: 30, corridorFactor: 0.2 },
    );
    const noBias = computeGeodesicLandFlood(
      viewBox,
      [land],
      nodes,
      100,
      { borderLines: borderWall, landCorridors: corridors },
      { borderCost: 30, corridorFactor: 1 },
    );

    // At the corridor midpoint (x=45, y=30), node 0 should travel much farther with bias enabled.
    expect(withBias.dist[30 * withBias.width + 45]).toBeLessThan(
      noBias.dist[30 * noBias.width + 45],
    );
  });

  it('caps the longest grid axis on extreme tall/narrow viewBoxes to prevent tab freezes', () => {
    const viewBox = { x: 0, y: 0, width: 200, height: 1200 };
    const land: ProjectedPolygon = {
      outer: [
        { x: 20, y: 20 },
        { x: 180, y: 20 },
        { x: 180, y: 1180 },
        { x: 20, y: 1180 },
      ],
      holes: [],
    };
    const grid = computeGeodesicLandFlood(
      viewBox,
      [land],
      [{ x: 100, y: 600 }],
      260,
    );
    expect(grid.height).toBeLessThanOrEqual(260);
    expect(grid.width * grid.height).toBeLessThanOrEqual(260 * 260);
  });

  it('marks distant unseeded landmasses across open water as UNSEEDED_IMPASSABLE_OWNER', () => {
    const viewBox = { x: 0, y: 0, width: 200, height: 80 };
    const leftIsland: ProjectedPolygon = {
      outer: [
        { x: 10, y: 10 },
        { x: 60, y: 10 },
        { x: 60, y: 70 },
        { x: 10, y: 70 },
      ],
      holes: [],
    };
    const rightUnseeded: ProjectedPolygon = {
      outer: [
        { x: 130, y: 10 },
        { x: 190, y: 10 },
        { x: 190, y: 70 },
        { x: 130, y: 70 },
      ],
      holes: [],
    };
    const grid = computeGeodesicLandFlood(
      viewBox,
      [leftIsland, rightUnseeded],
      [{ x: 35, y: 40 }],
      200,
    );
    expect(grid.owner[40 * grid.width + 35]).toBe(0);
    expect(grid.owner[40 * grid.width + 160]).toBe(UNSEEDED_IMPASSABLE_OWNER);
  });

  it('bridges explicit land-land edges around intermediate provinces without crossing water', () => {
    const viewBox = { x: 0, y: 0, width: 120, height: 80 };
    const peninsula: ProjectedPolygon = {
      outer: [
        { x: 10, y: 10 },
        { x: 110, y: 10 },
        { x: 110, y: 70 },
        { x: 10, y: 70 },
      ],
      holes: [],
    };
    const landNodes = [
      { x: 20, y: 45 }, // 0: NWY
      { x: 50, y: 45 }, // 1: SWE
      { x: 75, y: 45 }, // 2: FIN
      { x: 100, y: 45 }, // 3: STP
    ];
    const grid = computeGeodesicLandFlood(viewBox, [peninsula], landNodes, 120);

    const hasAdj = (a: number, b: number) => {
      for (let y = 0; y < grid.height; y++) {
        for (let x = 0; x < grid.width; x++) {
          const i = y * grid.width + x;
          if (grid.owner[i] !== a) continue;
          if (x + 1 < grid.width && grid.owner[i + 1] === b) return true;
          if (x > 0 && grid.owner[i - 1] === b) return true;
          if (y + 1 < grid.height && grid.owner[i + grid.width] === b)
            return true;
          if (y > 0 && grid.owner[i - grid.width] === b) return true;
        }
      }
      return false;
    };

    expect(hasAdj(0, 3)).toBe(false);
    const bridged = bridgeMissingLandEdges(grid, landNodes, [[0, 3]]);
    expect(bridged).toBe(1);
    expect(hasAdj(0, 3)).toBe(true);
    // Intermediate seeds stay intact and water cells remain -1.
    expect(grid.owner[45 * grid.width + 50]).toBe(1);
    expect(grid.owner[45 * grid.width + 75]).toBe(2);
    expect(grid.owner[2 * grid.width + 60]).toBe(-1);
  });

  it('leaves a strait link unbridged when the only land route circles the sea', () => {
    const viewBox = { x: 0, y: 0, width: 120, height: 120 };
    // A ring of land open at the left: the two western provinces face each other across a strait.
    const horseshoe: ProjectedPolygon = {
      outer: [
        { x: 0, y: 0 },
        { x: 120, y: 0 },
        { x: 120, y: 120 },
        { x: 0, y: 120 },
        { x: 0, y: 64 },
        { x: 100, y: 64 },
        { x: 100, y: 56 },
        { x: 0, y: 56 },
      ],
      holes: [],
    };
    const landNodes = [
      { x: 10, y: 45 },
      { x: 10, y: 75 },
      { x: 60, y: 28 },
      { x: 110, y: 60 },
      { x: 60, y: 92 },
    ];
    const grid = computeGeodesicLandFlood(viewBox, [horseshoe], landNodes, 120);
    const before = Array.from(grid.owner);

    expect(bridgeMissingLandEdges(grid, landNodes, [[0, 1]])).toBe(0);
    expect(Array.from(grid.owner)).toEqual(before);
  });
});
