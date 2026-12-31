import { type Dispatch, type SetStateAction, useState } from 'react';
import { buildStudioBundlePayload } from '../components/studio/hooks/studioApi';
import { apiFetch, readErrorDetail } from '../lib/api';
import { preloadStudio } from '../lib/studioPreload';
import { activateMapPack, invalidateMapPack } from '../map/mapPackStore';
import type {
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
} from '../types/diplomacy';
import { initialStudioMapId } from '../utils/gameRoute';
import type { StudioDraft } from '../utils/studio/studioTypes';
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
  clearLastHypotheticalBranch?: () => void;
  boardRequestSeq: { current: number };
  applyServerState: (st: GameState) => void;
  confirmIfDirty: (action: string) => Promise<boolean>;
  closeAdminTools: () => void;
  /** Opens the new game page on a map (`useSearchAndProfile`). */
  openNewGame: (mapId: string | null) => Promise<boolean>;
  triggerToast: (msg: string) => void;
}

/** Coordinates navigation into Map Creator Studio, live Sandbox Playtest, and hosting a game on a custom map. */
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
  clearLastHypotheticalBranch,
  boardRequestSeq,
  applyServerState,
  confirmIfDirty,
  closeAdminTools,
  openNewGame,
  triggerToast,
}: StudioNavigationOptions) {
  const [studioMapId, setStudioMapId] = useState<string | null>(
    initialStudioMapId,
  );
  const [playtestReturnMapId, setPlaytestReturnMapId] = useState<string | null>(
    null,
  );
  const [playtestReturnDraft, setPlaytestReturnDraft] =
    useState<StudioDraft | null>(null);
  const [restoredDraft, setRestoredDraft] = useState<StudioDraft | null>(null);

  const openStudio = async (mapId: string | null = null): Promise<boolean> => {
    if (!enabled) return false;
    if (!(await confirmIfDirty('open the Map Creator Studio'))) return false;
    preloadStudio();
    closeAdminTools();
    setPlaytestReturnMapId(null);
    setPlaytestReturnDraft(null);
    setRestoredDraft(null);
    setStudioMapId(mapId);
    setViewMode('studio');
    return true;
  };

  const applyPlaytestBootstrap = async (
    data: {
      state: GameState;
      summary: MultiplayerGameSummary;
      provinces: Record<string, ProvinceInfo>;
    },
    mapId: string,
    label: string,
  ) => {
    await activateMapPack(mapId);
    boardRequestSeq.current++;
    setActiveGameId(data.state.game_id);
    setActiveGameSummary(data.summary);
    applyServerState(data.state);
    setProvinces(data.provinces);
    setSelectedUnitId(null);
    setLockedPower(null);
    setSandboxGameId(null);
    setSandboxMode(false);
    setShowSimulationOverlay(false);
    clearLastHypotheticalBranch?.();
    setViewMode('sandbox');
    triggerToast(`Playtesting '${label}' in live DATC Sandbox.`);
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
      setStudioMapId(mapId);
      setPlaytestReturnMapId(mapId);
      setPlaytestReturnDraft(null);
      setRestoredDraft(null);
      await applyPlaytestBootstrap(data, mapId, mapId);
    } catch (err) {
      triggerToast(
        err instanceof Error ? err.message : 'Failed to launch playtest.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePlaytestStudioDraft = async (draft: StudioDraft) => {
    setLoading(true);
    try {
      const res = await apiFetch('/studio/maps/playtest', {
        method: 'POST',
        json: buildStudioBundlePayload(draft),
      });
      if (!res.ok) {
        triggerToast(
          await readErrorDetail(res, 'Failed to launch map playtest.'),
        );
        return;
      }
      const data = await res.json();
      const ephemeralMapId = String(data.state.map_id);
      invalidateMapPack(ephemeralMapId);
      setPlaytestReturnMapId(null);
      setPlaytestReturnDraft(draft);
      setRestoredDraft(null);
      await applyPlaytestBootstrap(data, ephemeralMapId, draft.manifest.name);
    } catch (err) {
      triggerToast(
        err instanceof Error ? err.message : 'Failed to launch playtest.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleReturnToStudio = () => {
    if (!enabled) return;
    if (playtestReturnDraft) {
      setRestoredDraft(playtestReturnDraft);
      setPlaytestReturnDraft(null);
      setPlaytestReturnMapId(null);
      setStudioMapId(null);
      setViewMode('studio');
      return;
    }
    if (!playtestReturnMapId) return;
    setStudioMapId(playtestReturnMapId);
    setPlaytestReturnMapId(null);
    setViewMode('studio');
  };

  const handleHostCustomMap = (mapId: string) => {
    setPlaytestReturnMapId(null);
    setPlaytestReturnDraft(null);
    setRestoredDraft(null);
    void openNewGame(mapId);
  };

  return {
    studioMapId,
    setStudioMapId,
    playtestReturnMapId:
      playtestReturnMapId ??
      (playtestReturnDraft ? playtestReturnDraft.manifest.id : null),
    restoredDraft,
    openStudio,
    handlePlaytestStudioMap,
    handlePlaytestStudioDraft,
    handleReturnToStudio,
    handleHostCustomMap,
  };
}
