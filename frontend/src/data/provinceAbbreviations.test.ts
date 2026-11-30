import { describe, expect, it } from 'vitest';
import type { ProvinceInfo } from '../types/diplomacy';
import { EUROPE_PROVINCE_GEOMETRY } from './europeMapGeometry';
import {
  abbreviateSeaNames,
  getSharedMapNamesSvg,
  SEA_NAME_TEXT_IDS,
  SEA_SHORT_NAMES,
  SHARED_MAP_NAMES_SVG,
} from './mapLayouts';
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
    for (const code of Object.keys(EUROPE_PROVINCE_GEOMETRY)) {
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

describe('abbreviated sea names on the map', () => {
  it('labels every sea that the shared SVG names', () => {
    const ids = [
      ...SHARED_MAP_NAMES_SVG.matchAll(/<text\b[^>]*\bid="([^"]+)"/g),
    ]
      .map(([, id]) => id)
      .filter((id) => id in SEA_NAME_TEXT_IDS);
    expect(new Set(ids.map((id) => SEA_NAME_TEXT_IDS[id]))).toEqual(
      new Set(Object.keys(SEA_SHORT_NAMES)),
    );
  });

  it('replaces each sea name with one centred abbreviation', () => {
    const svg = getSharedMapNamesSvg(undefined, 'abbreviated');
    expect(svg).not.toContain('>WEST MEDITERRANEAN<');
    expect(svg).not.toContain('>CHANNEL<');
    for (const label of ['WES', 'LYO', 'MAO', 'NAO', 'NWG', 'TYS', 'ENG']) {
      expect(svg).toContain(`>${label}</tspan>`);
    }
    // Coast tags are not seas and stay as they are.
    expect(svg).toContain('>NC</tspan>');
  });

  it('centres a two-line name between its lines', () => {
    const svg = abbreviateSeaNames(
      '<text id="ENGLISH-CHANNEL" font-size="10"><tspan x="0" y="0">AB</tspan><tspan x="0" y="20">AB</tspan></text>',
    );
    expect(svg).toMatch(/<tspan x="[\d.]+" y="10.00"[^>]*>ENG<\/tspan>/);
  });

  it('keeps full names by default', () => {
    expect(getSharedMapNamesSvg()).toContain('>WEST MEDITERRANEAN<');
  });
});
