// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { loadMapPackFromDisk } from '../../../test/loadMapPackFromDisk';
import { FRANCE_PROVINCES } from '../../../test/mapFixtures';
import type { Power } from '../../../types/diplomacy';
import { describePainting } from './landPainting';

const table = loadMapPackFromDisk('europe_1901', '1901');
const pathOf = (id: string) =>
  table.allProvinceGeometries.find((geom) => geom.id === id)!.path;
const describeTable = (owners: Record<string, Power>, winter = false) =>
  describePainting(table, FRANCE_PROVINCES, owners, winter);

const HELD: Record<string, Power> = {
  PAR: 'FRANCE',
  BUR: 'FRANCE',
  MUN: 'GERMANY',
};

describe('describePainting', () => {
  it('leaves every other look, and a board nobody holds land on, alone', () => {
    const lamplit = loadMapPackFromDisk('europe_1901', '1901', 'lamplit');
    expect(describePainting(lamplit, FRANCE_PROVINCES, HELD, false)).toBeNull();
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

  it('lays snow in winter only', () => {
    expect(describeTable(HELD)!.snow).toBeNull();
    expect(describeTable(HELD, true)!.snow).toMatch(/table\/snow\.webp$/);
  });
});
