// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseLandBorders } from '../components/map/layers/landBorders';
import { loadMapPackFromDisk } from '../test/loadMapPackFromDisk';
import type { MapManifest, MapSkin } from '../types/mapPack';
import { applySkinArt, applySkinStyle, resolveSkin } from './mapSkins';

const europe = loadMapPackFromDisk('europe_1901', 'classic');

const SEPIA: MapSkin = {
  id: 'sepia',
  name: 'Sepia',
  art: {
    background: { kind: 'svg', asset: 'art/skins/sepia/background.svg' },
  },
  style: {
    theme: { seaFill: '#a7b7b9' },
    typography: { SEA: { uppercase: false } },
  },
};

describe('resolveSkin', () => {
  const drawn = (extra: Partial<MapManifest>, look?: string | null) =>
    resolveSkin(
      {
        ...europe.manifest,
        skins: [{ id: 'classic', name: 'Classic' }, SEPIA],
        defaultSkin: 'sepia',
        ...extra,
      },
      look,
    )?.id;

  it("draws the player's pick, else the map's default look, else its first", () => {
    expect(drawn({}, 'classic')).toBe('classic');
    expect(drawn({})).toBe('sepia');
    expect(drawn({}, null)).toBe('sepia');
    // A pick from another map is ignored
    expect(drawn({}, 'marble')).toBe('sepia');
    expect(drawn({ defaultSkin: null })).toBe('classic');
  });

  it('is none for a map without looks', () => {
    for (const skins of [undefined, []])
      expect(drawn({ skins, defaultSkin: null }, 'sepia')).toBeUndefined();
  });
});

describe('applySkinArt', () => {
  it('replaces only the slots the look sets', () => {
    const art = applySkinArt(europe.manifest.layers.art, SEPIA);
    expect(art.background?.asset).toBe('art/skins/sepia/background.svg');
    expect(art.foreground).toBe(europe.manifest.layers.art.foreground);
    expect(applySkinArt(europe.manifest.layers.art, null)).toBe(
      europe.manifest.layers.art,
    );
  });
});

describe('applySkinStyle', () => {
  it('lays the patch over the pack style and keeps placements', () => {
    const style = applySkinStyle(europe.style, SEPIA);
    expect(style.theme.seaFill).toBe('#a7b7b9');
    expect(style.theme.parchment).toBe(europe.style.theme.parchment);
    expect(style.typography.SEA.uppercase).toBe(false);
    expect(style.typography.SEA.fontStyle).toBe(
      europe.style.typography.SEA.fontStyle,
    );
    expect(style.powers).toBe(europe.style.powers);
    expect(style.provinces).toBe(europe.style.provinces);
    // The pack's own style is not changed
    expect(europe.style.theme.seaFill).not.toBe('#a7b7b9');
  });

  it('never lets a look recolour a country, even one saved when it could', () => {
    const style = applySkinStyle(europe.style, {
      id: 'x',
      name: 'X',
      style: { powers: { FRANCE: { color: '#000000' } } } as never,
    });
    expect(style.powers).toBe(europe.style.powers);
  });

  it('returns the style as is without a patch', () => {
    expect(applySkinStyle(europe.style, { id: 'c', name: 'C' })).toBe(
      europe.style,
    );
  });
});

describe('europe_1901 on disk', () => {
  it('starts as the Map Table and offers its other looks', () => {
    expect(europe.manifest.skins?.map((skin) => skin.id)).toEqual([
      'table',
      'table-light',
      'classic',
      'lamplit',
      'pearl',
    ]);
    expect(loadMapPackFromDisk('europe_1901').activeSkin).toBe('table');
  });

  it('draws Classic with the pack style unchanged', () => {
    expect(europe.activeSkin).toBe('classic');
    expect(europe.style.theme.seaFill).toBe('#9ec5d6');
    expect(europe.art.background?.kind).toBe('image');
    expect(europe.art.foreground?.kind).toBe('svg');
  });

  it("washes Lamplit's land along each power's border", () => {
    const look = loadMapPackFromDisk('europe_1901', 'lamplit');
    expect(look.activeSkin).toBe('lamplit');
    expect(look.art.background).toEqual({
      kind: 'image',
      url: 'art/skins/lamplit/background.webp',
    });
    expect(look.art.foreground?.kind).toBe('svg');
    expect(look.art.overlay).toBeUndefined();
    expect(look.style.theme.territoryWash).toBeDefined();
    for (const { fillColor, edgeColor } of Object.values(look.powerMeta))
      expect(edgeColor).not.toBe(fillColor);
  });

  it.each(['table', 'table-light'])(
    'paints the land in the %s look, with everything that needs',
    (id) => {
      const look = loadMapPackFromDisk('europe_1901', id);
      expect(look.activeSkin).toBe(id);
      const { theme } = look.style;
      expect(theme.landPaint).toBeDefined();
      expect(theme.landBorders).toBeDefined();
      expect(theme.territoryWash).toBeUndefined();
      expect(look.art.light?.kind).toBe('image');
      expect(look.art.borders?.kind).toBe('svg');
      // No white under the pointer
      expect(theme.highlights?.seaHover).not.toMatch(/^#f{6}$/i);
      // Every pair of land neighbours has its border, each run short enough to draw quickly
      const borders = parseLandBorders(
        look.art.borders?.kind === 'svg' ? look.art.borders.svg : null,
      );
      const drawn = new Set(borders.map(({ between }) => between.join()));
      const { provinces } = look.nodes;
      for (const [from, { type, armyAdj }] of Object.entries(provinces)) {
        if (type === 'SEA') continue;
        for (const to of armyAdj ?? []) {
          // They meet across the Oresund
          if ([from, to].sort().join() === 'DEN,SWE') continue;
          expect(drawn, `${from} ${to}`).toContain([from, to].sort().join());
        }
      }
      for (const { d } of borders)
        expect(d.match(/L/g)?.length ?? 0).toBeLessThanOrEqual(41);
    },
  );

  it("bakes Pearl's texture under its vivid fills, with no overlay", () => {
    const look = loadMapPackFromDisk('europe_1901', 'pearl');
    expect(look.art.background).toEqual({
      kind: 'image',
      url: 'art/skins/pearl/background.webp',
    });
    expect(look.art.foreground?.kind).toBe('svg');
    expect(look.art.overlay).toBeUndefined();
  });
});
