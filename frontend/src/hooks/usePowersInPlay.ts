import { useMemo } from 'react';
import { useOptionalMapPack } from '../map/mapPackStore';
import type { Power } from '../types/diplomacy';
import { powersInPlay } from '../utils/powersInPlay';
import { useMatchRules } from './useMatchRules';

/** The open game's countries in play, in the map's order. */
export function usePowersInPlay(): Power[] {
  // `App` provides the open game's rules; outside a game nobody sits out.
  const { inactive } = useMatchRules();
  const allPowers = useOptionalMapPack()?.allPowers;
  return useMemo(
    () => powersInPlay(allPowers ?? [], inactive),
    [allPowers, inactive],
  );
}
