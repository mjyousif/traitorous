import { useEffect, useRef } from 'react';
import { readSeenTurn, rememberSeenTurn } from '../utils/lastSeenTurns';
import {
  movementTurnsBetween,
  parseTurnKey,
  type TurnPoint,
} from '../utils/phaseSummary';

/** A phase of the open game completed since the player last saw it. */
export interface PhaseAdvance {
  gameId: string;
  /** The live turn the player last saw. */
  from: TurnPoint;
  /** The player's own centres on that turn, when known. */
  previousCentres: string[] | null;
  /**
   * True when the player was away (a reload, or the tab opened later) and the turn is only known
   * from what this browser remembered. False when it changed while the board was open.
   */
  returned: boolean;
}

export interface UsePhaseAdvanceOptions {
  /** Whether the open board is one to watch (a match or a sandbox, not the lobby). */
  enabled: boolean;
  gameId: string | null;
  /** `turnKeyOf` the live board, or null before it loads. */
  turnKey: string | null;
  /** In Hypothetical Mode the turns stepped are the player's own, so they never count. */
  hypothetical: boolean;
  /** The player's own centres now, or null for a spectator. */
  centres: string[] | null;
  onAdvance: (advance: PhaseAdvance) => void;
}

/**
 * The one place a completed phase is noticed, whatever brought the new turn (the socket, the
 * fallback poll, resolving it yourself, a deadline, or coming back to the tab), so the turn
 * chime and the phase toast always agree. It runs in an effect, once per change, and remembers
 * the last live turn per game in `localStorage` so a phase that resolved while the player was
 * away is reported when they return. A rollback (the turn going back) is not an advance.
 */
export function usePhaseAdvance({
  enabled,
  gameId,
  turnKey,
  hypothetical,
  centres,
  onAdvance,
}: UsePhaseAdvanceOptions): void {
  const lastRef = useRef<{
    gameId: string;
    turnKey: string;
    centres: string[] | null;
  } | null>(null);
  const onAdvanceRef = useRef(onAdvance);
  onAdvanceRef.current = onAdvance;
  const centresRef = useRef(centres);
  centresRef.current = centres;

  useEffect(() => {
    if (!enabled || !gameId || !turnKey) {
      lastRef.current = null;
      return;
    }
    // Keep the real turn while the player steps a private branch; it is checked on the way back.
    if (hypothetical) return;

    const last = lastRef.current;
    const sameGame = last?.gameId === gameId;
    const stored = sameGame ? null : readSeenTurn(gameId);
    const nowCentres = centresRef.current;
    lastRef.current = { gameId, turnKey, centres: nowCentres };
    rememberSeenTurn(gameId, {
      turn: turnKey,
      centres: nowCentres,
      at: Date.now(),
    });

    const fromKey = sameGame ? last.turnKey : stored?.turn;
    if (!fromKey || fromKey === turnKey) return;
    const from = parseTurnKey(fromKey);
    const to = parseTurnKey(turnKey);
    if (!from || !to || movementTurnsBetween(from, to) === 0) return;
    onAdvanceRef.current({
      gameId,
      from,
      previousCentres: sameGame ? last.centres : (stored?.centres ?? null),
      returned: !sameGame,
    });
  }, [enabled, gameId, turnKey, hypothetical]);
}
