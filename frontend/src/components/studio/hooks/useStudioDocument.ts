import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, readErrorDetail } from '../../../lib/api';
import { consumePreloadedStudioLibrary } from '../../../lib/studioPreload';
import { invalidateMapPack } from '../../../map/mapPackStore';
import { buildDraftFromBundle } from '../../../utils/studio/bundleHydrate';
import { analyzeDraftClient } from '../../../utils/studio/clientValidation';
import { createEmptyScratchDraft } from '../../../utils/studio/emptyTemplate';
import type {
  MapValidationReport,
  StudioDraft,
  StudioMapDetailResponse,
  StudioMapListResponse,
} from '../../../utils/studio/studioTypes';
import { persistStudioDraft, validateStudioDraft } from './studioApi';
import { buildStudioPreviewPack } from './studioPreviewPack';
import { useStudioHistory } from './useStudioHistory';
import { useStudioPreviewArt } from './useStudioPreviewArt';
import { useStudioRulesLock } from './useStudioRulesLock';

export interface UseStudioDocumentOptions {
  initialMapId?: string | null;
  initialDraft?: StudioDraft | null;
  previewSkinId?: string | null;
  onMapIdChange?: (mapId: string | null) => void;
  triggerToast?: (msg: string) => void;
}

export function useStudioDocument({
  initialMapId,
  initialDraft,
  previewSkinId,
  onMapIdChange,
  triggerToast,
}: UseStudioDocumentOptions) {
  const {
    draft,
    setDraft,
    commitDraft,
    undo,
    redo,
    canUndo,
    canRedo,
    openDocument,
    dirty,
    setDirty,
    serverReport,
    setServerReport,
    endCoalesce,
    editRef,
    documentRef,
  } = useStudioHistory();
  // A studio opened on an existing map (e.g. "Return to Studio" after a
  // playtest) starts on an empty placeholder draft until that map loads.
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
  // False while the draft is only the placeholder, before a map is made or opened.
  const [hasDocument, setHasDocument] = useState(false);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [library, setLibrary] = useState<StudioMapListResponse>({
    myMaps: [],
    templates: [],
  });
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  /** The saved map the draft is, which the page's `initialMapId` follows. */
  const loadedInitialRef = useRef<string | null>(null);
  /** Counts maps asked for, so a slow load never replaces a later one. */
  const loadRequestRef = useRef(0);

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
        openDocument(forked);
        setDirty(true);
        triggerToast?.(
          `Forked as '${forked.manifest.name}' (${forked.manifest.id}).`,
        );
      },
      [openDocument, setDirty, triggerToast],
    ),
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
    async (mapId: string) => {
      const request = ++loadRequestRef.current;
      setLoadingMap(true);
      try {
        const res = await apiFetch(`/studio/maps/${encodeURIComponent(mapId)}`);
        if (!res.ok) {
          throw new Error(
            await readErrorDetail(res, `Failed to load map '${mapId}'`),
          );
        }
        const saved = buildDraftFromBundle(
          (await res.json()) as StudioMapDetailResponse,
        );
        let message = `Loaded '${saved.manifest.name}'.`;
        let loaded = saved;
        if (saved.geometry.crop) {
          try {
            const { restoreLockedSilhouette } = await import(
              '../../../utils/studio/worldCrop/cropSource'
            );
            loaded = await restoreLockedSilhouette(saved);
          } catch {
            message = `Loaded '${saved.manifest.name}' without its coastline, so its borders can't be redrawn. Open it again to retry.`;
          }
        }
        if (loadRequestRef.current !== request) return;
        openDocument(loaded);
        setHasDocument(true);
        syncBaselineFromDraft(loaded);
        loadedInitialRef.current = mapId;
        onMapIdChange?.(mapId);
        setDirty(false);
        triggerToast?.(message);
      } catch (err) {
        if (loadRequestRef.current !== request) return;
        triggerToast?.(
          err instanceof Error ? err.message : 'Failed to load map pack.',
        );
      } finally {
        if (loadRequestRef.current === request) setLoadingMap(false);
      }
    },
    [
      onMapIdChange,
      openDocument,
      setDirty,
      setLoadingMap,
      syncBaselineFromDraft,
      triggerToast,
    ],
  );

  /** Opens a map that has never been saved, such as one just cropped. */
  const openNewDraft = useCallback(
    (next: StudioDraft) => {
      loadRequestRef.current += 1;
      setLoadingMap(false);
      openDocument(next);
      setHasDocument(true);
      clearBaseline();
      setDirty(true);
      loadedInitialRef.current = null;
      onMapIdChange?.(null);
    },
    [clearBaseline, onMapIdChange, openDocument, setDirty, setLoadingMap],
  );

  useEffect(() => {
    void fetchLibrary();
  }, [fetchLibrary]);

  useEffect(() => {
    if (!initialDraft) return;
    openDocument(initialDraft);
    setHasDocument(true);
    clearBaseline();
    setDirty(true);
    loadedInitialRef.current = null;
    onMapIdChange?.(null);
  }, [clearBaseline, initialDraft, onMapIdChange, openDocument, setDirty]);

  useEffect(() => {
    if (!initialMapId || loadedInitialRef.current === initialMapId) return;
    loadedInitialRef.current = initialMapId;
    void loadMapIntoStudio(initialMapId);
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
      endCoalesce();
      setSaving(true);
      const sentEdit = editRef.current;
      const sentDocument = documentRef.current;
      try {
        const updatedDraft = await persistStudioDraft(target);
        // Another map opened meanwhile is left alone.
        if (documentRef.current === sentDocument) {
          if (editRef.current === sentEdit) {
            setDraft(updatedDraft);
            setDirty(false);
          } else {
            // Keep the newer edits, still unsaved; take only what the save set.
            setDraft((current) => ({
              ...current,
              meta: updatedDraft.meta,
              isNewUnsaved: false,
            }));
          }
          syncBaselineFromDraft(updatedDraft);
          loadedInitialRef.current = updatedDraft.manifest.id;
          onMapIdChange?.(updatedDraft.manifest.id);
        }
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
      endCoalesce,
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
      const sentDocument = documentRef.current;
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
      if (documentRef.current === sentDocument) {
        setDraft((prev) => ({
          ...prev,
          meta: { ...prev.meta, isPublic: true },
        }));
        setServerReport(data.report);
      }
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
    if (!draft.isNewUnsaved) {
      const res = await apiFetch(
        `/studio/maps/${encodeURIComponent(draft.manifest.id)}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        triggerToast?.(await readErrorDetail(res, 'Failed to delete map.'));
        return false;
      }
      invalidateMapPack(draft.manifest.id);
      void fetchLibrary();
      triggerToast?.('Deleted custom map.');
    }
    openDocument(createEmptyScratchDraft());
    setHasDocument(false);
    clearBaseline();
    setDirty(false);
    loadedInitialRef.current = null;
    onMapIdChange?.(null);
    return true;
  }, [
    clearBaseline,
    draft.isNewUnsaved,
    draft.manifest.id,
    fetchLibrary,
    onMapIdChange,
    openDocument,
    refuseWhileLoading,
    setDirty,
    triggerToast,
  ]);

  const clientReport = useMemo(() => analyzeDraftClient(draft), [draft]);
  const previewArt = useStudioPreviewArt(draft, previewSkinId ?? null);
  const liveMapPack = useMemo(
    () =>
      buildStudioPreviewPack(draft, previewArt.appliedSkinId, previewArt.art),
    [draft, previewArt.appliedSkinId, previewArt.art],
  );

  return {
    draft,
    hasDocument,
    commitDraft,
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
    bakingPreviewArt: previewArt.baking,
    initialBakingArt: previewArt.initialBaking,
    fetchLibrary,
    loadMapIntoStudio,
    openNewDraft,
    saveDraft,
    forkAsNewVersion,
    runServerValidation,
    publishMap,
    unpublishMap,
    deleteCurrentMap,
  };
}
