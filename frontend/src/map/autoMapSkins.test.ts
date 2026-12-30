import { describe, expect, it } from 'vitest';
import type { MapManifest } from '../types/mapPack';
import {
  AUTO_SKIN_IDS,
  buildAutoMapSkins,
  DEFAULT_AUTO_SKIN_ID,
  ensureAutoSkinsOnManifest,
  needsProceduralSkinArt,
} from './autoMapSkins';

function baseManifest(overrides: Partial<MapManifest> = {}): MapManifest {
  return {
    schemaVersion: 1,
    id: 'custom_test',
    version: '1.0.0',
    name: 'Custom Test',
    viewBox: { x: 0, y: 0, width: 800, height: 600 },
    victoryCenters: 4,
    startSeason: 'Spring',
    startYear: 1901,
    layers: {
      nodes: 'nodes.json',
      geometry: 'geometry.json',
      style: 'style.json',
      art: {},
    },
    ...overrides,
  };
}

describe('autoMapSkins', () => {
  it('builds the 5 standard style-only skins matching europe_1901', () => {
    const skins = buildAutoMapSkins();
    expect(skins.map((s) => s.id)).toEqual([...AUTO_SKIN_IDS]);
    for (const skin of skins) {
      expect(skin.art).toBeUndefined();
    }
    const table = skins.find((s) => s.id === 'table');
    expect(table?.style?.theme?.landPaint?.snowInk).toBeUndefined();
    expect(table?.style?.theme?.landPaint?.washWidth).toBe(12);
  });

  it('adds auto skins to artless manifests', () => {
    const result = ensureAutoSkinsOnManifest(baseManifest());
    expect(result.skins?.map((s) => s.id)).toEqual([...AUTO_SKIN_IDS]);
    expect(result.defaultSkin).toBe(DEFAULT_AUTO_SKIN_ID);
  });

  it('leaves art-backed manifests untouched', () => {
    const withBg = baseManifest({
      layers: {
        nodes: 'nodes.json',
        geometry: 'geometry.json',
        style: 'style.json',
        art: { background: { kind: 'image', asset: 'art/background.webp' } },
      },
    });
    expect(ensureAutoSkinsOnManifest(withBg)).toBe(withBg);

    const withFg = baseManifest({
      layers: {
        nodes: 'nodes.json',
        geometry: 'geometry.json',
        style: 'style.json',
        art: { foreground: { kind: 'svg', asset: 'art/foreground.svg' } },
      },
    });
    expect(ensureAutoSkinsOnManifest(withFg)).toBe(withFg);
  });

  it('leaves manifests that already define skins untouched', () => {
    const existing = baseManifest({
      skins: [{ id: 'classic', name: 'Classic' }],
      defaultSkin: 'classic',
    });
    expect(ensureAutoSkinsOnManifest(existing)).toBe(existing);
  });

  it('detects when procedural skin art is needed', () => {
    const [table, , classic, lamplit] = buildAutoMapSkins();
    expect(needsProceduralSkinArt(table, {})).toBe(true);
    expect(needsProceduralSkinArt(lamplit, {})).toBe(true);
    expect(needsProceduralSkinArt(classic, {})).toBe(false);
    expect(needsProceduralSkinArt(null, {})).toBe(false);
    expect(
      needsProceduralSkinArt(table, {
        background: { kind: 'image', asset: 'art/bg.webp' },
      }),
    ).toBe(false);
    expect(
      needsProceduralSkinArt(
        {
          ...table,
          art: { background: { kind: 'image', asset: 'art/table.webp' } },
        },
        {},
      ),
    ).toBe(false);
  });
});
