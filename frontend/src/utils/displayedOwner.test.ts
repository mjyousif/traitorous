import { describe, expect, it } from 'vitest';
import { FRANCE_PROVINCES } from '../test/mapFixtures';
import type { ProvinceInfo } from '../types/diplomacy';
import { displayedOwner } from './displayedOwner';

const BUR: ProvinceInfo = { ...FRANCE_PROVINCES.BUR, home_power: 'FRANCE' };
const PAR = FRANCE_PROVINCES.PAR;

describe('displayedOwner', () => {
  it('prefers a claim, then home land, and keeps unowned centres neutral', () => {
    expect(displayedOwner('BUR', BUR, { BUR: 'GERMANY' }, true)).toBe(
      'GERMANY',
    );
    expect(displayedOwner('BUR', BUR, { PAR: 'FRANCE' }, true)).toBe('FRANCE');
    expect(displayedOwner('PAR', PAR, { BUR: 'FRANCE' }, true)).toBeNull();
    expect(displayedOwner('PAR', PAR, {}, false)).toBe('FRANCE');
  });

  it('gives a country that sits out no home land (#750)', () => {
    expect(displayedOwner('BUR', BUR, {}, true, ['FRANCE'])).toBeNull();
    expect(displayedOwner('PAR', PAR, {}, false, ['FRANCE'])).toBeNull();
    expect(
      displayedOwner('BUR', BUR, { BUR: 'GERMANY' }, true, ['FRANCE']),
    ).toBe('GERMANY');
  });
});
