import { useState } from 'react';
import { apiFetch, readErrorDetail } from '../../lib/api';
import type {
  DrawProposal,
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
} from '../../types/diplomacy';
import { isGameOver } from '../../utils/gameOver';
import { supplyCenterOwners } from '../../utils/powerHelpers';
import type { DrawSectionProps } from './DrawSection';

export interface UseDrawPanelInput {
  gameState: GameState;
  summary: MultiplayerGameSummary | null;
  provinces: Record<string, ProvinceInfo>;
  /** The player's claimed seat; null for a spectator. */
  seatPower: Power | null;
  /** False in Hypothetical Mode, on a past turn, or away from a multiplayer match. */
  live: boolean;
}

/** The draw on the table for the turn on the board (one from an earlier turn has lapsed). */
export function activeDrawProposal(state: GameState): DrawProposal | null {
  const p = state.draw_proposal;
  if (!p || isGameOver(state)) return null;
  const sameTurn =
    p.season === state.season &&
    p.year === state.year &&
    p.phase === state.phase;
  return sameTurn ? p : null;
}

/**
 * The Draw section's props, or undefined where it has no place: anywhere but a live multiplayer
 * match, and for a spectator while no draw is proposed. The server sends the new state to every
 * player over the game socket, so this only reports failures.
 */
export function useDrawPanel({
  gameState,
  summary,
  provinces,
  seatPower,
  live,
}: UseDrawPanelInput): DrawSectionProps | undefined {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const gameId = summary?.game_id;
  const send = async (verb: 'propose' | 'accept' | 'decline', json: object) => {
    if (!gameId || !seatPower) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(
        `/games/${encodeURIComponent(gameId)}/draw/${verb}`,
        { method: 'POST', json: { power: seatPower, ...json } },
      );
      if (!res.ok) {
        setError(await readErrorDetail(res, 'The draw could not be sent.'));
      }
    } catch {
      setError('The draw could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  if (
    !live ||
    !summary ||
    summary.is_sandbox ||
    summary.status !== 'active' ||
    isGameOver(gameState)
  ) {
    return undefined;
  }
  const proposal = activeDrawProposal(gameState);
  if (!seatPower && !proposal) return undefined;

  const surrendered = gameState.surrendered_powers ?? [];
  const centers: Partial<Record<Power, number>> = {};
  for (const owner of Object.values(
    supplyCenterOwners(gameState.ownership, provinces),
  )) {
    centers[owner] = (centers[owner] ?? 0) + 1;
  }
  const totalCenters = Object.values(provinces).filter(
    (p) => p.is_supply_center,
  ).length;
  const eligiblePowers = Object.values(summary.participants ?? {})
    .map((p) => p.power)
    .filter((p) => !surrendered.includes(p));

  return {
    seatPower,
    proposal,
    centers,
    majority: Math.floor(totalCenters / 2) + 1,
    eligiblePowers,
    canPropose: Boolean(
      seatPower && !surrendered.includes(seatPower) && !proposal,
    ),
    busy,
    error,
    onPropose: (partners) => void send('propose', { powers: partners }),
    onAccept: () => void send('accept', {}),
    onDecline: () => void send('decline', {}),
  };
}
