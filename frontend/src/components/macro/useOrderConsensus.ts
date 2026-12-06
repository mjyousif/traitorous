import { useMemo } from 'react';
import type { GameParticipant, Power, Unit } from '../../types/diplomacy';
import {
  type ConsensusStatusInfo,
  getConsensusStatusInfo,
} from '../../utils/orderHelpers';
import { getRequiredPowers } from '../../utils/orderProgress';

export interface UseOrderConsensusParams {
  isMultiplayer: boolean;
  lobbyStatus?: string;
  participants?: Record<string, GameParticipant>;
  surrenderedPowers: Power[];
  finalizedPowers: Power[];
  isGameCreator: boolean;
  gameOver: boolean;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  builds: Record<Power, { count: number; homes: string[] }> | null;
  retreats: Record<Power, Record<string, string[]>> | null;
  units: Unit[];
}

/** Computes required powers and multiplayer consensus status for MacroSidebar. */
export function useOrderConsensus({
  isMultiplayer,
  lobbyStatus,
  participants,
  surrenderedPowers,
  finalizedPowers,
  isGameCreator,
  gameOver,
  isAdjustmentPhase,
  isRetreatPhase,
  builds,
  retreats,
  units,
}: UseOrderConsensusParams): ConsensusStatusInfo {
  const requiredPowers = useMemo(
    () =>
      getRequiredPowers({
        isMultiplayer,
        participants,
        surrenderedPowers,
        isAdjustmentPhase,
        isRetreatPhase,
        builds,
        retreats,
        units,
      }),
    [
      isMultiplayer,
      participants,
      surrenderedPowers,
      isAdjustmentPhase,
      isRetreatPhase,
      builds,
      retreats,
      units,
    ],
  );

  return useMemo(
    () =>
      getConsensusStatusInfo({
        isMultiplayer,
        lobbyStatus,
        participants,
        surrenderedPowers,
        requiredPowers,
        finalizedPowers,
        isGameCreator,
        gameOver,
      }),
    [
      isMultiplayer,
      lobbyStatus,
      participants,
      surrenderedPowers,
      requiredPowers,
      finalizedPowers,
      isGameCreator,
      gameOver,
    ],
  );
}
