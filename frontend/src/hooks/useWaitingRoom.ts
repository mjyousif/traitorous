import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, readErrorDetail } from '../lib/api';
import type {
  AuthUser,
  GameBan,
  GameBansResponse,
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
} from '../types/diplomacy';
import { myPowerIn } from '../utils/heroGame';
import { powerShortName } from '../utils/powerHelpers';
import type { ViewMode } from '../utils/viewMode';
import { drawPending, hostsGame } from '../utils/waitingRoom';
import type { useGameSession } from './useGameSession';

/** A match in its waiting room: players claim seats, and only the host's Start opens the board. */
export function isWaitingRoom(
  summary: MultiplayerGameSummary | null | undefined,
): summary is MultiplayerGameSummary {
  return summary?.status === 'pregame';
}

interface ModerationOrStartResponse {
  state: GameState;
  provinces: Record<string, ProvinceInfo>;
  summary: MultiplayerGameSummary | null;
}

export interface UseWaitingRoomOptions {
  summary: MultiplayerGameSummary | null;
  authUser: AuthUser | null;
  lockedPower: Power | null;
  setLockedPower: (power: Power | null) => void;
  setActiveGameSummary: (summary: MultiplayerGameSummary | null) => void;
  applyServerState: (state: GameState) => void;
  triggerToast: (msg: string) => void;
  /** Frees the player's own seat (`useSeatActions.handleReleaseSeat`). */
  releaseSeat: (gameId: string, power: Power) => Promise<void>;
}

/**
 * The host's Start, Kick, Ban, and Unban controls in the waiting room, and what a player sees
 * when the host removes or bans them: a notice, and their seat forgotten.
 */
export function useWaitingRoom({
  summary,
  authUser,
  lockedPower,
  setLockedPower,
  setActiveGameSummary,
  applyServerState,
  triggerToast,
  releaseSeat,
}: UseWaitingRoomOptions) {
  const [pending, setPending] = useState<string | null>(null);
  const [bans, setBans] = useState<GameBan[]>([]);
  const inRoom = isWaitingRoom(summary);
  const mySeat = summary ? myPowerIn(summary, authUser) : null;
  const isHost = summary ? hostsGame(summary, authUser) : false;
  const gameId = summary?.game_id ?? null;

  const refreshBans = useCallback(async () => {
    if (!inRoom || !isHost || !gameId) {
      setBans([]);
      return;
    }
    try {
      const res = await apiFetch(`/games/${encodeURIComponent(gameId)}/bans`);
      if (res.ok) {
        const data: GameBansResponse = await res.json();
        setBans(data.bans ?? []);
      }
    } catch {
      // Ignore transient fetch errors; host can still kick/ban.
    }
  }, [inRoom, isHost, gameId]);

  useEffect(() => {
    void refreshBans();
  }, [refreshBans]);

  // A seat that disappears without its player leaving was freed by the host. Moving to another
  // seat changes the power and keeps one. The socket may report a player's own leave before the
  // leave's reply does, so a leave in flight is remembered.
  const heldSeat = useRef<{ gameId: string; power: Power } | null>(null);
  const leaving = useRef(false);
  useEffect(() => {
    if (!inRoom || !gameId) {
      heldSeat.current = null;
      return;
    }
    const before = heldSeat.current;
    if (mySeat) {
      heldSeat.current = { gameId, power: mySeat };
      return;
    }
    heldSeat.current = null;
    if (before?.gameId === gameId && !leaving.current) {
      triggerToast(
        summary?.viewer_banned
          ? 'The host banned you from this game.'
          : 'The host kicked you from this game.',
      );
      if (lockedPower) setLockedPower(null);
    }
  }, [inRoom, gameId, mySeat, summary?.viewer_banned]);

  // When a draw's game starts, each player's place in the pool becomes the country drawn for
  // them (#318): the board opens on it, with a note of what they drew.
  const drawing = useRef<string | null>(null);
  const draws = drawPending(summary);
  useEffect(() => {
    if (draws) {
      drawing.current = gameId;
      return;
    }
    if (!summary || drawing.current !== gameId) return;
    drawing.current = null;
    if (summary.status === 'pregame') return;
    const drawn = myPowerIn(summary, authUser);
    if (!drawn) return;
    if (drawn !== lockedPower) setLockedPower(drawn);
    triggerToast(`You drew ${powerShortName(drawn, summary.map_id)}.`);
  }, [draws, gameId, summary]);

  const post = async (
    action: 'start' | 'kick' | 'ban' | 'unban',
    body: object,
    fallback: string,
  ): Promise<boolean> => {
    if (!gameId) return false;
    const res = await apiFetch(
      `/games/${encodeURIComponent(gameId)}/${action}`,
      { method: 'POST', json: body },
    );
    if (!res.ok) {
      triggerToast(await readErrorDetail(res, fallback));
      return false;
    }
    const data: ModerationOrStartResponse = await res.json();
    applyServerState(data.state);
    if (data.summary) setActiveGameSummary(data.summary);
    if (action === 'ban' || action === 'unban') {
      await refreshBans();
    }
    return true;
  };

  const run = async (key: string, act: () => Promise<boolean>) => {
    setPending(key);
    try {
      return await act();
    } catch {
      triggerToast('The server could not be reached. Try again.');
      return false;
    } finally {
      setPending(null);
    }
  };

  return {
    pending,
    bans,
    startGame: () =>
      run('start', () => post('start', {}, 'The game could not be started.')),
    leave: async (power: Power) => {
      if (!gameId) return;
      leaving.current = true;
      try {
        await releaseSeat(gameId, power);
      } finally {
        leaving.current = false;
      }
    },
    kickPlayer: (power: Power) =>
      run(`kick:${power}`, () =>
        post('kick', { power }, 'The player could not be kicked.'),
      ),
    banPlayer: (power: Power) =>
      run(`ban:${power}`, () =>
        post('ban', { power }, 'The player could not be banned.'),
      ),
    unbanPlayer: (targetUserId: string) =>
      run(`unban:${targetUserId}`, () =>
        post(
          'unban',
          { target_user_id: targetUserId },
          'The player could not be unbanned.',
        ),
      ),
  };
}

export type WaitingRoomActions = ReturnType<typeof useWaitingRoom>;

/** The parts of the App's game session the waiting room reads and sets. */
type WaitingRoomSession = Pick<
  ReturnType<typeof useGameSession>,
  | 'activeGameSummary'
  | 'lockedPower'
  | 'setLockedPower'
  | 'setActiveGameSummary'
  | 'applyServerState'
>;

/** `useWaitingRoom` wired to the App's session: only a multiplayer view has a waiting room. */
export function useAppWaitingRoom({
  viewMode,
  session,
  ...rest
}: Pick<UseWaitingRoomOptions, 'authUser' | 'triggerToast' | 'releaseSeat'> & {
  viewMode: ViewMode;
  session: WaitingRoomSession;
}) {
  return useWaitingRoom({
    ...rest,
    summary: viewMode === 'multiplayer' ? session.activeGameSummary : null,
    lockedPower: session.lockedPower,
    setLockedPower: session.setLockedPower,
    setActiveGameSummary: session.setActiveGameSummary,
    applyServerState: session.applyServerState,
  });
}
