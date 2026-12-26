import { type Dispatch, type SetStateAction, useEffect, useRef } from 'react';
import { apiFetch } from '../lib/api';
import type {
  AuthUser,
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
} from '../types/diplomacy';
import { myPowerIn } from '../utils/heroGame';
import type { ViewMode } from '../utils/viewMode';

/** What `useSpectate` reads from `useGameSession`. */
export interface SpectateSession {
  activeGameId: string;
  activeGameSummary: MultiplayerGameSummary | null;
  setActiveGameId: Dispatch<SetStateAction<string>>;
  setActiveGameSummary: Dispatch<SetStateAction<MultiplayerGameSummary | null>>;
  setLockedPower: Dispatch<SetStateAction<Power | null>>;
  setProvinces: Dispatch<SetStateAction<Record<string, ProvinceInfo>>>;
  boardRequestSeq: { current: number };
  applyServerState: (st: GameState) => void;
  matchPasscodes: Record<string, string>;
  setMatchPasscodes: Dispatch<SetStateAction<Record<string, string>>>;
  isSpectator: boolean;
  spectatorPower: Power | null;
  setWatchedPower: Dispatch<SetStateAction<Power | null>>;
  fetchGamesList: () => Promise<void>;
}

/** What `useSpectate` reads from `useSeatActions`. */
export interface SpectateSeats {
  handleJoinOrEnterMultiplayerGame: (
    gameId: string,
    power: Power,
    passcode?: string,
  ) => Promise<void>;
  handleSelectPower: (power: Power) => void;
}

export interface SpectateOptions {
  session: SpectateSession;
  seats: SpectateSeats;
  setViewMode: Dispatch<SetStateAction<ViewMode>>;
  authUser: AuthUser | null;
  triggerToast: (msg: string) => void;
}

/** What the game screen needs while the player watches: see `SpectatorBar`. */
export interface SpectatorControls {
  /** The private match's passcode, which reading its press needs. */
  passcode: string | null;
  /** Claims a free seat in the match being watched (asks a guest to sign in). */
  onClaimSeat: (power: Power) => void;
  /** Back to the lobby. A spectator holds no seat, so nothing is given up. */
  onLeave: () => void;
  /** True when the signed-in user surrendered in this match and cannot claim a seat. */
  surrenderBanned?: boolean;
}

/** Why a match could not be opened to watch, from the server's answer. */
export function watchRefusal(status: number, detail?: string | null): string {
  if (status === 403) {
    if (detail && /banned/i.test(detail)) return detail;
    return 'This campaign is private: its passcode is missing or wrong.';
  }
  if (status === 429)
    return 'Too many wrong passcodes. Try again in a few minutes.';
  if (status === 404) return 'No campaign has that Game ID.';
  return `Could not open this campaign (${status}).`;
}

/** Read a refusal message from a failed `/game` or `/games/{id}` response. */
export async function readWatchRefusal(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as {
    detail?: unknown;
  } | null;
  const detail = typeof body?.detail === 'string' ? body.detail : null;
  return watchRefusal(res.status, detail);
}

/**
 * Watching a match without a seat: open it from the lobby browser or Join with code, look at
 * any power's units (only on this screen), claim a free seat, or leave. The board comes from
 * `GET /api/game` with no `power`, so every hidden order is masked, and a private match needs
 * its passcode, which is kept for the socket and later reads. A player who already holds a
 * seat in the match is taken into it instead.
 */
export function useSpectate({
  session,
  seats,
  setViewMode,
  authUser,
  triggerToast,
}: SpectateOptions) {
  const { isSpectator, activeGameId, matchPasscodes } = session;

  /**
   * Opens a match to watch, from the lobby (where the private sandbox is already closed).
   * When it cannot be watched the reason is shown and thrown, for a form to show too.
   */
  const watchGame = async (gameId: string, passcode?: string) => {
    try {
      await openToWatch(gameId, passcode);
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : 'Could not watch this campaign.';
      triggerToast(reason);
      throw new Error(reason);
    }
  };

  const openToWatch = async (gameId: string, passcode?: string) => {
    const typed = passcode?.trim() || matchPasscodes[gameId] || '';
    const res = await apiFetch('/game', {
      query: { game_id: gameId },
      passcode: typed,
    });
    if (!res.ok) throw new Error(await readWatchRefusal(res));
    const data = await res.json();
    const summary: MultiplayerGameSummary | null = data.summary ?? null;
    if (!summary || summary.is_sandbox) {
      throw new Error('Only multiplayer campaigns can be watched.');
    }
    const seat = myPowerIn(summary, authUser);
    if (seat) {
      await seats.handleJoinOrEnterMultiplayerGame(gameId, seat, typed);
      return;
    }
    session.boardRequestSeq.current++;
    if (typed) {
      session.setMatchPasscodes((prev) => ({ ...prev, [gameId]: typed }));
    }
    session.setActiveGameId(gameId);
    session.setActiveGameSummary(summary);
    session.applyServerState(data.state);
    session.setProvinces(data.provinces);
    session.setLockedPower(null);
    session.setWatchedPower(null);
    setViewMode('multiplayer');
  };

  // A spectator's picker changes only what this screen shows; a player's goes to the server.
  const handleSelectPower = (power: Power) => {
    if (isSpectator) {
      session.setWatchedPower(power);
      return;
    }
    seats.handleSelectPower(power);
  };

  const summary = session.activeGameSummary;
  const gameId = summary?.game_id ?? null;
  const mySeat = summary ? myPowerIn(summary, authUser) : null;
  const inStartedMatch = Boolean(
    summary && !summary.is_sandbox && summary.status !== 'pregame',
  );
  const heldLiveSeat = useRef<string | null>(null);
  useEffect(() => {
    if (!inStartedMatch || !gameId) {
      heldLiveSeat.current = null;
      return;
    }
    if (mySeat) {
      heldLiveSeat.current = gameId;
      return;
    }
    if (heldLiveSeat.current === gameId && !session.isSpectator) {
      heldLiveSeat.current = null;
      session.setLockedPower(null);
      triggerToast(
        summary?.viewer_banned
          ? 'You have been banned from this match by the host.'
          : 'You were kicked from your seat by the host.',
      );
    } else {
      heldLiveSeat.current = null;
    }
  }, [
    inStartedMatch,
    gameId,
    mySeat,
    session.isSpectator,
    summary?.viewer_banned,
  ]);

  const surrenderBanned = Boolean(
    summary?.viewer_banned ||
      (authUser &&
        summary?.surrendered_participants?.some(
          (p) => p.user_id === authUser.id && !p.ban_lifted_at,
        )),
  );
  const spectator: SpectatorControls | undefined = isSpectator
    ? {
        passcode: matchPasscodes[activeGameId] ?? null,
        surrenderBanned,
        onClaimSeat: (power) => {
          seats
            .handleJoinOrEnterMultiplayerGame(
              activeGameId,
              power,
              matchPasscodes[activeGameId],
            )
            .catch(() => {});
        },
        onLeave: () => {
          setViewMode('lobby');
          session.fetchGamesList();
        },
      }
    : undefined;

  return { watchGame, handleSelectPower, spectator };
}
