import { getAllPowers } from '../map/mapPackStore';
import type {
  GameState,
  Order,
  Power,
  TurnHistoryEntry,
  TurnRecord,
} from '../types/diplomacy';

import { sameTurn, type TurnLike } from './turnFormat';

export { sameTurn } from './turnFormat';

/**
 * Where a turn of the real game sits in the turn selector's list, or null when it is not there
 * (the list has not arrived, or a rollback dropped it). A sandbox's stepped turns never match.
 */
export function realTurnIndex(
  entries: TurnHistoryEntry[],
  turn: TurnLike,
): number | null {
  const found = entries.find(
    (entry) => !entry.hypothetical && sameTurn(entry, turn),
  );
  return found ? found.index : null;
}

/**
 * The latest non-hypothetical `"Admin"` snapshot recorded for `turn`'s season and year.
 * Returns null if no admin edit snapshot exists for that turn.
 */
export function adminTurnIndex(
  entries: TurnHistoryEntry[],
  turn: Pick<TurnLike, 'season' | 'year'>,
): number | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (
      !entry.hypothetical &&
      entry.phase === 'Admin' &&
      entry.season === turn.season &&
      entry.year === turn.year
    ) {
      return entry.index;
    }
  }
  return null;
}

/**
 * The turn one step from `current` (null = the live turn, which sits after the newest entry).
 * Returns null for the live turn, and stays put at the oldest entry.
 */
export function stepTurn(
  entries: TurnHistoryEntry[],
  current: number | null,
  delta: -1 | 1,
): number | null {
  if (entries.length === 0) return null;
  const position = current ?? entries.length;
  const next = Math.max(0, position + delta);
  return next >= entries.length ? null : next;
}

export type HistoryMovementActionType = 'HOLD' | 'SUPPORT' | 'CONVOY' | 'MOVE';
export type HistoryAdjustmentActionType = 'BUILD' | 'DISBAND' | 'WAIVE';
export type HistoryActionType =
  HistoryMovementActionType | HistoryAdjustmentActionType;

export const ALL_HISTORY_ACTIONS: readonly HistoryMovementActionType[] = [
  'HOLD',
  'SUPPORT',
  'CONVOY',
  'MOVE',
];

export const ALL_ADJUSTMENT_ACTIONS: readonly HistoryAdjustmentActionType[] = [
  'BUILD',
  'DISBAND',
  'WAIVE',
];

function toggleFilterItem<T>(
  selected: readonly T[],
  item: T,
  allItems: readonly T[],
): T[] {
  const nextSet = new Set(selected);
  if (nextSet.has(item)) {
    nextSet.delete(item);
  } else {
    nextSet.add(item);
  }
  if (nextSet.size === 0 || nextSet.size === allItems.length) {
    return [];
  }
  return allItems.filter((candidate) => nextSet.has(candidate));
}

/** Empty `selectedPowers` means every nation is visible. */
export function matchesHistoryPowers(
  power: Power,
  selectedPowers: readonly Power[],
): boolean {
  return selectedPowers.length === 0 || selectedPowers.includes(power);
}

/** Toggle a nation in/out of the active history filter, ordered canonically. */
export function toggleHistoryPower(
  selectedPowers: readonly Power[],
  power: Power,
  availablePowers: readonly Power[] = getAllPowers(),
): Power[] {
  return toggleFilterItem(selectedPowers, power, availablePowers);
}

/** Empty `selectedActions` means every movement action type is visible. */
export function matchesHistoryActions(
  orderType: Order['order_type'] | undefined,
  selectedActions: readonly HistoryActionType[],
): boolean {
  if (selectedActions.length === 0) return true;
  const effective = orderType ?? 'HOLD';
  return selectedActions.includes(effective as HistoryActionType);
}

/** Toggle an action in/out of the active history filter, ordered canonically for the current phase. */
export function toggleHistoryAction(
  selectedActions: readonly HistoryActionType[],
  action: HistoryActionType,
  availableActions: readonly HistoryActionType[] = ALL_HISTORY_ACTIONS,
): HistoryActionType[] {
  return toggleFilterItem(selectedActions, action, availableActions);
}

/** A past turn's build and disband orders for selected nations and actions, or for all of them. */
export function adjustmentOrdersFor(
  orders: Record<string, Order>,
  powers: readonly Power[],
  actions: readonly HistoryActionType[] = [],
): Order[] {
  return Object.values(orders).filter(
    (o) =>
      (o.order_type === 'BUILD' || o.order_type === 'DISBAND') &&
      matchesHistoryPowers(o.power, powers) &&
      matchesHistoryActions(o.order_type, actions),
  );
}

/**
 * The board the standings count: a past turn's as it began (an "Admin" snapshot's as its edit
 * left it), else the live one.
 */
export function boardShown(
  historyTurn: TurnRecord | null,
  live: Pick<GameState, 'ownership' | 'units'>,
): Pick<GameState, 'ownership' | 'units'> {
  if (historyTurn?.phase === 'Admin') {
    return {
      ownership: historyTurn.resolution?.new_ownership ?? historyTurn.ownership,
      units: historyTurn.resolution?.new_units ?? historyTurn.units,
    };
  }
  return {
    ownership: historyTurn?.ownership ?? live.ownership,
    units: historyTurn?.units ?? live.units,
  };
}
