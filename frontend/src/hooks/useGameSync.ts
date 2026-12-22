import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { apiFetch } from '../lib/api';
import type {
  GameState,
  MultiplayerGameSummary,
  PhaseTimer,
  Power,
  ProvinceInfo,
  SimulationResult,
  WebSocketGameUpdate,
  WebSocketLobbyUpdate,
} from '../types/diplomacy';
import { currentGameRoute } from '../utils/gameRoute';
import { isStaleServerState } from '../utils/optimisticOrders';
import { turnLabel } from '../utils/timerHelpers';
import { lossesOf, summarizeLosses } from '../utils/unitLosses';
import type { ViewMode } from '../utils/viewMode';
import { useDiplomacyWebSocket } from './useDiplomacyWebSocket';

export const FALLBACK_POLL_MS = 4000;
export const IDLE_POLL_MS = 60_000;

export interface GameSyncOptions {
  viewMode: ViewMode;
  activeGameId: string;
  /** The seat to read the match from; null for a spectator, who names none. */
  playerPower: Power | null;
  /** Province names, for telling the player which units a turn cost them. */
  provinces?: Record<string, ProvinceInfo>;
  /** The private sandbox copy's id while the player is in one. The real match keeps moving behind it. */
  sandboxGameId: string | null;
  /** Real match turn label captured when Hypothetical Mode opened, so turn advances clear the branch. */
  sandboxOriginTurn?: string | null;
  setSandboxOriginTurn?: Dispatch<SetStateAction<string | null>>;
  setSandboxGameId?: Dispatch<SetStateAction<string | null>>;
  setSandboxMode?: Dispatch<SetStateAction<boolean>>;
  setShowSimulationOverlay?: Dispatch<SetStateAction<boolean>>;
  setSelectedUnitId?: Dispatch<SetStateAction<string | null>>;
  /** Passcodes the player typed for private matches during this visit, by game id. */
  matchPasscodes: Record<string, string>;
  /** The signed-in user's id, so the socket reconnects on sign-in and sign-out. */
  authKey: string | null;
  triggerToast: (msg: string) => void;
  setActiveGameSummary: Dispatch<SetStateAction<MultiplayerGameSummary | null>>;
  /** Latest rendered board state, used to avoid side effects inside React state updaters. */
  gameState?: GameState | null;
  setGameState: Dispatch<SetStateAction<GameState | null>>;
  setGamesList: Dispatch<SetStateAction<MultiplayerGameSummary[]>>;
  setSimulationResult: Dispatch<SetStateAction<SimulationResult | null>>;
  setHypotheticalMatchTimer: Dispatch<SetStateAction<PhaseTimer | null>>;
  applyServerState: (st: GameState) => void;
  /** From `useGameSession`. */
  fetchGamesList: () => Promise<void>;
  /** Re-reads the signed-in player's own games, which the public lobby socket leaves out. */
  fetchMyGames: () => Promise<void>;
}

/**
 * Keeps the open game and the lobby up to date: the live socket and what its messages
 * change, the lobby's first load, and a poll that stands in for the socket in a
 * multiplayer match while it is down.
 */
