// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { loadMapPackFromDisk } from '../../../test/loadMapPackFromDisk';
import { FRANCE_PROVINCES } from '../../../test/mapFixtures';
import type { Power } from '../../../types/diplomacy';
import { describePainting, snowAfter } from './landPainting';

const table = loadMapPackFromDisk('europe_1901', '1901');
const pathOf = (id: string) =>
  table.allProvinceGeometries.find((geom) => geom.id === id)!.path;
const lamplit = loadMapPackFromDisk('europe_1901', '1901', 'lamplit');
const describeTable = (owners: Record<string, Power>, season = 'Spring') =>
  describePainting(table, FRANCE_PROVINCES, owners, season);

const HELD: Record<string, Power> = {
  PAR: 'FRANCE',
  BUR: 'FRANCE',
  MUN: 'GERMANY',
};

describe('describePainting', () => {
  it('leaves every other look, and a board nobody holds land on, alone', () => {
    expect(
      describePainting(lamplit, FRANCE_PROVINCES, HELD, 'Winter'),
    ).toBeNull();
    expect(describeTable({})).toBeNull();
  });

  it('paints open and closed land first and the powers over it', () => {
    const { lands } = describeTable(HELD)!;
    const { neutralFill, impassableFill } = table.style.theme;
    expect(lands.map((land) => land.name ?? land.fill)).toEqual([
      neutralFill,
      impassableFill,
      'FRANCE',
      'GERMANY',
    ]);
    const [open, closed, france] = lands;
    expect(open.paths).toContain(pathOf('SPA'));
    expect(open.paths).not.toContain(pathOf('PAR'));
    expect(open.paths).not.toContain(pathOf('ENG'));
    expect(closed.paths).toContain(pathOf('SWI'));
    expect(france.paths).toEqual(
      expect.arrayContaining([pathOf('PAR'), pathOf('BUR')]),
    );
    expect(open.name ?? open.wash).toBeUndefined();
  });

  it('grooves only the borders where the holder changes', () => {
    const together = describeTable({ ...HELD, MUN: 'FRANCE' })!;
    const apart = describeTable(HELD)!;
    const between = apart.fronts.filter((d) => !together.fronts.includes(d));
    // Burgundy and Munich now meet as rivals
    expect(between.length).toBeGreaterThan(0);
  });

  it("lays each season's own snow, and none in a season it has no art for", () => {
    const snowIn = (season: string) => describeTable(HELD, season)!.snow;
    expect(snowIn('Spring')).toMatch(/table\/snow-spring\.webp$/);
    expect(snowIn('Fall')).toMatch(/table\/snow-fall\.webp$/);
    expect(snowIn('Winter')).toMatch(/table\/snow-winter\.webp$/);
    expect(snowIn('Monsoon')).toBeNull();
  });

  it('knows which snow the next turn needs, in a look that has any', () => {
    expect(snowAfter('Spring', table)).toMatch(/table\/snow-fall\.webp$/);
    expect(snowAfter('Fall', table)).toMatch(/table\/snow-winter\.webp$/);
    expect(snowAfter('Winter', table)).toMatch(/table\/snow-spring\.webp$/);
    expect(snowAfter('Fall', lamplit)).toBeNull();
  });
});
