import { getAllPowers } from '../map/mapPackStore';
import type { Power, ProvinceInfo, TurnRecord } from '../types/diplomacy';
import {
  ALL_ADJUSTMENT_ACTIONS,
  ALL_HISTORY_ACTIONS,
  type HistoryActionType,
} from './historyHelpers';
import { buildHistoryTurnLog } from './historyTurnLog';

/** Nations and action types that actually occurred on `turn` (Hold always counts when a unit held). */
export function availableHistoryFilters(
  turn: TurnRecord,
  provinces: Record<string, ProvinceInfo>,
): {
  powers: Power[];
  actions: HistoryActionType[] | null;
} {
  const unfiltered = buildHistoryTurnLog(turn, provinces, [], []);
  const presentPowers = new Set(unfiltered.groups.map((g) => g.power));
  const powers = getAllPowers().filter((p) => presentPowers.has(p));

  if (turn.phase === 'Admin') {
    return { powers, actions: null };
  }

  const presentTypes = new Set<string>();
  for (const group of unfiltered.groups) {
    for (const entry of group.entries) {
      presentTypes.add(entry.orderType);
    }
  }

  if (turn.phase === 'Adjustments' || turn.season === 'Winter') {
    return {
      powers,
      actions: ALL_ADJUSTMENT_ACTIONS.filter((a) => presentTypes.has(a)),
    };
  }

  if (turn.phase === 'Movement') {
    return {
      powers,
      actions: ALL_HISTORY_ACTIONS.filter((a) => presentTypes.has(a)),
    };
  }

  return { powers, actions: null };
}
