import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, readErrorDetail } from '../../../lib/api';
import { consumePreloadedStudioLibrary } from '../../../lib/studioPreload';
import { invalidateMapPack } from '../../../map/mapPackStore';
import type { ArtLayerRef } from '../../../types/mapPack';
import { analyzeDraftClient } from '../../../utils/studio/planarGraph';
import {
  buildDraftFromBundle,
  createAegeanStarterDraft,
  createBlankStarterDraft,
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
  triggerToast?: (msg: string) => void;
}

export function useStudioDocument({
  initialMapId,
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
  const [inlineSvgs, setInlineSvgs] = useState<Record<string, string>>({});
  // Set on each raster upload, for the preview's URL only. Never cleared: the
  // browser still holds the old picture after another map is loaded.
  const [uploadVersions, setUploadVersions] = useState<Record<string, number>>(
    {},
  );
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
  const [library, setLibrary] = useState<StudioMapListResponse>({
    myMaps: [],
    templates: [],
  });
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const loadedInitialRef = useRef<string | null>(null);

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
        openDocument(loaded);
        syncBaselineFromDraft(loaded);
        setDirty(cloneAsNew);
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
      openDocument,
      setDirty,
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

  const startTemplate = useCallback(
    (kind: 'blank' | 'aegean') => {
      openDocument(
        kind === 'blank'
          ? createBlankStarterDraft()
          : createAegeanStarterDraft(),
      );
      clearBaseline();
      setInlineSvgs({});
      setDirty(true);
      triggerToast?.(
        kind === 'blank'
          ? 'Started a blank 2-power map.'
          : 'Loaded the Aegean 3-power starter.',
      );
    },
    [clearBaseline, openDocument, setDirty, triggerToast],
  );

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

  const deleteCurrentMap = useCallback(async () => {
    if (refuseWhileLoading()) return;
    if (draft.isNewUnsaved) {
      startTemplate('aegean');
      return;
    }
    const res = await apiFetch(
      `/studio/maps/${encodeURIComponent(draft.manifest.id)}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      triggerToast?.(await readErrorDetail(res, 'Failed to delete map.'));
      return;
    }
    invalidateMapPack(draft.manifest.id);
    void fetchLibrary();
    startTemplate('aegean');
    triggerToast?.('Deleted custom map.');
  }, [
    draft.isNewUnsaved,
    draft.manifest.id,
    fetchLibrary,
    refuseWhileLoading,
    startTemplate,
    triggerToast,
  ]);

  const uploadArtFile = useCallback(
    async (
      assetPath: string,
      fileOrSvg: File | { svgText: string; name?: string },
    ): Promise<ArtLayerRef | null> => {
      if (refuseWhileLoading()) return null;
      const sentDocument = documentRef.current;
      const ensured = draft.isNewUnsaved ? await saveDraft() : draft;
      // Do not put this file on a map opened while the first save ran.
      if (!ensured || documentRef.current !== sentDocument) return null;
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
        } else {
          setUploadVersions((prev) => ({ ...prev, [ref.asset]: Date.now() }));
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
    () => buildStudioPreviewPack(draft, inlineSvgs, uploadVersions),
    [draft, inlineSvgs, uploadVersions],
  );

  return {
    draft,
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
    fetchLibrary,
    loadMapIntoStudio,
    startTemplate,
    saveDraft,
    forkAsNewVersion,
    runServerValidation,
    publishMap,
    unpublishMap,
    deleteCurrentMap,
    uploadArtFile,
  };
}
