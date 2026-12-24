import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, readErrorDetail } from '../../../lib/api';
import { consumePreloadedStudioLibrary } from '../../../lib/studioPreload';
import { invalidateMapPack } from '../../../map/mapPackStore';
import type { ArtLayerRef } from '../../../types/mapPack';
import {
  clearCachedLockedSilhouette,
  readCachedLockedSilhouette,
  writeCachedLockedSilhouette,
} from '../../../utils/studio/lockedSilhouetteCache';
import {
  analyzeDraftClient,
  syncNodeLayerFromEdges,
} from '../../../utils/studio/planarGraph';
import {
  buildDraftFromBundle,
  createAegeanStarterDraft,
} from '../../../utils/studio/studioTemplates';
import type {
  MapValidationReport,
  StudioDraft,
  StudioMapDetailResponse,
  StudioMapListResponse,
} from '../../../utils/studio/studioTypes';
import {
  persistStudioDraft,
  uploadStudioArt,
  validateStudioDraft,
} from './studioApi';
import { buildStudioPreviewPack } from './studioPreviewPack';
import { useStudioHistory } from './useStudioHistory';
import { useStudioRulesLock } from './useStudioRulesLock';

export interface UseStudioDocumentOptions {
  initialMapId?: string | null;
  onMapIdChange?: (mapId: string | null) => void;
  triggerToast?: (msg: string) => void;
}

