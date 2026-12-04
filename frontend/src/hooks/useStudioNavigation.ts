import { type Dispatch, type SetStateAction, useState } from 'react';
import { apiFetch, readErrorDetail } from '../lib/api';
import { activateMapPack, invalidateMapPack } from '../map/mapPackStore';
import type {
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
} from '../types/diplomacy';
import { initialStudioMapId } from '../utils/gameRoute';
import { writeStoredSoloSandboxId } from '../utils/soloSandboxStorage';
import type { ViewMode } from '../utils/viewMode';

export interface StudioNavigationOptions {
  enabled: boolean;
  setViewMode: Dispatch<SetStateAction<ViewMode>>;
  setActiveGameId: Dispatch<SetStateAction<string>>;
  setActiveGameSummary: Dispatch<SetStateAction<MultiplayerGameSummary | null>>;
  setLockedPower: Dispatch<SetStateAction<Power | null>>;
  setProvinces: Dispatch<SetStateAction<Record<string, ProvinceInfo>>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setSelectedUnitId: Dispatch<SetStateAction<string | null>>;
  setSandboxGameId: Dispatch<SetStateAction<string | null>>;
  setSandboxMode: Dispatch<SetStateAction<boolean>>;
  setShowSimulationOverlay: Dispatch<SetStateAction<boolean>>;
  boardRequestSeq: { current: number };
  applyServerState: (st: GameState) => void;
  confirmIfDirty: (action: string) => Promise<boolean>;
  closeAdminTools: () => void;
  triggerToast: (msg: string) => void;
}

/** Coordinates navigation into Map Creator Studio, live Sandbox Playtest, and Lobby custom-map hosting. */
export function useStudioNavigation({
  enabled,
  setViewMode,
  setActiveGameId,
  setActiveGameSummary,
  setLockedPower,
  setProvinces,
  setLoading,
  setSelectedUnitId,
  setSandboxGameId,
  setSandboxMode,
  setShowSimulationOverlay,
  boardRequestSeq,
  applyServerState,
  confirmIfDirty,
  closeAdminTools,
  triggerToast,
}: StudioNavigationOptions) {
  const [studioMapId, setStudioMapId] = useState<string | null>(
    initialStudioMapId,
  );
  const [playtestReturnMapId, setPlaytestReturnMapId] = useState<string | null>(
    null,
  );
  const [pendingHostMapId, setPendingHostMapId] = useState<string | null>(null);

  const openStudio = async (mapId: string | null = null): Promise<boolean> => {
    if (!enabled) return false;
    if (!(await confirmIfDirty('open the Map Creator Studio'))) return false;
    closeAdminTools();
    setPlaytestReturnMapId(null);
    setStudioMapId(mapId);
    setViewMode('studio');
    return true;
  };

  const handlePlaytestStudioMap = async (mapId: string) => {
    setLoading(true);
    try {
      invalidateMapPack(mapId);
      const res = await apiFetch(
        `/studio/maps/${encodeURIComponent(mapId)}/playtest`,
        { method: 'POST' },
      );
      if (!res.ok) {
        triggerToast(
          await readErrorDetail(res, 'Failed to launch map playtest.'),
        );
        return;
      }
      const data = await res.json();
      await activateMapPack(mapId);
      boardRequestSeq.current++;
      if (data.summary?.is_draft) {
        writeStoredSoloSandboxId(data.state.game_id);
      }
      setActiveGameId(data.state.game_id);
      setActiveGameSummary(data.summary);
      applyServerState(data.state);
      setProvinces(data.provinces);
      setSelectedUnitId(null);
      setLockedPower(null);
      setSandboxGameId(null);
      setSandboxMode(false);
      setShowSimulationOverlay(false);
      setStudioMapId(mapId);
      setPlaytestReturnMapId(mapId);
      setViewMode('sandbox');
      triggerToast(`Playtesting '${mapId}' in live DATC Sandbox.`);
    } catch (err) {
      triggerToast(
        err instanceof Error ? err.message : 'Failed to launch playtest.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleReturnToStudio = () => {
    if (!enabled || !playtestReturnMapId) return;
    setStudioMapId(playtestReturnMapId);
    setPlaytestReturnMapId(null);
    setViewMode('studio');
  };

  const handleHostCustomMap = (mapId: string) => {
    setPlaytestReturnMapId(null);
    setPendingHostMapId(mapId);
    setViewMode('lobby');
  };

  return {
    studioMapId,
    playtestReturnMapId,
    pendingHostMapId,
    clearPendingHostMapId: () => setPendingHostMapId(null),
    openStudio,
    handlePlaytestStudioMap,
    handleReturnToStudio,
    handleHostCustomMap,
  };
}
