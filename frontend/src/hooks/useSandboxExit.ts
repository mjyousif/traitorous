import { type Dispatch, type SetStateAction, useEffect } from 'react';
import { apiFetch } from '../lib/api';
import type { Power } from '../types/diplomacy';
import type { ViewMode } from '../utils/viewMode';

export interface SandboxExitOptions {
  viewMode: ViewMode;
  /** From `useSandboxSession`: the private copy's id while the player is in one. */
  sandboxGameId: string | null;
  playerPower: Power;
  setSandboxGameId: Dispatch<SetStateAction<string | null>>;
  setSandboxMode: Dispatch<SetStateAction<boolean>>;
  setShowSimulationOverlay: Dispatch<SetStateAction<boolean>>;
}

/**
 * Closes a multiplayer match's private sandbox copy once the player leaves the match board,
 * whichever way they leave. The server carries the player's own changed orders back.
 */
export function useSandboxExit({
  viewMode,
  sandboxGameId,
  playerPower,
  setSandboxGameId,
  setSandboxMode,
  setShowSimulationOverlay,
}: SandboxExitOptions) {
  // Leaving the match board by any route closes its private sandbox.
  useEffect(() => {
    if (!sandboxGameId || viewMode === 'multiplayer') return;
    apiFetch('/sandbox/exit', {
      method: 'POST',
      query: { game_id: sandboxGameId },
      json: { power: playerPower },
    }).catch(() => {});
    setSandboxGameId(null);
    setSandboxMode(false);
    setShowSimulationOverlay(false);
  }, [viewMode, sandboxGameId]);
}