export function useStudioDocument({
  initialMapId,
  onMapIdChange,
  triggerToast,
}: UseStudioDocumentOptions) {
  const [draft, setDraft] = useState<StudioDraft>(() =>
    createAegeanStarterDraft(),
  );
  const [inlineSvgs, setInlineSvgs] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  // A studio opened on an existing map (e.g. "Return to Studio" after a
  // playtest) starts on a placeholder starter draft until that map loads.
  // Mutating actions are refused meanwhile so they never save or publish the
  // placeholder as a new map.
  const [loadingMap, setLoadingMapState] = useState(Boolean(initialMapId));
  const loadingMapRef = useRef(Boolean(initialMapId));
  const setLoadingMap = useCallback((value: boolean) => {
    loadingMapRef.current = value;
    setLoadingMapState(value);
  }, []);
  const refuseWhileLoading = useCallback((): boolean => {
    if (!loadingMapRef.current) return false;
    triggerToast?.('Still loading the map. Try again in a moment.');
    return true;
  }, [triggerToast]);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [serverReport, setServerReport] = useState<MapValidationReport | null>(
    null,
  );
  const [library, setLibrary] = useState<StudioMapListResponse>({
    myMaps: [],
    templates: [],
  });
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const loadedInitialRef = useRef<string | null>(null);

  const markMutated = useCallback(() => {
    setDirty(true);
    setServerReport(null);
  }, []);
  const { canUndo, canRedo, pushUndoSnapshot, clearHistory, undo, redo } =
    useStudioHistory(setDraft, markMutated);

  const {
    rulesChanged,
    syncBaselineFromDraft,
    clearBaseline,
    isBlockedByLock,
    forkAsNewVersion,
  } = useStudioRulesLock(
    draft,
    library,
    useCallback(
      (forked: StudioDraft) => {
        if (forked.lockedSilhouette) {
          writeCachedLockedSilhouette(
            forked.manifest.id,
            forked.lockedSilhouette,
          );
        }
        setDraft(forked);
        clearHistory();
        setDirty(true);
        setServerReport(null);
        triggerToast?.(
          `Forked as '${forked.manifest.name}' (${forked.manifest.id}).`,
        );
      },
      [clearHistory, triggerToast],
    ),
  );

  const commitDraft = useCallback(
    (
      updater: (prev: StudioDraft) => StudioDraft,
      options: { recordUndo?: boolean; syncEdges?: boolean } = {},
    ) => {
      const { recordUndo = true, syncEdges = false } = options;
      setDraft((prev) => {
        if (recordUndo) {
          pushUndoSnapshot(prev);
        }
        const next = updater(prev);
        if (syncEdges) {
          return {
            ...next,
            nodes: {
              ...next.nodes,
              provinces: syncNodeLayerFromEdges(
                next.nodes.provinces,
                next.edges,
              ),
            },
          };
        }
        return next;
      });
      setDirty(true);
      setServerReport(null);
    },
    [pushUndoSnapshot],
  );

  const fetchLibrary = useCallback(async () => {
    setLoadingLibrary(true);
    try {
      const preloaded = consumePreloadedStudioLibrary();
      if (preloaded) {
        const data = await preloaded;
        if (data) {
          setLibrary(data);
          return;
        }
      }
      const res = await apiFetch('/studio/maps');
      if (res.ok) {
        setLibrary((await res.json()) as StudioMapListResponse);
      }
    } catch {
      // Ignore transient offline library fetch failures
    } finally {
      setLoadingLibrary(false);
    }
  }, []);

  const loadMapIntoStudio = useCallback(
    async (mapId: string, cloneAsNew = false) => {
      setLoadingMap(true);
      try {
        const res = await apiFetch(`/studio/maps/${encodeURIComponent(mapId)}`);
        if (!res.ok) {
          throw new Error(
            await readErrorDetail(res, `Failed to load map '${mapId}'`),
          );
        }
        const detail = (await res.json()) as StudioMapDetailResponse;
        const cloneId = cloneAsNew
          ? `${detail.manifest.id}_copy_${Math.random().toString(36).slice(2, 5)}`
          : undefined;
        const loaded = buildDraftFromBundle(
          detail,
          cloneId ? { cloneAsId: cloneId } : {},
        );
        if (!cloneAsNew) {
          const cachedSil = readCachedLockedSilhouette(mapId);
          if (cachedSil) {
            loaded.lockedSilhouette = cachedSil;
          }
          loadedInitialRef.current = mapId;
          onMapIdChange?.(mapId);
        }
        setDraft(loaded);
        syncBaselineFromDraft(loaded);
        clearHistory();
        setDirty(cloneAsNew);
        setServerReport(null);
        setInlineSvgs({});
        triggerToast?.(
          cloneAsNew
            ? `Cloned '${detail.manifest.name}' into a new draft.`
            : `Loaded '${detail.manifest.name}'.`,
        );
      } catch (err) {
        triggerToast?.(
          err instanceof Error ? err.message : 'Failed to load map pack.',
        );
      } finally {
        setLoadingMap(false);
      }
    },
    [
      clearHistory,
      onMapIdChange,
      setLoadingMap,
      syncBaselineFromDraft,
      triggerToast,
    ],
  );

  useEffect(() => {
    void fetchLibrary();
  }, [fetchLibrary]);

  useEffect(() => {
    if (!initialMapId || loadedInitialRef.current === initialMapId) return;
    loadedInitialRef.current = initialMapId;
    void loadMapIntoStudio(initialMapId, false);
  }, [initialMapId, loadMapIntoStudio]);

  const saveDraft = useCallback(
    async (overrideDraft?: StudioDraft): Promise<StudioDraft | null> => {
      if (refuseWhileLoading()) return null;
      const target = overrideDraft ?? draft;
      if (isBlockedByLock(target)) {
        triggerToast?.(
          'Node graph or rules changed on a live map. Fork it as a new version to save.',
        );
        return null;
      }
      setSaving(true);
      try {
        const savedDraft = await persistStudioDraft(target);
        const updatedDraft: StudioDraft = target.lockedSilhouette
          ? { ...savedDraft, lockedSilhouette: target.lockedSilhouette }
          : savedDraft;
        if (updatedDraft.lockedSilhouette) {
          writeCachedLockedSilhouette(
            updatedDraft.manifest.id,
            updatedDraft.lockedSilhouette,
          );
        }
        loadedInitialRef.current = updatedDraft.manifest.id;
        onMapIdChange?.(updatedDraft.manifest.id);
        setDraft(updatedDraft);
        syncBaselineFromDraft(updatedDraft);
        setDirty(false);
        void fetchLibrary();
        triggerToast?.(`Saved '${updatedDraft.manifest.name}'.`);
        return updatedDraft;
      } catch (err) {
        triggerToast?.(
          err instanceof Error ? err.message : 'Failed to save draft.',
        );
        return null;
      } finally {
        setSaving(false);
      }
    },
    [
      draft,
      fetchLibrary,
      isBlockedByLock,
      onMapIdChange,
      refuseWhileLoading,
      syncBaselineFromDraft,
      triggerToast,
    ],
  );

  const runServerValidation =
    useCallback(async (): Promise<MapValidationReport | null> => {
      setValidating(true);
      try {
        const report = await validateStudioDraft(draft);
        setServerReport(report);
        return report;
      } catch (err) {
        triggerToast?.(
          err instanceof Error ? err.message : 'Validation failed.',
        );
        return null;
      } finally {
        setValidating(false);
      }
    }, [draft, triggerToast]);

  const publishMap = useCallback(async () => {
    if (refuseWhileLoading()) return;
    setPublishing(true);
    try {
      const ensured = dirty || draft.isNewUnsaved ? await saveDraft() : draft;
      if (!ensured) return;
      const res = await apiFetch(
        `/studio/maps/${encodeURIComponent(ensured.manifest.id)}/publish`,
        { method: 'POST' },
      );
      if (!res.ok) {
        triggerToast?.(await readErrorDetail(res, 'Publish failed.'));
        await runServerValidation();
        return;
      }
      const data = await res.json();
      setDraft((prev) => ({ ...prev, meta: { ...prev.meta, isPublic: true } }));
      setServerReport(data.report);
      invalidateMapPack(ensured.manifest.id);
      void fetchLibrary();
      triggerToast?.(`Published '${ensured.manifest.name}' to the Lobby!`);
    } finally {
      setPublishing(false);
    }
  }, [
    dirty,
    draft,
    fetchLibrary,
    refuseWhileLoading,
    runServerValidation,
    saveDraft,
    triggerToast,
  ]);

  const unpublishMap = useCallback(async () => {
    if (draft.isNewUnsaved || refuseWhileLoading()) return;
    setPublishing(true);
    try {
      const res = await apiFetch(
        `/studio/maps/${encodeURIComponent(draft.manifest.id)}/unpublish`,
        { method: 'POST' },
      );
      if (!res.ok) {
        throw new Error(await readErrorDetail(res, 'Failed to unpublish map.'));
      }
      setDraft((prev) => ({
        ...prev,
        meta: { ...prev.meta, isPublic: false },
      }));
      invalidateMapPack(draft.manifest.id);
      void fetchLibrary();
      triggerToast?.('Map reverted to private draft.');
    } catch (err) {
      triggerToast?.(
        err instanceof Error ? err.message : 'Failed to unpublish.',
      );
    } finally {
      setPublishing(false);
    }
  }, [
    draft.isNewUnsaved,
    draft.manifest.id,
    fetchLibrary,
    refuseWhileLoading,
    triggerToast,
  ]);

  const deleteCurrentMap = useCallback(async (): Promise<boolean> => {
    if (refuseWhileLoading()) return false;
    const clearDocument = () => {
      loadedInitialRef.current = null;
      onMapIdChange?.(null);
      clearBaseline();
      clearHistory();
      setInlineSvgs({});
      setDirty(false);
      setServerReport(null);
    };
    if (draft.isNewUnsaved) {
      clearDocument();
      return true;
    }
    const res = await apiFetch(
      `/studio/maps/${encodeURIComponent(draft.manifest.id)}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      triggerToast?.(await readErrorDetail(res, 'Failed to delete map.'));
      return false;
    }
    clearCachedLockedSilhouette(draft.manifest.id);
    invalidateMapPack(draft.manifest.id);
    void fetchLibrary();
    clearDocument();
    triggerToast?.('Deleted custom map.');
    return true;
  }, [
    clearBaseline,
    clearHistory,
    draft.isNewUnsaved,
    draft.manifest.id,
    fetchLibrary,
    onMapIdChange,
    refuseWhileLoading,
    triggerToast,
  ]);

  const uploadArtFile = useCallback(
    async (
      assetPath: string,
      fileOrSvg: File | { svgText: string; name?: string },
    ): Promise<ArtLayerRef | null> => {
      if (refuseWhileLoading()) return null;
      const ensured = draft.isNewUnsaved ? await saveDraft() : draft;
      if (!ensured) return null;
      try {
        const { ref, inlineSvgText, rawPath } = await uploadStudioArt(
          ensured.manifest.id,
          assetPath,
          fileOrSvg,
        );
        if (inlineSvgText !== null) {
          setInlineSvgs((prev) => ({
            ...prev,
            [ref.asset]: inlineSvgText,
            [rawPath]: inlineSvgText,
          }));
        }
        return ref;
      } catch (err) {
        triggerToast?.(
          err instanceof Error ? err.message : 'Asset upload failed.',
        );
        return null;
      }
    },
    [draft, refuseWhileLoading, saveDraft, triggerToast],
  );

  const clientReport = useMemo(() => analyzeDraftClient(draft), [draft]);
  const liveMapPack = useMemo(
    () => buildStudioPreviewPack(draft, inlineSvgs),
    [draft, inlineSvgs],
  );

  return {
    draft,
    commitDraft,
    pushUndoSnapshot,
    undo,
    redo,
    canUndo,
    canRedo,
    dirty,
    rulesChanged,
    loadingMap,
    saving,
    validating,
    publishing,
    serverReport,
    clientReport,
    library,
    loadingLibrary,
    liveMapPack,
    fetchLibrary,
    loadMapIntoStudio,
    saveDraft,
    forkAsNewVersion,
    runServerValidation,
    publishMap,
    unpublishMap,
    deleteCurrentMap,
    uploadArtFile,
  };
}
