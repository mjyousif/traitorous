import { useMemo } from 'react';
import type {
  GameState,
  MultiplayerGameSummary,
  PhaseTimer,
  Power,
  ProvinceInfo,
} from '../types/diplomacy';
import { buildPhaseSummary, centresOf, turnKeyOf } from '../utils/phaseSummary';
import {
  playSoundNotification,
  type SoundPrefs,
} from '../utils/soundNotifications';
import { isBoardView, type ViewMode } from '../utils/viewMode';
import { type PhaseAdvance, usePhaseAdvance } from './usePhaseAdvance';
import type { PhaseToastContent } from './useToast';
import { computeTurnAttention } from './useTurnNotifications';

export interface UsePhaseToastsOptions {
  viewMode: ViewMode;
  gameState: GameState | null;
  activeGameSummary: MultiplayerGameSummary | null;
  /** The player's own seat, or null for a spectator. Never `active_power`. */
  lockedPower: Power | null;
  /** In Hypothetical Mode: the turns stepped there are the player's own. */
  sandboxGameId: string | null;
  hypotheticalMatchTimer: PhaseTimer | null;
  provinces: Record<string, ProvinceInfo>;
  prefs: SoundPrefs & { phaseToasts: boolean };
  showPhaseToast: (content: PhaseToastContent) => void;
  /** Opens the phase that just resolved in the turn selector. */
  onViewResults: () => void;
}

/**
 * What a completed phase sets off, from the one detection in `usePhaseAdvance`: the turn chime
 * for a seated player (only while they watched it happen), and the phase toast saying what
 * happened to them, what is due next, and a link to the results. Nothing here reads hidden
 * orders: the toast compares the player's own board before and after.
 */
export function usePhaseToasts({
  viewMode,
  gameState,
  activeGameSummary,
  lockedPower,
  sandboxGameId,
  hypotheticalMatchTimer,
  provinces,
  prefs,
  showPhaseToast,
  onViewResults,
}: UsePhaseToastsOptions): void {
  const isMatch = viewMode === 'multiplayer';
  const centres = useMemo(
    () =>
      gameState && lockedPower && isMatch
        ? centresOf(gameState, lockedPower, provinces)
        : null,
    [gameState, lockedPower, isMatch, provinces],
  );

  const onAdvance = (advance: PhaseAdvance) => {
    if (!gameState) return;
    if (isMatch && lockedPower && !advance.returned) {
      const { needsMove } = computeTurnAttention({
        viewMode,
        gameState,
        activeGameSummary,
        lockedPower,
        sandboxGameId,
        hypotheticalMatchTimer,
      });
      playSoundNotification(needsMove ? 'move' : 'turn', prefs);
    }
    if (!prefs.phaseToasts) return;
    const summary = buildPhaseSummary({
      from: advance.from,
      state: gameState,
      viewerPower: isMatch ? lockedPower : null,
      previousCentres: advance.previousCentres,
      provinces,
      sandbox: !isMatch,
    });
    showPhaseToast({
      title: summary.title,
      body: summary.body,
      action: { label: 'View results', onClick: onViewResults },
    });
  };

  usePhaseAdvance({
    enabled: isBoardView(viewMode),
    gameId: gameState?.game_id ?? null,
    turnKey: gameState ? turnKeyOf(gameState) : null,
    hypothetical: Boolean(sandboxGameId),
    centres,
    onAdvance,
  });
}
