import { useEffect, useState } from 'react';
import { apiFetch, readErrorDetail } from '../../lib/api';
import { suggestionStore } from '../../lib/suggestionStore';
import type {
  DrawProposal,
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
} from '../../types/diplomacy';
import { isGameOver } from '../../utils/gameOver';
import { supplyCenterOwners } from '../../utils/powerHelpers';
import type { PressDrawContext } from '../tools/press/PressDrawCard';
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
 * The Draw panel's props, or undefined where it has no place: anywhere but a live multiplayer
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

  const centers: Partial<Record<Power, number>> = {};
  for (const owner of Object.values(
    supplyCenterOwners(gameState.ownership, provinces),
  )) {
    centers[owner] = (centers[owner] ?? 0) + 1;
  }
  const remainingPowers = remainingDrawPowers(gameState, summary, centers);

  return {
    seatPower,
    proposal,
    centers,
    remainingPowers,
    canPropose: Boolean(
      seatPower && remainingPowers.includes(seatPower) && !proposal,
    ),
    busy,
    error,
    onPropose: () => void send('propose', {}),
    onAccept: () => void send('accept', {}),
    onDecline: () => void send('decline', {}),
  };
}

/**
 * The powers with a vote on a draw, as the server counts them (`engine/draws.remaining_powers`):
 * seated, not surrendered, and still holding a supply center or a unit.
 */
export function remainingDrawPowers(
  gameState: GameState,
  summary: MultiplayerGameSummary,
  centers: Partial<Record<Power, number>>,
): Power[] {
  const surrendered = gameState.surrendered_powers ?? [];
  const withUnits = new Set(gameState.units.map((u) => u.power));
  return Object.values(summary.participants ?? {})
    .filter((p) => !surrendered.includes(p.power))
    .map((p) => p.power)
    .filter((p) => (centers[p] ?? 0) > 0 || withUnits.has(p));
}

/** Builds the PressDrawCard context from active draw props and a View callback. */
export function toPressDrawContext(
  draw: DrawSectionProps | undefined,
  onView: () => void,
  viewing = false,
): PressDrawContext | undefined {
  if (!draw) return undefined;
  return {
    proposal: draw.proposal,
    busy: draw.busy,
    viewing,
    onView,
    onAccept: draw.onAccept,
    onDecline: draw.onDecline,
  };
}

/** Coordinates DrawSidebar open state and PressDrawCard actions for GameWorkspace. */
export function useDrawWorkspace(
  input: UseDrawPanelInput,
  onExpandRight: () => void,
) {
  const drawProps = useDrawPanel(input);
  const [drawOpen, setDrawOpen] = useState(false);
  const [prevProposal, setPrevProposal] = useState(drawProps?.proposal ?? null);
  const currentProposal = drawProps?.proposal ?? null;
  if (prevProposal !== currentProposal) {
    setPrevProposal(currentProposal);
    if (prevProposal !== null && currentProposal === null && drawOpen) {
      setDrawOpen(false);
    }
  }
  if (drawOpen && !drawProps) setDrawOpen(false);
  // Opening any suggestion (or starting a draft) closes the draw panel so only one card is active.
  useEffect(() => {
    return suggestionStore.subscribe(() => {
      const next = suggestionStore.getState();
      if (next.draft || next.viewing || next.opening) {
        setDrawOpen(false);
      }
    });
  }, []);
  const pressDraw = toPressDrawContext(
    drawProps,
    () => {
      if (!drawOpen) {
        suggestionStore.clear();
        onExpandRight();
      }
      setDrawOpen(!drawOpen);
    },
    drawOpen,
  );
  return { drawProps, drawOpen, setDrawOpen, pressDraw };
}
