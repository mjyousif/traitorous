import { describe, expect, it } from 'vitest';
import { getLoadedMapPack } from '../map/mapPackStore';
import type { ProvinceInfo } from '../types/diplomacy';
import {
  provinceAbbreviation,
  showsAbbreviations,
  withFullNames,
  withTerritoryNames,
} from './provinceAbbreviations';

const info = (id: string, name: string): ProvinceInfo => ({
  id,
  name,
  type: 'LAND',
  is_supply_center: false,
  home_power: null,
  coasts: [],
  army_adj: [],
  fleet_adj: {},
});

describe('provinceAbbreviation', () => {
  it('is the existing province code in capitals', () => {
    for (const code of Object.keys(getLoadedMapPack().provinceGeometry)) {
      expect(provinceAbbreviation(code)).toBe(code);
      expect(code).toMatch(/^[A-Z]{3}$/);
    }
    expect(provinceAbbreviation('mao')).toBe('MAO');
  });
});

describe('withTerritoryNames', () => {
  const provinces = {
    BUD: info('BUD', 'Budapest'),
    LYO: info('LYO', 'Gulf of Lyon'),
  };

  it('leaves the table alone for full names', () => {
    expect(withTerritoryNames(provinces, 'full')).toBe(provinces);
  });

  it('swaps every name for its code and returns a stable table', () => {
    const shown = withTerritoryNames(provinces, 'abbreviated');
    expect(shown.BUD.name).toBe('BUD');
    expect(shown.LYO.name).toBe('LYO');
    expect(provinces.BUD.name).toBe('Budapest');
    expect(withTerritoryNames(provinces, 'abbreviated')).toBe(shown);
    expect(showsAbbreviations(shown)).toBe(true);
    expect(showsAbbreviations(provinces)).toBe(false);
  });

  it('gives back the full names from either table', () => {
    const shown = withTerritoryNames(provinces, 'abbreviated');
    expect(withFullNames(shown).LYO.name).toBe('Gulf of Lyon');
    expect(withFullNames(provinces)).toBe(provinces);
  });
});
