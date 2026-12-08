import { getLoadedMapPack } from '../map/mapPackStore';
import type { TurnLike } from './turnFormat';

/**
 * Whether a turn is a Setup turn (#293): the adjustments before the map's first year, where a
 * game whose players pick their starting forces builds them. The server's turn label stays
 * "Winter <year> Adjustments"; only what the player reads says Setup.
 */
export function isSetupTurn(
  turn: TurnLike,
  startYear: number = getLoadedMapPack().manifest.startYear,
): boolean {
  return turn.phase === 'Adjustments' && turn.year < startYear;
}
