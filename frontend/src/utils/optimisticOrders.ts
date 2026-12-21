import type { GameState, Order, Power, ProvinceInfo } from '../types/diplomacy';
import { turnLabel } from './timerHelpers';
import { provinceName } from './turnFormat';

export interface PendingOrder {
  seq: number;
  gameId: string;
  turn: string;
  order: Order;
}

export interface RevertedAdjustment {
  kind: 'BUILD' | 'DISBAND';
  power: Power;
  origin: string;
  limit: number;
}

function nextPickedSeq(orders: Record<string, Order>, power: Power): number {
  let maxSeq = 0;
  for (const o of Object.values(orders)) {
    if (o.power === power && (o.picked_seq ?? 0) > maxSeq) {
      maxSeq = o.picked_seq ?? 0;
    }
  }
  return maxSeq + 1;
}

/**
 * Optimistically apply a single unit or build-slot order to a GameState snapshot,
 * returning both the next state and any excess Winter Adjustments picks reverted by the cap.
 */
export function applyOptimisticOrderWithMeta(
  state: GameState,
  order: Order,
): { state: GameState; reverted: RevertedAdjustment[] } {
  const orders = { ...state.orders };
  const isBuildSlot = order.unit_id.startsWith('BUILD_');
  const reverted: RevertedAdjustment[] = [];

  let normalized: Order;
  if (!isBuildSlot) {
    const unit = state.units?.find((u) => u.id === order.unit_id);
    if (unit) {
      normalized = {
        ...order,
        power: unit.power,
        unit_type: unit.unit_type,
        origin: unit.province,
        origin_coast: unit.coast,
        ...(unit.unit_type === 'A' ? { target_coast: null } : {}),
      };
    } else {
      normalized = { ...order };
    }
  } else {
    normalized = {
      ...order,
      ...(order.unit_type === 'A' ? { origin_coast: null } : {}),
    };
  }

  const isAdjustments = state.phase === 'Adjustments';
  if (
    isAdjustments &&
    ((!isBuildSlot && normalized.order_type === 'DISBAND') ||
      (isBuildSlot && normalized.order_type === 'BUILD'))
  ) {
    normalized = {
      ...normalized,
      picked_seq: nextPickedSeq(orders, normalized.power),
    };
  } else {
    normalized = { ...normalized, picked_seq: 0 };
  }

  orders[normalized.unit_id] = normalized;

  if (isAdjustments && state.builds) {
    const bInfo = state.builds[normalized.power];
    if (!isBuildSlot && normalized.order_type === 'DISBAND') {
      const maxDisbands = bInfo && bInfo.count < 0 ? Math.abs(bInfo.count) : 0;
      const disbands = (state.units ?? []).filter(
        (u) =>
          u.power === normalized.power &&
          orders[u.id]?.order_type === 'DISBAND',
      );
      if (disbands.length > maxDisbands) {
        disbands.sort(
          (a, b) =>
            Number(orders[a.id].is_explicit) -
              Number(orders[b.id].is_explicit) ||
            (orders[a.id].picked_seq ?? 0) - (orders[b.id].picked_seq ?? 0),
        );
        const excessCount = disbands.length - maxDisbands;
        for (const toKeep of disbands.slice(0, excessCount)) {
          orders[toKeep.id] = {
            ...orders[toKeep.id],
            order_type: 'HOLD',
            is_explicit: false,
            picked_seq: 0,
          };
          reverted.push({
            kind: 'DISBAND',
            power: normalized.power,
            origin: toKeep.province,
            limit: maxDisbands,
          });
        }
      }
    } else if (isBuildSlot && normalized.order_type === 'BUILD') {
      const homes = bInfo?.homes ?? [];
      const maxBuilds =
        bInfo && bInfo.count > 0 && homes.length > 0
          ? Math.min(bInfo.count, homes.length)
          : 0;
      const builds: Order[] = [];
      for (const home of homes) {
        const slotId = `BUILD_${normalized.power}_${home}`;
        if (orders[slotId]?.order_type === 'BUILD') {
          builds.push(orders[slotId]);
        }
      }
      if (builds.length > maxBuilds) {
        builds.sort(
          (a, b) =>
            Number(a.is_explicit) - Number(b.is_explicit) ||
            (a.picked_seq ?? 0) - (b.picked_seq ?? 0),
        );
        const excessCount = builds.length - maxBuilds;
        for (const toWaive of builds.slice(0, excessCount)) {
          orders[toWaive.unit_id] = {
            ...toWaive,
            order_type: 'WAIVE',
            is_explicit: false,
            picked_seq: 0,
          };
          reverted.push({
            kind: 'BUILD',
            power: normalized.power,
            origin: toWaive.origin,
            limit: maxBuilds,
          });
        }
      }
    }
  }

  const finalized_powers = state.finalized_powers?.includes(normalized.power)
    ? state.finalized_powers.filter((p) => p !== normalized.power)
    : state.finalized_powers;

  return {
    state: {
      ...state,
      orders,
      finalized_powers,
    },
    reverted,
  };
}

/**
 * Optimistically apply a single unit or build-slot order to a GameState snapshot.
 * Mirrors the server's normalization, Winter Adjustments caps, and finalization withdrawal
 * so the map and sidebar update immediately before the server response returns.
 */
export function applyOptimisticOrder(
  state: GameState,
  order: Order,
): GameState {
  return applyOptimisticOrderWithMeta(state, order).state;
}

/** Format a player-facing toast when an over-the-limit Winter Adjustment pick evicts an older one. */
export function formatRevertedAdjustmentToast(
  reverted: readonly RevertedAdjustment[],
  provinces: Record<string, ProvinceInfo> | undefined,
  powerLabel: string,
): string | null {
  if (reverted.length === 0) return null;
  const first = reverted[0];
  const names = reverted
    .map((r) => provinceName(provinces, r.origin))
    .join(', ');
  if (first.kind === 'DISBAND') {
    return `${names} switched back to Keep: ${powerLabel} disbands only ${first.limit}.`;
  }
  return `${names} build cleared: ${powerLabel} has only ${first.limit} ${first.limit === 1 ? 'build' : 'builds'}.`;
}

/**
 * Re-apply any still-pending local orders onto an authoritative server GameState.
 * Returns the exact `serverState` reference when no pending orders match so identity holds.
 */
export function rebasePendingOrders(
  serverState: GameState,
  pending: readonly PendingOrder[],
): GameState {
  const turn = turnLabel(serverState);
  const matching = pending.filter(
    (p) => p.gameId === serverState.game_id && p.turn === turn,
  );
  if (matching.length === 0) {
    return serverState;
  }
  return matching.reduce(
    (acc, entry) => applyOptimisticOrder(acc, entry.order),
    serverState,
  );
}

/**
 * True when `incoming` carries an older `state_revision` than `current` on the same game and turn.
 */
export function isStaleServerState(
  current: GameState | null,
  incoming: GameState,
): boolean {
  return (
    current !== null &&
    current.game_id === incoming.game_id &&
    turnLabel(current) === turnLabel(incoming) &&
    typeof incoming.state_revision === 'number' &&
    typeof current.state_revision === 'number' &&
    incoming.state_revision < current.state_revision
  );
}
