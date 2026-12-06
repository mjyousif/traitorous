import { describe, expect, it } from 'vitest';
import { loadMapPackFromDisk } from '../test/loadMapPackFromDisk';
import type { MapManifest, MapSkin } from '../types/mapPack';
import { applySkinArt, applySkinStyle, resolveSkin } from './mapSkins';

const europe = loadMapPackFromDisk('europe_1901', 'classic');

const SURVEY: MapSkin = {
  id: 'survey',
  name: 'Survey',
  art: {
    background: { kind: 'svg', asset: 'art/skins/survey/background.svg' },
  },
  style: {
    theme: { seaFill: '#a7b7b9' },
    typography: { SEA: { uppercase: false } },
    powers: { FRANCE: { fillColor: '#2f5a94' } },
  },
};

const withLooks = (extra: Partial<MapManifest>): MapManifest => ({
  ...europe.manifest,
  skins: [{ id: 'classic', name: 'Classic' }, SURVEY],
  defaultSkin: 'classic',
  ...extra,
});

describe('resolveSkin', () => {
  it('uses the picked look, else the default, else none', () => {
    const manifest = withLooks({});
    expect(resolveSkin(manifest, 'survey')?.id).toBe('survey');
    expect(resolveSkin(manifest, 'gone')?.id).toBe('classic');
    expect(resolveSkin(manifest, null)?.id).toBe('classic');
    expect(resolveSkin(withLooks({ defaultSkin: null }), 'gone')).toBeNull();
    expect(
      resolveSkin({ ...europe.manifest, skins: undefined }, 'x'),
    ).toBeNull();
  });
});

describe('applySkinArt', () => {
  it('replaces only the slots the look sets', () => {
    const art = applySkinArt(europe.manifest.layers.art, SURVEY);
    expect(art.background?.asset).toBe('art/skins/survey/background.svg');
    expect(art.foreground).toBe(europe.manifest.layers.art.foreground);
    expect(applySkinArt(europe.manifest.layers.art, null)).toBe(
      europe.manifest.layers.art,
    );
  });
});

describe('applySkinStyle', () => {
  it('lays the patch over the pack style and keeps placements', () => {
    const style = applySkinStyle(europe.style, SURVEY);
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
  it('offers three looks and opens in Survey', () => {
    expect(europe.manifest.skins?.map((skin) => skin.id)).toEqual([
      'classic',
      'survey',
      'lamplit',
    ]);
    expect(loadMapPackFromDisk('europe_1901').activeSkin).toBe('survey');
  });

  it('draws Classic with the pack style unchanged', () => {
    expect(europe.activeSkin).toBe('classic');
    expect(europe.style.theme.seaFill).toBe('#9ec5d6');
  });

  it('keeps every power colour but the territory fill in each look', () => {
    for (const id of ['survey', 'lamplit']) {
      const look = loadMapPackFromDisk('europe_1901', id);
      expect(look.activeSkin).toBe(id);
      for (const [power, base] of Object.entries(europe.style.powers)) {
        const styled =
          look.style.powers[power as keyof typeof look.style.powers];
        expect(styled.color).toBe(base.color);
        expect(styled.lightBg).toBe(base.lightBg);
        expect(styled.fillColor).not.toBe(base.fillColor);
      }
      expect(look.art.overlay).toBeDefined();
    }
  });
});
