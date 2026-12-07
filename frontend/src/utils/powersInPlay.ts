import type { Power } from '../types/diplomacy';

/**
 * The map's powers a match plays with, in the map's order: all of them unless some sit out
 * (`GameRules.inactive_powers`, #551). In a component, `usePowersInPlay` reads the open game's.
 */
export function powersInPlay(
  powers: readonly Power[],
  inactive: readonly Power[] | null | undefined,
): Power[] {
  if (!inactive || inactive.length === 0) return [...powers];
  const out = new Set(inactive);
  return powers.filter((p) => !out.has(p));
}
