import type { Power } from '../types/diplomacy';

/** What says how a game ended: a game state or its summary. */
interface GameResult {
  winner?: Power | null;
  draw_powers?: Power[] | null;
}

/**
 * True once the game has a solo winner or an agreed draw. Anything that means "the game is
 * finished" asks this; anything that means "who won" reads `winner` and `draw_powers`.
 */
export function isGameOver(game: GameResult | null | undefined): boolean {
  return Boolean(game?.winner) || (game?.draw_powers?.length ?? 0) > 0;
}

/** The powers sharing an agreed draw, or an empty list. */
export function drawPowersOf(game: GameResult | null | undefined): Power[] {
  return game?.winner ? [] : (game?.draw_powers ?? []);
}

/** Whether `power` won outright or shares the draw. */
export function sharesResult(
  game: GameResult | null | undefined,
  power: Power | null | undefined,
): boolean {
  if (!game || !power) return false;
  return game.winner === power || drawPowersOf(game).includes(power);
}
