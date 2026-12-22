import { createContext, useContext } from 'react';

/**
 * True while the phone's Press sheet or Tools drawer covers the game screen. `BottomSheet` goes
 * inert then, whichever order panel it holds, so Tab cannot reach controls the player can't see.
 */
export const CoveredContext = createContext(false);

export const useCovered = (): boolean => useContext(CoveredContext);