export function useGameSync({
  viewMode,
  activeGameId,
  playerPower,
  provinces,
  sandboxGameId,
  sandboxOriginTurn = null,
  setSandboxOriginTurn,
  setSandboxGameId,
  setSandboxMode,
  setShowSimulationOverlay,
  setSelectedUnitId,
  matchPasscodes,
  authKey,
  triggerToast,
  setActiveGameSummary,
  gameState = null,
  setGameState,
  setGamesList,
  setSimulationResult,
  setHypotheticalMatchTimer,
  applyServerState,
  fetchGamesList,
  fetchMyGames,
}: GameSyncOptions) {
  const gameStateRef = useRef<GameState | null>(gameState);
  gameStateRef.current = gameState;

  const syncBehindPrivateSandbox = useCallback(
    (liveState: GameState) => {
      if (sandboxOriginTurn && turnLabel(liveState) !== sandboxOriginTurn) {
        setSandboxGameId?.(null);
        setSandboxMode?.(false);
        setShowSimulationOverlay?.(false);
        setSandboxOriginTurn?.(null);
        setHypotheticalMatchTimer(null);
        setSelectedUnitId?.(null);
        applyServerState(liveState);
        triggerToast(
          `Turn ended (${turnLabel(liveState)}) — hypothetical branch cleared.`,
        );
        return;
      }
      setHypotheticalMatchTimer(liveState.timer ?? null);
    },
    [
      sandboxOriginTurn,
      setSandboxGameId,
      setSandboxMode,
      setShowSimulationOverlay,
      setSandboxOriginTurn,
      setHypotheticalMatchTimer,
      setSelectedUnitId,
      applyServerState,
      triggerToast,
    ],
  );
  const syncBehindPrivateSandboxRef = useRef(syncBehindPrivateSandbox);
  syncBehindPrivateSandboxRef.current = syncBehindPrivateSandbox;

  const handleWsGameUpdate = useCallback(
    (update: WebSocketGameUpdate) => {
      if (update.game_id !== activeGameId) return;

      if (update.summary) {
        setActiveGameSummary(update.summary);
      }
      // The real match keeps moving behind a private sandbox; same-turn updates only sync the clock,
      // while a turn end exits Hypothetical Mode and paints the new live turn.
      if (sandboxGameId) {
        syncBehindPrivateSandboxRef.current(update.state);
        return;
      }

      const prev = gameStateRef.current;
      if (prev && isStaleServerState(prev, update.state)) {
        return;
      }
      if (
        prev &&
        (prev.season !== update.state.season ||
          prev.year !== update.state.year ||
          prev.phase !== update.state.phase)
      ) {
        const lost = summarizeLosses(
          lossesOf(update.state.unit_losses, playerPower),
          provinces,
        );
        const turn = `${update.state.season} ${update.state.year} (${update.state.phase})`;
        triggerToast(`Phase advanced: ${turn}${lost && `. ${lost}`}`);
      }
      gameStateRef.current = update.state;

      setGameState(() => update.state);

      if (update.state.preview) {
        setSimulationResult(update.state.preview);
      }
    },
    [activeGameId, sandboxGameId, triggerToast, playerPower, provinces],
  );

  const handleWsLobbyUpdate = useCallback(
    (update: WebSocketLobbyUpdate) => {
      setGamesList(update.games);
      // The socket lists public matches only, so re-read the player's own (private) games.
      fetchMyGames();
      const current = update.games.find((g) => g.game_id === activeGameId);
      if (current) {
        setActiveGameSummary(current);
      }
    },
    [activeGameId, fetchMyGames],
  );

  const {
    isConnected: wsConnected,
    isIdleDisconnected,
    sendRefresh: sendWsRefresh,
  } = useDiplomacyWebSocket({
    activeGameId,
    viewMode,
    power: playerPower,
    passcode: activeGameId ? (matchPasscodes[activeGameId] ?? null) : null,
    authKey,
    onGameUpdate: handleWsGameUpdate,
    onLobbyUpdate: handleWsLobbyUpdate,
  });

  // Skip the lobby fetch on `/studio` so Studio's waterfall stays clean (#598); load it lazily
  // if the user later navigates back to the lobby. A board is loaded only by whatever opens it.
  const gamesFetchedRef = useRef(false);
  useEffect(() => {
    const inStudio =
      viewMode === 'studio' || currentGameRoute().kind === 'studio';
    if (!inStudio && !gamesFetchedRef.current) {
      gamesFetchedRef.current = true;
      fetchGamesList();
    }
  }, [viewMode]);

  // Signing in or out changes whose games are "mine". The first load above covers mount.
  const seenAuthKey = useRef(authKey);
  useEffect(() => {
    if (seenAuthKey.current === authKey) return;
    seenAuthKey.current = authKey;
    fetchMyGames();
  }, [authKey]);

  const activeGameIdRef = useRef(activeGameId);
  activeGameIdRef.current = activeGameId;

  const fetchLiveGameState = useCallback(
    async (isAbandoned?: () => boolean) => {
      const requestedGameId = activeGameId;
      if (!requestedGameId) return;
      try {
        const res = await apiFetch('/game', {
          query: {
            game_id: requestedGameId,
            power: playerPower || undefined,
          },
          passcode: matchPasscodes[requestedGameId],
        });
        if (!res.ok) return;
        const data = await res.json();
        // A reply still in flight must not repaint a board the player has since left.
        if (
          isAbandoned?.() ||
          activeGameIdRef.current !== requestedGameId ||
          !data?.state
        ) {
          return;
        }
        if (sandboxGameId) {
          // The poll also runs the clock, and clears Hypothetical Mode if the real turn ended.
          syncBehindPrivateSandboxRef.current(data.state);
          if (data.summary) setActiveGameSummary(data.summary);
        } else if (isStaleServerState(gameStateRef.current, data.state)) {
          return;
        } else {
          let applied = true;
          setGameState((prev) => {
            if (isStaleServerState(prev, data.state)) {
              applied = false;
              return prev;
            }
            return data.state;
          });
          if (applied) {
            gameStateRef.current = data.state;
            if (data.state.preview) setSimulationResult(data.state.preview);
            if (data.summary) setActiveGameSummary(data.summary);
          }
        }
      } catch {
        // Fallback polling network errors are silently ignored
      }
    },
    [
      activeGameId,
      playerPower,
      matchPasscodes,
      sandboxGameId,
      setGameState,
      setSimulationResult,
      setActiveGameSummary,
    ],
  );
  const fetchLiveGameStateRef = useRef(fetchLiveGameState);
  fetchLiveGameStateRef.current = fetchLiveGameState;

  // Only a `refresh` makes the server run the clock; a `ping` is just a heartbeat.
  // Without a socket (e.g., idle-disconnected), fall back to an HTTP state fetch so
  // expiring clocks still resolve immediately rather than waiting up to 60s.
  const handleTimerExpired = useCallback(() => {
    if (!sendWsRefresh() && viewMode === 'multiplayer' && activeGameId) {
      void fetchLiveGameState();
    }
  }, [sendWsRefresh, viewMode, activeGameId, fetchLiveGameState]);

  // Fallback poll game state in multiplayer mode ONLY when WebSocket is disconnected,
  // so turn advancements and timers continue to work if a network drops WS connections.
  useEffect(() => {
    if (viewMode !== 'multiplayer' || !activeGameId) return;
    if (wsConnected) return; // Real-time WebSocket is active; avoid redundant HTTP polling and state races

    let abandoned = false;

    const pollState = async () => {
      // Pause polling when browser tab is in background to allow Cloud Run to scale to zero
      if (typeof document !== 'undefined' && document.hidden) return;
      await fetchLiveGameStateRef.current(() => abandoned);
    };

    const interval = setInterval(
      pollState,
      isIdleDisconnected ? IDLE_POLL_MS : FALLBACK_POLL_MS,
    );

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden && !abandoned) {
        pollState();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      abandoned = true;
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange,
        );
      }
    };
  }, [
    viewMode,
    activeGameId,
    sandboxGameId,
    wsConnected,
    isIdleDisconnected,
    playerPower,
    matchPasscodes,
  ]);

  return { wsConnected, handleTimerExpired };
}
