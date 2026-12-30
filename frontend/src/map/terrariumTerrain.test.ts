import { describe, expect, it } from 'vitest';
import {
  decodeTerrariumMeters,
  pickTerrariumZoom,
  sampleCropElevation,
} from './terrariumTerrain';

describe('terrariumTerrain', () => {
  it('decodes Terrarium RGB pixels into elevation meters', () => {
    // Sea level: (128, 0, 0) -> 128*256 - 32768 = 0
    expect(decodeTerrariumMeters(128, 0, 0)).toBe(0);
    // 1000 m: 33768 -> 131*256 + 232
    expect(decodeTerrariumMeters(131, 232, 0)).toBe(1000);
    // -200.5 m: 32567.5 -> 127*256 + 55 + 128/256
    expect(decodeTerrariumMeters(127, 55, 128)).toBeCloseTo(-200.5, 4);
  });

  it('picks zoom within the tile budget and clamps high latitudes', () => {
    const small = pickTerrariumZoom({
      minLon: 10,
      minLat: 35,
      maxLon: 20,
      maxLat: 42,
    });
    expect(small.zoom).toBeGreaterThanOrEqual(4);
    expect(small.zoom).toBeLessThanOrEqual(7);
    const smallCount =
      (small.maxX - small.minX + 1) * (small.maxY - small.minY + 1);
    expect(smallCount).toBeLessThanOrEqual(25);

    const huge = pickTerrariumZoom({
      minLon: -170,
      minLat: -89,
      maxLon: 170,
      maxLat: 89,
    });
    expect(huge.zoom).toBe(4);
    expect(huge.minY).toBeGreaterThanOrEqual(0);
    expect(huge.maxY).toBeLessThan(16);
  });

  it('returns null gracefully when Image/canvas is unavailable', async () => {
    const result = await sampleCropElevation(
      {
        bbox: { minLon: -10, minLat: 35, maxLon: 10, maxLat: 48 },
        resolution: '50m',
        maxVertices: 2000,
        layers: [],
      },
      { x: 0, y: 0, width: 400, height: 300 },
      40,
      30,
      0.1,
    );
    expect(result).toBeNull();
  });
});
