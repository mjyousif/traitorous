import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import type {
  AuthUser,
  GameState,
  MultiplayerGameSummary,
} from '../types/diplomacy';
import { isGameOver } from '../utils/gameOver';
import { getMyParticipant } from '../utils/gameOverHelpers';
import { isBoardView, type ViewMode } from '../utils/viewMode';

export interface UseGameOverModalOptions {
  viewMode: ViewMode;
  activeGameId: string;
  gameState: GameState | null;
  activeGameSummary: MultiplayerGameSummary | null;
  authUser: AuthUser | null;
  onSummaryUpdated?: (summary: MultiplayerGameSummary) => void;
}

export function useGameOverModal({
  viewMode,
  activeGameId,
  gameState,
  activeGameSummary,
  authUser,
  onSummaryUpdated,
}: UseGameOverModalOptions) {
  const [gameOverModalOpen, setGameOverModalOpen] = useState(false);

  // A win or an agreed draw: either ends the game and opens the modal.
  const gameOver = isGameOver(gameState);
  const prevGameRef = useRef<{ gameId: string; over: boolean }>({
    gameId: activeGameId,
    over: gameOver,
  });
  const autoShownGamesRef = useRef<Set<string>>(new Set());
  const ackedGamesRef = useRef<Set<string>>(new Set());

  const acknowledgeIfNeeded = async (gid: string) => {
    if (ackedGamesRef.current.has(gid)) return;
    const participant = getMyParticipant(activeGameSummary, authUser);
    if (!participant || participant.game_over_seen_at) return;

    ackedGamesRef.current.add(gid);
    try {
      const res = await apiFetch(
        `/games/${encodeURIComponent(gid)}/acknowledge-game-over`,
        { method: 'POST' },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          summary?: MultiplayerGameSummary;
        };
        if (data.summary && onSummaryUpdated) {
          onSummaryUpdated(data.summary);
        }
      } else {
        ackedGamesRef.current.delete(gid);
      }
    } catch {
      ackedGamesRef.current.delete(gid);
    }
  };

  useEffect(() => {
    if (!isBoardView(viewMode)) {
      setGameOverModalOpen(false);
      prevGameRef.current = { gameId: activeGameId, over: false };
      return;
    }

    const prev = prevGameRef.current;
    const sameGame = prev.gameId === activeGameId;
    const justEnded = sameGame && !prev.over && gameOver;

    prevGameRef.current = { gameId: activeGameId, over: gameOver };

    if (!gameOver) {
      setGameOverModalOpen(false);
      return;
    }

    const myParticipant =
      viewMode === 'multiplayer'
        ? getMyParticipant(activeGameSummary, authUser)
        : null;
    const unwitnessedParticipant = Boolean(
      myParticipant && !myParticipant.game_over_seen_at,
    );

    if (
      justEnded ||
      (unwitnessedParticipant && !autoShownGamesRef.current.has(activeGameId))
    ) {
      autoShownGamesRef.current.add(activeGameId);
      setGameOverModalOpen(true);
      if (viewMode === 'multiplayer') {
        void acknowledgeIfNeeded(activeGameId);
      }
    }
  }, [viewMode, activeGameId, gameOver, activeGameSummary, authUser]);

  const openGameOverModal = () => {
    setGameOverModalOpen(true);
    if (viewMode === 'multiplayer') {
      void acknowledgeIfNeeded(activeGameId);
    }
  };

  const closeGameOverModal = () => {
    setGameOverModalOpen(false);
    if (viewMode === 'multiplayer') {
      void acknowledgeIfNeeded(activeGameId);
    }
  };

  return {
    gameOverModalOpen,
    openGameOverModal,
    closeGameOverModal,
  };
}
