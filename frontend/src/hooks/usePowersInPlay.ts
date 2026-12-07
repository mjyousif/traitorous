import { createContext, useContext, useMemo } from 'react';
import { useOptionalMapPack } from '../map/mapPackStore';
import type { Power } from '../types/diplomacy';
import { powersInPlay } from '../utils/powersInPlay';

const NONE: readonly Power[] = [];

/**
 * The countries the open game leaves out (`GameRules.inactive_powers`). `App` provides it from the
 * game on screen, so the order panel, tools, spectator bar and War Ledger all drop them without the
 * rules passing through every layer. Outside a game nobody sits out.
 */
export const InactivePowersContext = createContext<readonly Power[]>(NONE);

/** The open game's countries in play, in the map's order. */
export function usePowersInPlay(): Power[] {
  const inactive = useContext(InactivePowersContext);
  const allPowers = useOptionalMapPack()?.allPowers;
  return useMemo(
    () => powersInPlay(allPowers ?? [], inactive),
    [allPowers, inactive],
  );
}
