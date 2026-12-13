import { describe, expect, it } from 'vitest';
import { orderFor, unitAt } from '../test/mapFixtures';
import type { Order, OrderResolution, Unit } from '../types/diplomacy';
import { bounceLabel, opposingStrength } from './battleStrength';

const res = (u: Unit, r: Partial<OrderResolution> = {}): OrderResolution => ({
  unit_id: u.id,
  origin: u.province,
  order_type: 'HOLD',
  succeeded: true,
  bounced: false,
  cut: false,
  dislodged: false,
  attack_strength: 1,
  defense_strength: 1,
  reason: '',
  ...r,
});

const A_BOH = unitAt('GERMANY', 'A', 'BOH');
const A_TYR = unitAt('AUSTRIA', 'A', 'TYR');
const A_VIE = unitAt('AUSTRIA', 'A', 'VIE');
const A_VEN = unitAt('ITALY', 'A', 'VEN');
const A_MUN = unitAt('GERMANY', 'A', 'MUN');

const byId = (...pairs: [Unit, Order][]) =>
  Object.fromEntries(pairs.map(([u, o]) => [u.id, o]));

describe('opposingStrength', () => {
  it('counts the holder and its uncut hold supports', () => {
    const units = [A_BOH, A_TYR, A_VIE];
    const orders = byId(
      [A_BOH, orderFor(A_BOH, 'MOVE', { target: 'TYR' })],
      [A_TYR, orderFor(A_TYR, 'HOLD')],
      [
        A_VIE,
        orderFor(A_VIE, 'SUPPORT', { aux_unit_origin: 'TYR', target: 'TYR' }),
      ],
    );
    const resolutions = {
      [A_BOH.id]: res(A_BOH, { order_type: 'MOVE', bounced: true }),
      [A_TYR.id]: res(A_TYR),
      [A_VIE.id]: res(A_VIE, { order_type: 'SUPPORT' }),
    };
    expect(opposingStrength(A_BOH, units, orders, resolutions)).toBe(2);
    // A cut support no longer counts.
    resolutions[A_VIE.id] = res(A_VIE, { succeeded: false, cut: true });
    expect(opposingStrength(A_BOH, units, orders, resolutions)).toBe(1);
  });

  it('takes the strongest rival attack on the same province', () => {
    const units = [A_BOH, A_VEN, A_MUN];
    const orders = byId(
      [A_BOH, orderFor(A_BOH, 'MOVE', { target: 'TYR' })],
      [A_VEN, orderFor(A_VEN, 'MOVE', { target: 'TYR' })],
      [
        A_MUN,
        orderFor(A_MUN, 'SUPPORT', { aux_unit_origin: 'VEN', target: 'TYR' }),
      ],
    );
    const resolutions = {
      [A_BOH.id]: res(A_BOH, { order_type: 'MOVE', bounced: true }),
      [A_VEN.id]: res(A_VEN, { order_type: 'MOVE', attack_strength: 2 }),
    };
    expect(opposingStrength(A_BOH, units, orders, resolutions)).toBe(2);
  });

  it('uses the attack coming the other way in a head-to-head', () => {
    const units = [A_BOH, A_TYR];
    const orders = byId(
      [A_BOH, orderFor(A_BOH, 'MOVE', { target: 'TYR' })],
      [A_TYR, orderFor(A_TYR, 'MOVE', { target: 'BOH' })],
    );
    const resolutions = {
      [A_BOH.id]: res(A_BOH, { order_type: 'MOVE', bounced: true }),
      [A_TYR.id]: res(A_TYR, {
        order_type: 'MOVE',
        succeeded: false,
        bounced: true,
        attack_strength: 3,
      }),
    };
    expect(opposingStrength(A_BOH, units, orders, resolutions)).toBe(3);
  });

  it('gives no defence for a holder that moved away', () => {
    const units = [A_BOH, A_TYR];
    const orders = byId(
      [A_BOH, orderFor(A_BOH, 'MOVE', { target: 'TYR' })],
      [A_TYR, orderFor(A_TYR, 'MOVE', { target: 'VEN' })],
    );
    const resolutions = {
      [A_BOH.id]: res(A_BOH, { order_type: 'MOVE' }),
      [A_TYR.id]: res(A_TYR, { order_type: 'MOVE' }),
    };
    expect(opposingStrength(A_BOH, units, orders, resolutions)).toBeNull();
  });

  it('ignores rival moves that failed with no_convoy or were rejected as illegal', () => {
    const units = [A_BOH, A_VEN, A_MUN];
    const orders = byId(
      [A_BOH, orderFor(A_BOH, 'MOVE', { target: 'TYR' })],
      [A_VEN, orderFor(A_VEN, 'MOVE', { target: 'TYR', via_convoy: true })],
      [A_MUN, orderFor(A_MUN, 'MOVE', { target: 'TYR' })],
    );
    const resolutions = {
      [A_BOH.id]: res(A_BOH, { order_type: 'MOVE', bounced: true }),
      [A_VEN.id]: res(A_VEN, {
        order_type: 'MOVE',
        succeeded: false,
        bounced: false,
        dislodged: true,
        attack_strength: 2,
        reason: 'Convoy path missing or disrupted moving to Tyrolia.',
      }),
      [A_MUN.id]: res(A_MUN, {
        order_type: 'MOVE',
        succeeded: false,
        bounced: false,
        attack_strength: 2,
        reason: 'Illegal MOVE order rejected; unit held in Munich.',
      }),
    };
    expect(opposingStrength(A_BOH, units, orders, resolutions)).toBeNull();
  });

  it('uses hold defense instead of failed counter-attack strength when a head-to-head fails with no_convoy or rejected', () => {
    const units = [A_BOH, A_TYR, A_VIE];
    const orders = byId(
      [A_BOH, orderFor(A_BOH, 'MOVE', { target: 'TYR' })],
      [A_TYR, orderFor(A_TYR, 'MOVE', { target: 'BOH', via_convoy: true })],
      [
        A_VIE,
        orderFor(A_VIE, 'SUPPORT', { aux_unit_origin: 'TYR', target: 'TYR' }),
      ],
    );
    const noConvoyRes = {
      [A_BOH.id]: res(A_BOH, { order_type: 'MOVE', bounced: true }),
      [A_TYR.id]: res(A_TYR, {
        order_type: 'MOVE',
        succeeded: false,
        bounced: false,
        attack_strength: 2,
        reason: 'Convoy path missing or disrupted moving to Bohemia.',
      }),
      [A_VIE.id]: res(A_VIE, { order_type: 'SUPPORT', succeeded: true }),
    };
    expect(opposingStrength(A_BOH, units, orders, noConvoyRes)).toBe(2);

    const rejectedRes = {
      ...noConvoyRes,
      [A_TYR.id]: res(A_TYR, {
        order_type: 'MOVE',
        succeeded: false,
        bounced: false,
        attack_strength: 2,
        reason: 'Illegal MOVE order rejected; unit held in Tyrolia.',
      }),
    };
    expect(opposingStrength(A_BOH, units, orders, rejectedRes)).toBe(2);

    // Without hold support, a rejected/no_convoy holder defends with 1, not its attack_strength of 2.
    rejectedRes[A_VIE.id] = res(A_VIE, {
      order_type: 'SUPPORT',
      succeeded: false,
      cut: true,
    });
    expect(opposingStrength(A_BOH, units, orders, rejectedRes)).toBe(1);
  });
});

describe('bounceLabel', () => {
  it('reads strength against strength, or a plain bounce when that explains nothing', () => {
    expect(bounceLabel(1, 2)).toBe('✕ 1 vs 2');
    expect(bounceLabel(2, 2)).toBe('✕ 2 vs 2');
    expect(bounceLabel(2, 1)).toBe('✕ BOUNCED');
    expect(bounceLabel(1, null)).toBe('✕ BOUNCED');
  });
});
