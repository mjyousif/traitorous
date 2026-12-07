import { useMemo } from 'react';
import type { TopBarTurnClockProps } from '../components/header/TopBarTurnClock';
import type {
  GameState,
  MultiplayerGameSummary,
  PhaseTimer,
  Power,
} from '../types/diplomacy';
import { isGameOver } from '../utils/gameOver';
import { getConsensusStatusInfo } from '../utils/orderHelpers';
import { getRequiredPowers } from '../utils/orderProgress';
import type { ViewMode } from '../utils/viewMode';

interface UseTurnClockPropsOptions {
  viewMode: ViewMode;
  gameState: GameState | null;
  activeGameSummary: MultiplayerGameSummary | null;
  timer: PhaseTimer | null;
  seatPower: Power | null;
  isGameCreator: boolean;
  hypothetical: boolean;
  postTimerAction: (
    action: 'start' | 'vote' | 'extend' | 'pause' | 'ready',
    body?: Record<string, unknown>,
  ) => void;
  onExpire: () => void;
}

/** Builds the top-bar turn clock props, including multiplayer resolution consensus. */
export function useTurnClockProps({
  viewMode,
  gameState,
  activeGameSummary,
  timer,
  seatPower,
  isGameCreator,
  hypothetical,
  postTimerAction,
  onExpire,
}: UseTurnClockPropsOptions): TopBarTurnClockProps | undefined {
  const consensusInfo = useMemo(() => {
    if (viewMode !== 'multiplayer' || !gameState) return undefined;
    const surrenderedPowers = gameState.surrendered_powers ?? [];
    const requiredPowers = getRequiredPowers({
      isMultiplayer: true,
      participants: activeGameSummary?.participants,
      surrenderedPowers,
      isAdjustmentPhase: gameState.phase === 'Adjustments',
      isRetreatPhase: gameState.phase === 'Retreats',
      builds: gameState.builds ?? null,
      retreats: gameState.retreats ?? null,
      units: gameState.units,
    });
    return getConsensusStatusInfo({
      isMultiplayer: true,
      lobbyStatus: activeGameSummary?.status,
      participants: activeGameSummary?.participants,
      surrenderedPowers,
      requiredPowers,
      finalizedPowers: gameState.finalized_powers,
      isGameCreator,
      gameOver: isGameOver(gameState),
    });
  }, [
    viewMode,
    gameState,
    activeGameSummary?.participants,
    activeGameSummary?.status,
    isGameCreator,
  ]);

  if (viewMode !== 'multiplayer') return undefined;

  const inactiveReason = isGameOver(gameState)
    ? 'Match concluded.'
    : activeGameSummary?.status !== 'active'
      ? 'Turn clock starts once the match is active.'
      : undefined;

  return {
    timer,
    clockMode: gameState?.timer_settings?.mode ?? 'live',
    seatPower,
    isHost: isGameCreator,
    hypothetical,
    consensusInfo,
    inactiveReason,
    onStart: () => postTimerAction('start'),
    onVote: (choice) => postTimerAction('vote', { power: seatPower, choice }),
    onExtend: (active) =>
      postTimerAction('extend', { power: seatPower, active }),
    onPause: (active) => postTimerAction('pause', { power: seatPower, active }),
    onReady: (active) => postTimerAction('ready', { power: seatPower, active }),
    onExpire,
  };
}
