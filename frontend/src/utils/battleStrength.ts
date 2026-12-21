import type { Order, OrderResolution, Unit } from '../types/diplomacy';

/**
 * The strongest force that stopped a bounced move on a resolved turn: another attack on the
 * same province, the attack coming the other way in a head-to-head, or the unit holding the
 * province with its uncut hold supports. Null when nothing opposed it, or when the move was
 * not a move into a province.
 *
 * The server fills a move's `attack_strength`, and a holding unit's `defense_strength`, but
 * leaves a move's `defense_strength` at 1, so the opposition is worked out here from the
 * turn's other resolutions and orders.
 */
export function opposingStrength(
  unit: Unit,
  units: readonly Unit[],
  orders: Readonly<Record<string, Order>>,
  resolutions: Readonly<Record<string, OrderResolution>>,
): number | null {
  const target = orders[unit.id]?.target;
  if (orders[unit.id]?.order_type !== 'MOVE' || !target) return null;

  let strongest: number | null = null;
  const consider = (n: number) => {
    strongest = strongest === null ? n : Math.max(strongest, n);
  };

  for (const other of units) {
    if (other.id === unit.id || other.is_dislodged) continue;
    const order = orders[other.id];
    const res = resolutions[other.id];
    if (
      order?.order_type === 'MOVE' &&
      order.target === target &&
      isContendingMove(res)
    ) {
      consider(res?.attack_strength ?? 1);
    }
  }

  const holder = units.find(
    (u) => u.province === target && !u.is_dislodged && u.id !== unit.id,
  );
  if (holder) {
    const order = orders[holder.id];
    const res = resolutions[holder.id];
    if (
      order?.order_type === 'MOVE' &&
      order.target === unit.province &&
      isContendingMove(res)
    ) {
      consider(res?.attack_strength ?? 1);
    } else if (order?.order_type === 'MOVE') {
      // A unit that left gives no defence; one that failed to leave defends
      // with any uncut hold supports (0 for bounced/no_convoy, >=0 for rejected).
      if (!res?.succeeded) {
        consider(1 + uncutHoldSupports(target, units, orders, resolutions));
      }
    } else {
      consider(1 + uncutHoldSupports(target, units, orders, resolutions));
    }
  }
  return strongest;
}

/**
 * Whether a MOVE order actually contested its target in adjudication.
 * Moves that failed with `no convoy` or were rejected as illegal never reached
 * their target and therefore contribute no attack or head-to-head strength.
 */
function isContendingMove(res: OrderResolution | undefined): boolean {
  if (!res) return true;
  if (res.succeeded || res.bounced) return true;
  const reason = res.reason.toLowerCase();
  if (
    reason.includes('no convoy') ||
    reason.includes('convoy path missing') ||
    reason.includes('rejected') ||
    reason.includes('illegal')
  ) {
    return false;
  }
  return res.dislodged;
}

/** Supports to hold `province` that were not cut, dislodged or void. */
function uncutHoldSupports(
  province: string,
  units: readonly Unit[],
  orders: Readonly<Record<string, Order>>,
  resolutions: Readonly<Record<string, OrderResolution>>,
): number {
  let count = 0;
  for (const u of units) {
    if (u.is_dislodged) continue;
    const order = orders[u.id];
    if (
      order?.order_type === 'SUPPORT' &&
      order.aux_unit_origin === province &&
      order.target === province &&
      resolutions[u.id]?.succeeded
    ) {
      count += 1;
    }
  }
  return count;
}

/**
 * The text a bounced move's label carries: its strength against the strongest opposition
 * ("✕ 1 vs 2"), or a plain BOUNCED when the numbers would not explain the bounce (a standoff
 * the rules settle another way, such as a power not dislodging its own unit).
 */
export function bounceLabel(attack: number, opposing: number | null): string {
  if (opposing === null || attack > opposing) return '✕ BOUNCED';
  return `✕ ${attack} vs ${opposing}`;
}
