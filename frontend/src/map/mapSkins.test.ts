// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseLandBorders } from '../components/map/layers/landBorders';
import { loadMapPackFromDisk } from '../test/loadMapPackFromDisk';
import type { MapManifest, MapSkin } from '../types/mapPack';
import {
  applySkinArt,
  applySkinStyle,
  resolveSkin,
  skinsForTheme,
} from './mapSkins';

const europe = loadMapPackFromDisk('europe_1901', 'default');

const SEPIA: MapSkin = {
  id: 'sepia',
  name: 'Sepia',
  themes: ['1901'],
  art: {
    background: { kind: 'svg', asset: 'art/skins/sepia/background.svg' },
  },
  style: {
    theme: { seaFill: '#a7b7b9' },
    typography: { SEA: { uppercase: false } },
    powers: { FRANCE: { fillColor: '#2f5a94' } },
  },
};

const withLooks = (extra: Partial<MapManifest>): MapManifest => ({
  ...europe.manifest,
  skins: [{ id: 'classic', name: 'Classic' }, SEPIA],
  defaultSkin: 'classic',
  ...extra,
});

describe('resolveSkin', () => {
  it("uses the theme's look, else the default, else none", () => {
    const manifest = withLooks({});
    expect(resolveSkin(manifest, '1901')?.id).toBe('sepia');
    expect(resolveSkin(manifest, 'aero')?.id).toBe('classic');
    // A look is found by the themes it names, never by its own id
    expect(resolveSkin(manifest, 'sepia')?.id).toBe('classic');
    expect(resolveSkin(manifest, null)?.id).toBe('classic');
    expect(resolveSkin(withLooks({ defaultSkin: null }), 'gone')).toBeNull();
    expect(
      resolveSkin({ ...europe.manifest, skins: undefined }, 'x'),
    ).toBeNull();
  });
});

describe('a theme with several looks', () => {
  const manifest = withLooks({
    skins: [
      { id: 'classic', name: 'Classic' },
      SEPIA,
      { id: 'ink', name: 'Ink', themes: ['1901', 'slate'] },
    ],
  });

  it("draws the player's pick, else its first look", () => {
    expect(resolveSkin(manifest, '1901')?.id).toBe('sepia');
    expect(resolveSkin(manifest, '1901', 'ink')?.id).toBe('ink');
    // A pick the theme does not offer is ignored
    expect(resolveSkin(manifest, '1901', 'classic')?.id).toBe('sepia');
    expect(resolveSkin(manifest, 'slate', 'sepia')?.id).toBe('ink');
    expect(resolveSkin(manifest, 'aero', 'ink')?.id).toBe('classic');
  });

  it('lists the looks the theme offers, its own first', () => {
    const ids = (theme: string | null) =>
      skinsForTheme(manifest, theme).map((skin) => skin.id);
    expect(ids('1901')).toEqual(['sepia', 'ink']);
    expect(ids('slate')).toEqual(['ink']);
    expect(ids(null)).toEqual([]);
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
    expect(style.powers.FRANCE.fillColor).toBe('#2f5a94');
    expect(style.powers.FRANCE.color).toBe(europe.style.powers.FRANCE.color);
    expect(style.powers.ENGLAND).toBe(europe.style.powers.ENGLAND);
    expect(style.provinces).toBe(europe.style.provinces);
    // The pack's own style is not changed
    expect(europe.style.theme.seaFill).not.toBe('#a7b7b9');
  });

  it('skips powers the map does not have and returns the style as is without a patch', () => {
    const style = applySkinStyle(europe.style, {
      id: 'x',
      name: 'X',
      style: { powers: { ATHENS: { color: '#000' } } as never },
    });
    expect('ATHENS' in style.powers).toBe(false);
    expect(applySkinStyle(europe.style, { id: 'c', name: 'C' })).toBe(
      europe.style,
    );
  });
});

describe('europe_1901 on disk', () => {
  it('draws the Map Table for 1901, Pearl for Aero and Classic for the others', () => {
    expect(europe.manifest.skins?.map((skin) => skin.id)).toEqual([
      'classic',
      'table',
      'table-light',
      'lamplit',
      'pearl',
    ]);
    expect(loadMapPackFromDisk('europe_1901', '1901').activeSkin).toBe('table');
    expect(
      skinsForTheme(europe.manifest, '1901').map((skin) => skin.id),
    ).toEqual(['table', 'table-light', 'lamplit']);
    expect(loadMapPackFromDisk('europe_1901', 'aero').activeSkin).toBe('pearl');
    for (const theme of ['default', null]) {
      expect(loadMapPackFromDisk('europe_1901', theme).activeSkin).toBe(
        'classic',
      );
    }
  });

  it('draws Classic with the pack style unchanged', () => {
    expect(europe.activeSkin).toBe('classic');
    expect(europe.style.theme.seaFill).toBe('#9ec5d6');
    expect(europe.art.background?.kind).toBe('image');
    expect(europe.art.foreground?.kind).toBe('svg');
  });

  it("washes Lamplit's land in each power's own colour, with no hatching", () => {
    const look = loadMapPackFromDisk('europe_1901', '1901', 'lamplit');
    expect(look.activeSkin).toBe('lamplit');
    expect(look.art.background).toEqual({
      kind: 'image',
      url: 'art/skins/lamplit/background.webp',
    });
    expect(look.art.foreground?.kind).toBe('svg');
    expect(look.art.overlay).toBeUndefined();
    expect(look.style.theme.territoryWash).toBeDefined();
    for (const [power, base] of Object.entries(europe.style.powers)) {
      const styled = look.style.powers[power as keyof typeof look.style.powers];
      expect(styled.fillColor).not.toBe(base.fillColor);
      expect(styled.washColor).toBeDefined();
      expect(styled.pattern).toBeUndefined();
      expect(styled.flag).toEqual(base.flag);
    }
  });

  it.each(['table', 'table-light'])(
    'paints the land in the %s look, with everything that needs',
    (id) => {
      const look = loadMapPackFromDisk('europe_1901', '1901', id);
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

  it('gives England, Italy, Austria and Russia pieces of their own in Lamplit', () => {
    const look = loadMapPackFromDisk('europe_1901', '1901', 'lamplit');
    const recoloured = Object.entries(europe.style.powers)
      .filter(
        ([power, base]) =>
          look.style.powers[power as keyof typeof look.style.powers].color !==
          base.color,
      )
      .map(([power]) => power);
    expect(recoloured.sort()).toEqual([
      'AUSTRIA',
      'ENGLAND',
      'ITALY',
      'RUSSIA',
    ]);
  });

  it("bakes Pearl's texture under its vivid fills, with no overlay", () => {
    const look = loadMapPackFromDisk('europe_1901', 'aero');
    expect(look.art.background).toEqual({
      kind: 'image',
      url: 'art/skins/pearl/background.webp',
    });
    expect(look.art.foreground?.kind).toBe('svg');
    expect(look.art.overlay).toBeUndefined();
    for (const [power, base] of Object.entries(europe.style.powers)) {
      const styled = look.style.powers[power as keyof typeof look.style.powers];
      expect(styled.color).toBe(base.color);
      expect(styled.fillColor).not.toBe(base.fillColor);
      expect(styled.fillOpacity).toBe(0.65);
    }
  });
});
