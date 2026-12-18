import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';
import { apiFetch, apiUrl } from '../lib/api';
import { getAuthHeaders } from '../lib/supabase';
import type {
  GameState,
  MultiplayerGameSummary,
  Order,
  Power,
  ProvinceInfo,
  SimulationResult,
} from '../types/diplomacy';
import {
  isSpectating,
  resolvePlayerPower,
  watchedPowerFor,
} from '../utils/adminHelpers';
import {
  isStaleServerState,
  type PendingOrder,
  rebasePendingOrders,
} from '../utils/optimisticOrders';
import { turnLabel } from '../utils/timerHelpers';
import { bearerSubject } from '../utils/tokenSubject';
import type { ViewMode } from '../utils/viewMode';

export interface GameSessionOptions {
  viewMode: ViewMode;
  /** Where a server state's `preview` goes. */
  setSimulationResult: (result: SimulationResult) => void;
}

/**
 * The game this player has open and the lobby around it: which game, its summary and the
 * player's seat, the board from the server, and the list of games. It also loads them.
 * It runs no effects: the socket, the first load and the fallback poll are `useGameSync`,
 * which App calls later so they keep their place among App's effects.
 */
export function useGameSession({
  viewMode,
  setSimulationResult,
}: GameSessionOptions) {
  // Empty until the player opens a game: there is no default board to fall back on.
  const [activeGameId, setActiveGameId] = useState<string>('');
  const [activeGameSummary, setActiveGameSummary] =
    useState<MultiplayerGameSummary | null>(null);
  const [lockedPower, setLockedPower] = useState<Power | null>(null);
  // The passcodes typed for private matches during this visit, by game id.
  const [matchPasscodes, setMatchPasscodes] = useState<Record<string, string>>(
    {},
  );
  // The power a spectator picked to look at; only this browser knows it.
  const [watchedPower, setWatchedPower] = useState<Power | null>(null);

  // Lobby Games State. The public lobby (`GET /api/games` and the lobby socket) holds public
  // matches only; the player's own games, private campaigns included, come from `/games/mine`.
  const [gamesList, setGamesList] = useState<MultiplayerGameSummary[]>([]);
  const [myGamesList, setMyGamesList] = useState<MultiplayerGameSummary[]>([]);
  const [loadingGames, setLoadingGames] = useState<boolean>(false);
  // Whose own games `myGamesList` holds: undefined until the first read finishes, null for a
  // guest. The lobby waits for the signed-in player's list before choosing its layout (#715).
  const [myGamesOwner, setMyGamesOwner] = useState<string | null>();
  const lobbyGames = useMemo(
    () => mergeGames(myGamesList, gamesList),
    [myGamesList, gamesList],
  );

  // Board & Tactical Engine State
  const [gameState, setRawGameState] = useState<GameState | null>(null);
  const serverStateRef = useRef<GameState | null>(null);
  const pendingOrdersRef = useRef<PendingOrder[]>([]);
  const pendingOrderSeqRef = useRef(0);
  const [provinces, setProvinces] = useState<Record<string, ProvinceInfo>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isSpectator = isSpectating(viewMode, lockedPower, activeGameSummary);
  const spectatorPower = isSpectator
    ? watchedPowerFor(watchedPower, gameState?.units)
    : null;
  const playerPower = resolvePlayerPower(
    viewMode,
    lockedPower,
    gameState?.active_power,
    false,
    spectatorPower,
  );

  const prunePendingFor = (st: GameState): PendingOrder[] => {
    const turn = turnLabel(st);
    return pendingOrdersRef.current.filter(
      (p) => p.gameId === st.game_id && p.turn === turn,
    );
  };

  const setGameState: Dispatch<SetStateAction<GameState | null>> = useCallback(
    (next) => {
      setRawGameState((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        if (!resolved) {
          serverStateRef.current = null;
          pendingOrdersRef.current = [];
          return null;
        }
        if (
          typeof next === 'function' &&
          isStaleServerState(serverStateRef.current, resolved)
        ) {
          return prev;
        }
        serverStateRef.current = resolved;
        pendingOrdersRef.current = prunePendingFor(resolved);
        return rebasePendingOrders(resolved, pendingOrdersRef.current);
      });
    },
    [],
  );

  const applyServerState = (st: GameState) => {
    if (isStaleServerState(serverStateRef.current, st)) {
      return;
    }
    serverStateRef.current = st;
    pendingOrdersRef.current = prunePendingFor(st);
    setRawGameState(rebasePendingOrders(st, pendingOrdersRef.current));
    if (st.preview) {
      setSimulationResult(st.preview);
    }
  };

  const beginOptimisticOrder = (
    gameId: string,
    order: Order,
  ): number | null => {
    const base = serverStateRef.current;
    if (!base || base.game_id !== gameId) return null;
    const seq = ++pendingOrderSeqRef.current;
    pendingOrdersRef.current = [
      ...pendingOrdersRef.current,
      { seq, gameId, turn: turnLabel(base), order },
    ];
    setRawGameState(rebasePendingOrders(base, pendingOrdersRef.current));
    return seq;
  };

  const settleOptimisticOrder = (
    seq: number | null,
    serverState?: GameState,
  ) => {
    const wasPending =
      seq !== null && pendingOrdersRef.current.some((p) => p.seq === seq);
    if (seq !== null) {
      pendingOrdersRef.current = pendingOrdersRef.current.filter(
        (p) => p.seq !== seq,
      );
    }
    if (serverState) {
      if (
        serverStateRef.current &&
        serverStateRef.current.game_id !== serverState.game_id
      ) {
        return;
      }
      if (isStaleServerState(serverStateRef.current, serverState)) {
        if (serverStateRef.current) {
          setRawGameState(
            rebasePendingOrders(
              serverStateRef.current,
              pendingOrdersRef.current,
            ),
          );
        }
        return;
      }
      applyServerState(serverState);
    } else if (wasPending && serverStateRef.current) {
      setRawGameState(
        rebasePendingOrders(serverStateRef.current, pendingOrdersRef.current),
      );
    }
  };

  const clearPendingOrders = () => {
    pendingOrdersRef.current = [];
  };

  // Bumped by every fetchMyGames so a delayed response for a previous account
  // cannot overwrite myGamesList or myGamesOwner after an account switch or sign-out.
  const myGamesSeqRef = useRef(0);

  /** The signed-in player's own games. A guest has none, and a failed read keeps the last list. */
  const fetchMyGames = async () => {
    const seq = ++myGamesSeqRef.current;
    let owner: string | null = null;
    try {
      const authHeaders = await getAuthHeaders();
      if (seq !== myGamesSeqRef.current) return;
      owner = bearerSubject(authHeaders.Authorization);
      if (!authHeaders.Authorization) {
        setMyGamesList([]);
        return;
      }
      const res = await fetch(apiUrl('/games/mine'), {
        headers: { ...authHeaders },
      });
      if (seq !== myGamesSeqRef.current) return;
      if (res.ok) {
        const list = await res.json();
        if (seq !== myGamesSeqRef.current) return;
        setMyGamesList(list);
      } else if (res.status === 401) {
        setMyGamesList([]);
      }
    } catch (e) {
      if (seq === myGamesSeqRef.current) {
        console.error('Failed to fetch your games:', e);
      }
    } finally {
      // Even a failed read ends the wait, so the lobby never stays a placeholder.
      if (seq === myGamesSeqRef.current) {
        setMyGamesOwner(owner);
      }
    }
  };

  const fetchGamesList = async () => {
    try {
      setLoadingGames(true);
      const [res] = await Promise.all([
        fetch(apiUrl('/games')),
        fetchMyGames(),
      ]);
      if (res.ok) {
        const list: MultiplayerGameSummary[] = await res.json();
        setGamesList(list);
      }
    } catch (e) {
      console.error('Failed to fetch games list:', e);
    } finally {
      setLoadingGames(false);
    }
  };

  // Bumped by every fetchGame and every join, so an older reply still in flight
  // cannot replace a board opened since.
  const boardRequestSeq = useRef(0);

  const fetchGame = async (
    gid: string = activeGameId,
    targetPower?: Power | null,
  ) => {
    if (!gid) return;
    const seq = ++boardRequestSeq.current;
    try {
      setLoading(true);
      // A spectator names no power: see `isSpectating`.
      const effectivePower =
        targetPower !== undefined
          ? targetPower
          : isSpectator
            ? null
            : playerPower;
      const res = await apiFetch('/game', {
        query: {
          game_id: gid,
          power: effectivePower || undefined,
        },
        passcode: matchPasscodes[gid],
      });
      if (!res.ok) {
        throw new Error(`Backend returned ${res.status}`);
      }
      const data = await res.json();
      if (seq !== boardRequestSeq.current) return;
      applyServerState(data.state);
      setProvinces(data.provinces);
      if (data.summary) {
        setActiveGameSummary(data.summary);
      }
      setErrorMsg(null);
    } catch (err: any) {
      if (seq === boardRequestSeq.current) {
        setErrorMsg(
          err.message || 'Failed to connect to Traitorous backend server.',
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const resetSession = useCallback(() => {
    boardRequestSeq.current++;
    setMatchPasscodes({});
    setActiveGameId('');
    setActiveGameSummary(null);
    setLockedPower(null);
    setWatchedPower(null);
    setGameState(null);
    setProvinces({});
    setErrorMsg(null);
  }, [setGameState]);

  return {
    activeGameId,
    setActiveGameId,
    activeGameSummary,
    setActiveGameSummary,
    lockedPower,
    setLockedPower,
    matchPasscodes,
    setMatchPasscodes,
    /** Watching the open match without a seat. */
    isSpectator,
    /** The power a spectator's panel shows (null for a player), and picking another. */
    spectatorPower,
    setWatchedPower,
    playerPower,
    /** The player's own games first, then the public lobby, each game once. */
    gamesList: lobbyGames,
    /** Replaces the public lobby list, as the lobby socket does. */
    setGamesList,
    fetchMyGames,
    loadingGames,
    myGamesOwner,
    gameState,
    setGameState,
    provinces,
    setProvinces,
    loading,
    setLoading,
    errorMsg,
    boardRequestSeq,
    applyServerState,
    beginOptimisticOrder,
    settleOptimisticOrder,
    clearPendingOrders,
    resetSession,
    fetchGame,
    fetchGamesList,
  };
}

/** Each game once: the player's own copy wins, since only it can hold a private match. */
export function mergeGames(
  mine: MultiplayerGameSummary[],
  lobby: MultiplayerGameSummary[],
): MultiplayerGameSummary[] {
  const own = new Set(mine.map((g) => g.game_id));
  return [...mine, ...lobby.filter((g) => !own.has(g.game_id))];
}
