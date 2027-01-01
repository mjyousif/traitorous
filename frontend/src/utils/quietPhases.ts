import type { GameState } from '../types/diplomacy';

/**
 * When press reopens in a match with quiet phases (`GameRules.press` `quiet`), as the end of
 * "Press reopens …", or null while it is open. The server holds the rule (`api/press.py`). A game
 * that is over is always open, which the caller checks.
 */
export function pressReopens(
  game: Pick<GameState, 'season' | 'year' | 'phase' | 'rules'>,
): string | null {
  if (game.rules?.press !== 'quiet' || game.phase === 'Movement') return null;
  if (game.season === 'Spring') return `with the Fall ${game.year} orders`;
  // The end year's Fall retreats are the game's last turn.
  if (game.season === 'Fall' && game.year === game.rules.end_year) {
    return 'when the game ends';
  }
  return `with the Spring ${game.year + 1} orders`;
}
