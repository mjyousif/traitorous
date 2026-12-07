import { useEffect, useRef } from 'react';
import type {
  GameState,
  MultiplayerGameSummary,
  PhaseTimer,
  Power,
} from '../types/diplomacy';
import { isGameOver } from '../utils/gameOver';
import { getRequiredPowers } from '../utils/orderProgress';
import { setupAudioUnlock } from '../utils/soundEffects';
import {
  playSoundNotification,
  type SoundPrefs,
} from '../utils/soundNotifications';
import { turnLabel } from '../utils/timerHelpers';
import { isBoardView, type ViewMode } from '../utils/viewMode';

export const DEFAULT_DOCUMENT_TITLE = 'Traitorous';

export interface TurnAttentionInput {
  viewMode: ViewMode;
  gameState: GameState | null;
  activeGameSummary: MultiplayerGameSummary | null;
  lockedPower: Power | null;
  sandboxGameId: string | null;
  hypotheticalMatchTimer: PhaseTimer | null;
}

export interface TurnAttentionState {
  needsMove: boolean;
  needsVote: boolean;
}

/**
 * Determines whether the local player currently needs to submit orders or vote
 * on the phase timer in an active multiplayer match.
 */
export function computeTurnAttention({
  viewMode,
  gameState,
  activeGameSummary,
  lockedPower,
  sandboxGameId,
  hypotheticalMatchTimer,
}: TurnAttentionInput): TurnAttentionState {
  if (
    viewMode !== 'multiplayer' ||
    !lockedPower ||
    !gameState ||
    isGameOver(gameState) ||
    // Nobody orders or votes in a waiting room, before the host starts the game.
    activeGameSummary?.status === 'pregame'
  ) {
    return { needsMove: false, needsVote: false };
  }

  const effectiveTimer = sandboxGameId
    ? hypotheticalMatchTimer
    : (gameState.timer ?? null);

  const needsVote =
    !!effectiveTimer &&
    effectiveTimer.stage === 'voting' &&
    effectiveTimer.players.includes(lockedPower) &&
    !(lockedPower in effectiveTimer.votes);

  if (sandboxGameId) {
    return { needsMove: false, needsVote };
  }

  const isAdjustmentPhase =
    gameState.phase === 'Adjustments' || gameState.season === 'Winter';
  const isRetreatPhase = gameState.phase === 'Retreats';

  const requiredPowers = getRequiredPowers({
    isMultiplayer: true,
    participants: activeGameSummary?.participants,
    surrenderedPowers: gameState.surrendered_powers ?? [],
    isAdjustmentPhase,
    isRetreatPhase,
    builds: gameState.builds ?? null,
    retreats: gameState.retreats ?? null,
    units: gameState.units,
  });

  const needsMove =
    requiredPowers.includes(lockedPower) &&
    !gameState.finalized_powers.includes(lockedPower);

  return { needsMove, needsVote };
}

/** Builds the browser tab title reflecting the current board and attention state. */
export function formatDocumentTitle(
  viewMode: ViewMode,
  gameState: GameState | null,
  attention: TurnAttentionState,
  inWaitingRoom = false,
): string {
  if (!isBoardView(viewMode) || !gameState) {
    return DEFAULT_DOCUMENT_TITLE;
  }
  if (inWaitingRoom) return 'Waiting room · Traitorous';

  const label = turnLabel(gameState);
  if (attention.needsMove && attention.needsVote) {
    return `● Your Move & Vote — ${label} · Traitorous`;
  }
  if (attention.needsMove) {
    return `● Your Move — ${label} · Traitorous`;
  }
  if (attention.needsVote) {
    return `● Vote Needed — ${label} · Traitorous`;
  }
  return `${label} · Traitorous`;
}

export interface UseTurnNotificationsOptions extends TurnAttentionInput {
  soundPrefs: SoundPrefs;
}

interface PreviousSnapshot {
  gameId: string;
  turnKey: string;
  timerStage: PhaseTimer['stage'] | null;
}

/**
 * Updates `document.title` when the player's attention is needed (orders or
 * timer vote) and plays a Web Audio chime when a new turn or vote begins in a
 * match the player is seated in, as their sound settings allow. Every turn
 * change chimes; the louder `move` chime marks one where their orders are due.
 * Turns stepped through in a private sandbox (`sbx_`) never chime.
 */
export function useTurnNotifications({
  viewMode,
  gameState,
  activeGameSummary,
  lockedPower,
  sandboxGameId,
  hypotheticalMatchTimer,
  soundPrefs,
}: UseTurnNotificationsOptions): void {
  const attention = computeTurnAttention({
    viewMode,
    gameState,
    activeGameSummary,
    lockedPower,
    sandboxGameId,
    hypotheticalMatchTimer,
  });

  useEffect(() => setupAudioUnlock(), []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = formatDocumentTitle(
      viewMode,
      gameState,
      attention,
      activeGameSummary?.status === 'pregame',
    );
  }, [
    viewMode,
    activeGameSummary?.status,
    gameState?.season,
    gameState?.year,
    gameState?.phase,
    attention.needsMove,
    attention.needsVote,
  ]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.title = DEFAULT_DOCUMENT_TITLE;
      }
    };
  }, []);

  const prevRef = useRef<PreviousSnapshot | null>(null);
  // The real match's last turn, kept while the player is in Hypothetical Mode, so a turn that
  // resolves meanwhile still chimes once they are back on the real board.
  const realTurnRef = useRef<{ gameId: string; turnKey: string } | null>(null);
  const soundPrefsRef = useRef(soundPrefs);
  soundPrefsRef.current = soundPrefs;

  const effectiveTimer = sandboxGameId
    ? hypotheticalMatchTimer
    : (gameState?.timer ?? null);
  const currentGameId = gameState?.game_id ?? null;
  const currentTurnKey = gameState
    ? `${gameState.season}|${gameState.year}|${gameState.phase}`
    : null;
  const currentTimerStage = effectiveTimer?.stage ?? null;

  useEffect(() => {
    if (
      viewMode !== 'multiplayer' ||
      !currentGameId ||
      !currentTurnKey ||
      !lockedPower
    ) {
      prevRef.current = null;
      realTurnRef.current = null;
      return;
    }

    const prev = prevRef.current;
    prevRef.current = {
      gameId: currentGameId,
      turnKey: currentTurnKey,
      timerStage: currentTimerStage,
    };

    // Turns the player steps through in Hypothetical Mode are their own doing.
    const lastReal = realTurnRef.current;
    let turnAdvanced = false;
    if (!sandboxGameId) {
      realTurnRef.current = { gameId: currentGameId, turnKey: currentTurnKey };
      turnAdvanced =
        lastReal?.gameId === currentGameId &&
        lastReal.turnKey !== currentTurnKey;
    }
    const voteOpened =
      prev?.gameId === currentGameId &&
      currentTimerStage === 'voting' &&
      prev.timerStage !== 'voting';

    if (turnAdvanced) {
      playSoundNotification(
        attention.needsMove ? 'move' : 'turn',
        soundPrefsRef.current,
      );
    }
    if (voteOpened && attention.needsVote) {
      playSoundNotification('vote', soundPrefsRef.current);
    }
  }, [
    viewMode,
    currentGameId,
    currentTurnKey,
    currentTimerStage,
    lockedPower,
    sandboxGameId,
    attention.needsMove,
    attention.needsVote,
  ]);
}
