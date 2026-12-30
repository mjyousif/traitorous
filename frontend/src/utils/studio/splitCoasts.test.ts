import { describe, expect, it } from 'vitest';
import type {
  CoastTag,
  Point,
  ProvinceNodeDef,
  ProvinceStyle,
} from '../../types/mapPack';
import {
  autoCoastTagId,
  buildClippedCoastPaths,
  computeShorelineCoastAnchor,
  syncAutoCoastTags,
} from './splitCoasts';

const RECT_RING: Point[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 80 },
  { x: 0, y: 80 },
];
const RECT_PATH = 'M0 0L100 0L100 80L0 80Z';

describe('splitCoasts', () => {
  it('syncs auto coast tags while preserving manual tags and dropping stale ones', () => {
    const manual: CoastTag = {
      id: 'manual_1',
      text: 'EC',
      svg: '<text x="10" y="10">EC</text>',
    };
    const stale: CoastTag = {
      id: autoCoastTagId('OLD', 'NC'),
      text: 'NC',
      svg: '<text x="20" y="20">NC</text>',
    };
    const provinces: Record<string, ProvinceNodeDef> = {
      KYO: {
        id: 'KYO',
        name: 'Kyoto',
        type: 'COAST',
        isSupplyCenter: true,
        homePower: null,
        coasts: ['NC', 'SC'],
        armyAdj: [],
        fleetAdj: {},
      },
      LAN: {
        id: 'LAN',
        name: 'Land',
        type: 'LAND',
        isSupplyCenter: false,
        homePower: null,
        coasts: [],
        armyAdj: [],
        fleetAdj: {},
      },
    };
    const styles: Record<string, ProvinceStyle> = {
      KYO: {
        unit: [50, 40],
        coasts: { NC: [52, 18], SC: [48, 62] },
      },
      LAN: { unit: [10, 10] },
    };

    const synced = syncAutoCoastTags([manual, stale], provinces, styles);
    expect(synced.map((t) => t.id)).toEqual([
      'manual_1',
      autoCoastTagId('KYO', 'NC'),
      autoCoastTagId('KYO', 'SC'),
    ]);
    expect(synced[1].svg).toContain('x="52" y="18"');
    expect(synced[2].svg).toContain('x="48" y="62"');

    // Removing SC drops its tag on the next sync.
    const nextSynced = syncAutoCoastTags(
      synced,
      { ...provinces, KYO: { ...provinces.KYO, coasts: ['NC'] } },
      styles,
    );
    expect(nextSynced.map((t) => t.id)).toEqual([
      'manual_1',
      autoCoastTagId('KYO', 'NC'),
    ]);
  });

  it('places shoreline coast anchors toward fleet targets or compass direction inside the polygon', () => {
    const center = { x: 50, y: 40 };
    const nc = computeShorelineCoastAnchor(RECT_RING, center, 'NC', []);
    const sc = computeShorelineCoastAnchor(RECT_RING, center, 'SC', []);
    expect(nc[1]).toBeLessThan(center.y);
    expect(nc[1]).toBeGreaterThan(0);
    expect(sc[1]).toBeGreaterThan(center.y);
    expect(sc[1]).toBeLessThan(80);

    const eastTarget = computeShorelineCoastAnchor(RECT_RING, center, 'NC', [
      { x: 200, y: 40 },
    ]);
    expect(eastTarget[0]).toBeGreaterThan(center.x);
    expect(eastTarget[0]).toBeLessThan(100);
  });

  it('clips a province polygon into distinct non-empty sub-paths per coast', () => {
    const paths = buildClippedCoastPaths(RECT_PATH, ['NC', 'SC'], {
      NC: [50, 15],
      SC: [50, 65],
    });
    expect(paths.NC).toMatch(/^M/);
    expect(paths.SC).toMatch(/^M/);
    expect(paths.NC).not.toBe(paths.SC);
    expect(paths.NC).not.toBe(RECT_PATH);
    expect(paths.SC).not.toBe(RECT_PATH);
  });

  it('returns the full path when a province has only one coast', () => {
    const paths = buildClippedCoastPaths(RECT_PATH, ['NC'], { NC: [50, 15] });
    expect(paths).toEqual({ NC: RECT_PATH });
  });
});
