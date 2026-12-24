import { describe, expect, it } from 'vitest';
import {
  clipGeoJsonLines,
  clipGeoJsonPolygons,
  clipLineToBBox,
  clipRingToBBox,
} from './geoClip';
import type { GeoBBox, GeoJsonFeatureCollection } from './types';

const BOX: GeoBBox = { minLon: 0, minLat: 0, maxLon: 10, maxLat: 10 };

describe('geoClip', () => {
  it('clips a partially overlapping polygon ring to the bounding box', () => {
    const ring: [number, number][] = [
      [-5, 2],
      [5, 2],
      [5, 15],
      [-5, 15],
      [-5, 2],
    ];
    const clipped = clipRingToBBox(ring, BOX);
    expect(clipped).not.toBeNull();
    expect(clipped!.length).toBeGreaterThanOrEqual(4);
    for (const [lon, lat] of clipped!) {
      expect(lon).toBeGreaterThanOrEqual(0);
      expect(lon).toBeLessThanOrEqual(10);
      expect(lat).toBeGreaterThanOrEqual(0);
      expect(lat).toBeLessThanOrEqual(10);
    }
    expect(clipped).toContainEqual([0, 2]);
    expect(clipped).toContainEqual([5, 10]);
  });

  it('returns null for a disjoint polygon ring', () => {
    const ring: [number, number][] = [
      [20, 20],
      [30, 20],
      [30, 30],
      [20, 30],
    ];
    expect(clipRingToBBox(ring, BOX)).toBeNull();
  });

  it('clips outer rings and interior holes in GeoJSON Polygons and MultiPolygons', () => {
    const fc: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [-5, -5],
                [15, -5],
                [15, 15],
                [-5, 15],
                [-5, -5],
              ],
              [
                [3, 3],
                [7, 3],
                [7, 7],
                [3, 7],
                [3, 3],
              ],
            ],
          },
        },
        {
          type: 'Feature',
          geometry: {
            type: 'MultiPolygon',
            coordinates: [
              [
                [
                  [50, 50],
                  [60, 50],
                  [60, 60],
                  [50, 50],
                ],
              ],
              [
                [
                  [1, 1],
                  [4, 1],
                  [4, 4],
                  [1, 4],
                  [1, 1],
                ],
              ],
            ],
          },
        },
      ],
    };

    const clipped = clipGeoJsonPolygons(fc, BOX);
    expect(clipped).toHaveLength(2);
    expect(clipped[0].holes).toHaveLength(1);
    expect(clipped[0].holes[0]).toHaveLength(4);
    expect(clipped[1].holes).toHaveLength(0);
  });

  it('clips polylines and splits chains when leaving and re-entering bbox', () => {
    const chains = clipLineToBBox(
      [
        [-5, 2],
        [5, 2],
        [15, 2],
        [15, 8],
        [5, 8],
        [-5, 8],
      ],
      BOX,
    );
    expect(chains).toHaveLength(2);
    expect(chains[0]).toEqual([
      [0, 2],
      [5, 2],
      [10, 2],
    ]);
    expect(chains[1]).toEqual([
      [10, 8],
      [5, 8],
      [0, 8],
    ]);
  });

  it('clips GeoJSON LineString and MultiLineString collections', () => {
    const fc: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [-2, 5],
              [12, 5],
            ],
          },
        },
        {
          type: 'Feature',
          geometry: {
            type: 'MultiLineString',
            coordinates: [
              [
                [20, 20],
                [30, 30],
              ],
              [
                [2, -5],
                [2, 15],
              ],
            ],
          },
        },
      ],
    };
    const lines = clipGeoJsonLines(fc, BOX);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual([
      [0, 5],
      [10, 5],
    ]);
    expect(lines[1]).toEqual([
      [2, 0],
      [2, 10],
    ]);
  });
});
