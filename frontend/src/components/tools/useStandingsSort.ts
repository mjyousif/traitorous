import { useMemo } from 'react';
import { usePowersInPlay } from '../../hooks/usePowersInPlay';
import type { Power, Unit } from '../../types/diplomacy';
import type { StandingsSort } from '../../utils/displayPrefs';
import { rankPowers } from '../../utils/powerHelpers';

export type StandingsSortMode = StandingsSort;

/**
 * The standings table: Supply Centers and units per power, ordered according to the
 * player's `standingsSort` display preference (`score` vs `default`).
 */
export function useStandingsSort(
  ownership: Record<string, Power>,
  units: Unit[],
  sortMode: StandingsSortMode = 'score',
) {
  const allPowers = usePowersInPlay();

  // Compute Supply Centers per power
  const scCountByPower: Record<Power, number> = {};
  const unitCountByPower: Record<Power, number> = {};
  for (const pwr of allPowers) {
    scCountByPower[pwr] = 0;
    unitCountByPower[pwr] = 0;
  }
  for (const [, pwr] of Object.entries(ownership)) {
    scCountByPower[pwr] = (scCountByPower[pwr] ?? 0) + 1;
  }

  // Dislodged units in GameState.units always have valid retreat options (units with no
  // valid retreat are destroyed during movement resolution), so they still count as units
  // during the retreat phase.
  for (const u of units) {
    unitCountByPower[u.power] = (unitCountByPower[u.power] ?? 0) + 1;
  }

  const displayedPowers = useMemo(() => {
    if (sortMode === 'score') {
      return rankPowers(scCountByPower, unitCountByPower, allPowers);
    }
    return allPowers.map((pwr) => ({
      power: pwr,
      rank: null,
      scCount: scCountByPower[pwr] || 0,
      unitCount: unitCountByPower[pwr] || 0,
    }));
  }, [allPowers, sortMode, scCountByPower, unitCountByPower]);

  return { sortMode, displayedPowers };
}
