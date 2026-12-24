import { describe, expect, it } from 'vitest';
import type { Order, TurnRecord } from '../types/diplomacy';
import { availableHistoryFilters } from './historyTurnFilters';

const order = (
  unit_id: string,
  order_type: Order['order_type'],
  extra: Partial<Order> = {},
) =>
  ({
    unit_id,
    power: 'FRANCE',
    unit_type: 'A',
    origin: 'PAR',
    order_type,
    is_explicit: true,
    ...extra,
  }) as Order;

const unit = (id: string, province: string) => ({
  id,
  power: 'FRANCE',
  unit_type: 'A',
  province,
  is_dislodged: false,
});

describe('availableHistoryFilters', () => {
  it('offers Support when a unit supported a hold or a move', () => {
    for (const target of [undefined, 'BUR']) {
      const turn = {
        season: 'Spring',
        year: 1901,
        phase: 'Movement',
        ownership: {},
        units: [unit('a', 'PAR'), unit('b', 'MAR')],
        orders: {
          a: order('a', 'SUPPORT', { aux_unit_origin: 'MAR', target }),
          b: order('b', target ? 'MOVE' : 'HOLD', { origin: 'MAR', target }),
        },
      } as unknown as TurnRecord;
      expect(availableHistoryFilters(turn, {}).actions).toEqual([
        target ? 'SUPPORT' : 'HOLD',
        target ? 'MOVE' : 'SUPPORT',
      ]);
    }
  });

  it('offers the adjustment actions that happened', () => {
    const turn = {
      season: 'Winter',
      year: 1901,
      phase: 'Adjustments',
      ownership: {},
      units: [unit('gone', 'MAR')],
      builds: { FRANCE: { count: 2, homes: ['PAR', 'BRE'] } },
      orders: {
        new: order('new', 'BUILD'),
        gone: order('gone', 'DISBAND', { origin: 'MAR' }),
      },
    } as unknown as TurnRecord;
    expect(availableHistoryFilters(turn, {}).actions).toEqual([
      'BUILD',
      'DISBAND',
      'WAIVE',
    ]);
  });
});
