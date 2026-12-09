import type { GameState, Power } from '../types/diplomacy';

/** Whether the player's own seat has surrendered (its units are in Civil Disorder). */
export function isSeatSurrendered(
  gameState: Pick<GameState, 'surrendered_powers'>,
  seatPower: Power | null | undefined,
): boolean {
  return Boolean(
    seatPower && gameState.surrendered_powers?.includes(seatPower),
  );
}

/**
 * Whether the map takes no orders: a past turn, a press suggestion, watching without a seat, or
 * a surrendered seat on the live board (the server refuses its orders). A surrendered player's
 * Hypothetical Mode copy is still theirs to play with.
 */
export function isBoardReadOnly(view: {
  viewingHistory: boolean;
  suggestionView: boolean;
  spectating: boolean;
  seatSurrendered: boolean;
  sandboxMode: boolean;
}): boolean {
  return (
    view.viewingHistory ||
    view.suggestionView ||
    view.spectating ||
    (view.seatSurrendered && !view.sandboxMode)
  );
}
