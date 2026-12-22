import { describe, expect, it } from 'vitest';
import type { UnitLoss } from '../types/unitLoss';

import { describeLoss, lossesOf, summarizeLosses } from './unitLosses';

const loss = (over: Partial<UnitLoss> = {}): UnitLoss => ({
  power: 'FRANCE',
  unit_type: 'A',
  province: 'PAR',
  season: 'Winter',
  year: 1901,
  phase: 'Adjustments',
  reason: 'winter',
  ...over,
});

describe('unit losses', () => {
  it('belong to one power, and to nobody for a spectator', () => {
    const losses = [loss(), loss({ power: 'ENGLAND', province: 'LON' })];
    expect(lossesOf(losses, 'ENGLAND')).toEqual([losses[1]]);
    expect(lossesOf(losses, null)).toEqual([]);
    expect(lossesOf(undefined, 'FRANCE')).toEqual([]);
  });

  it('say why each unit went', () => {
    const told = (reason: UnitLoss['reason']) =>
      describeLoss(loss({ reason }), undefined);
    expect(told('no_retreat')).toContain('had no retreat');
    expect(told('retreat_failed')).toContain('could not complete its retreat');
    expect(told('no_order')).toContain('was not ordered to retreat');
    expect(told('winter')).toContain('left a disband unpicked');
  });

  it('fit one line when there are several', () => {
    expect(summarizeLosses([], undefined)).toBe('');
    expect(
      summarizeLosses([loss(), loss({ province: 'MOS' })], undefined),
    ).toBe('You lost 2 units: PAR, MOS.');
  });
});
