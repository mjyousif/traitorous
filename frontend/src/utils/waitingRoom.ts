import type { MultiplayerGameSummary } from '../types/diplomacy';

/**
 * Why the host cannot start the game yet, or null when Start is open. Mirrors
 * `start_problem` in `backend/services/waiting_room.py`, which decides.
 */
export function startProblem(
  summary: MultiplayerGameSummary,
  countries: number,
): string | null {
  const seated = Object.keys(summary.participants).length;
  if (seated < 2) return 'A game needs at least two players to start.';
  if (summary.rules?.start_unlock === 'full' && seated < countries) {
    return `This game starts once every country has a player (${seated} of ${countries}).`;
  }
  return null;
}
