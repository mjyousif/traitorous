import { createContext, useContext, useMemo } from 'react';
import { useOptionalMapPack } from '../map/mapPackStore';
import type { GameState, Power } from '../types/diplomacy';
import { isSetupTurn } from '../utils/setupTurn';

/**
 * What the open game's rules change on screen. `App` provides it from the game on screen, so the
 * order panel, tools, spectator bar and War Ledger read it without the rules passing through every
 * layer. Outside a game it is a classic game.
 */
export interface MatchRules {
  /** The countries the game leaves out (`GameRules.inactive_powers`, #551). */
  inactive: readonly Power[];
  /** The players picked their own starting forces (`GameRules.starting_forces`, #293). */
  customStart: boolean;
  /** The live turn is that game's Setup turn, where those forces are built. */
  setupTurn: boolean;
  /** The last year played (`GameRules.end_year`), or null when the game has none. */
  endYear: number | null;
}

const CLASSIC: MatchRules = {
  inactive: [],
  customStart: false,
  setupTurn: false,
  endYear: null,
};

export const MatchRulesContext = createContext<MatchRules>(CLASSIC);

/** The open game's rules, as `MatchRulesContext` holds them. */
export function useMatchRules(): MatchRules {
  return useContext(MatchRulesContext);
}

/** The value `App` provides for the game on screen. */
export function useMatchRulesValue(gameState: GameState | null): MatchRules {
  const startYear = useOptionalMapPack()?.manifest.startYear;
  const rules = gameState?.rules;
  const season = gameState?.season;
  const year = gameState?.year;
  const phase = gameState?.phase;
  return useMemo(() => {
    if (!rules) return CLASSIC;
    const customStart = rules.starting_forces === 'choose';
    return {
      inactive: rules.inactive_powers ?? CLASSIC.inactive,
      customStart,
      setupTurn:
        customStart &&
        startYear !== undefined &&
        season !== undefined &&
        year !== undefined &&
        phase !== undefined &&
        isSetupTurn({ season, year, phase }, startYear),
      endYear: rules.end_year ?? null,
    };
  }, [rules, season, year, phase, startYear]);
}
