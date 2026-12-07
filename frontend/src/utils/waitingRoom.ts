import type { MultiplayerGameSummary } from '../types/diplomacy';

/**
 * A waiting room whose countries are drawn at Start (#318). Its seats are only places in a
 * pool, so nothing shows them as countries. Mirrors `draw_pending` in
 * `backend/services/waiting_room.py`.
 */
export function drawPending(
  summary: MultiplayerGameSummary | null | undefined,
): boolean {
  return (
    summary?.status === 'pregame' && summary.rules?.assignment === 'random'
  );
}

/**
 * Why the host cannot start the game yet, or null when Start is open. Mirrors
 * `start_problem` in `backend/services/waiting_room.py`, which decides.
 */
export function startProblem(
  summary: MultiplayerGameSummary,
  countries: number,
): string | null {
  const seated = Object.keys(summary.participants).length;
  if (summary.rules?.assignment === 'random') {
    return seated < countries
      ? `The draw needs a full pool (${seated} of ${countries} signed up).`
      : null;
  }
  if (seated < 2) return 'A game needs at least two players to start.';
  if (summary.rules?.start_unlock === 'full' && seated < countries) {
    return `This game starts once every country has a player (${seated} of ${countries}).`;
  }
  return null;
}
