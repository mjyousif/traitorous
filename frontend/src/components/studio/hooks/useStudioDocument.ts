import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, readErrorDetail } from '../../../lib/api';
import { consumePreloadedStudioLibrary } from '../../../lib/studioPreload';
import { invalidateMapPack } from '../../../map/mapPackStore';
import type { ArtLayerRef } from '../../../types/mapPack';
import {
  analyzeDraftClient,
  syncNodeLayerFromEdges,
} from '../../../utils/studio/planarGraph';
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
import { encodeArtUpload } from './studioArtUpload';
import { buildStudioPreviewPack } from './studioPreviewPack';

const MAX_HISTORY = 40;

export interface UseStudioDocumentOptions {
  initialMapId?: string | null;
  triggerToast?: (msg: string) => void;
}

export function useStudioDocument({
  initialMapId,
  triggerToast,
}: UseStudioDocumentOptions) {
  const [draft, setDraft] = useState<StudioDraft>(() =>
    createAegeanStarterDraft(),
  );
  const [undoStack, setUndoStack] = useState<StudioDraft[]>([]);
  const [redoStack, setRedoStack] = useState<StudioDraft[]>([]);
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

  const commitDraft = useCallback(
    (
      updater: (prev: StudioDraft) => StudioDraft,
      options: { recordUndo?: boolean; syncEdges?: boolean } = {},
    ) => {
      const { recordUndo = true, syncEdges = false } = options;
      setDraft((prev) => {
        if (recordUndo) {
          setUndoStack((stack) => [...stack.slice(-(MAX_HISTORY - 1)), prev]);
          setRedoStack([]);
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
    [],
  );

  const undo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setDraft((current) => {
        setRedoStack((r) => [current, ...r.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      setDirty(true);
      setServerReport(null);
      return stack.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const [next, ...rest] = stack;
      setDraft((current) => {
        setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), current]);
        return next;
      });
      setDirty(true);
      setServerReport(null);
      return rest;
    });
  }, []);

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
        setDraft(
          buildDraftFromBundle(detail, cloneId ? { cloneAsId: cloneId } : {}),
        );
        setUndoStack([]);
        setRedoStack([]);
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
    [setLoadingMap, triggerToast],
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
      setDraft(
        kind === 'blank'
          ? createBlankStarterDraft()
          : createAegeanStarterDraft(),
      );
      setUndoStack([]);
      setRedoStack([]);
      setInlineSvgs({});
      setDirty(true);
      setServerReport(null);
      triggerToast?.(
        kind === 'blank'
          ? 'Started a blank 2-power map.'
          : 'Loaded the Aegean 3-power starter.',
      );
    },
    [triggerToast],
  );

  const saveDraft = useCallback(
    async (overrideDraft?: StudioDraft): Promise<StudioDraft | null> => {
      if (refuseWhileLoading()) return null;
      const target = overrideDraft ?? draft;
      setSaving(true);
      try {
        const syncedNodes = {
          ...target.nodes,
          provinces: syncNodeLayerFromEdges(
            target.nodes.provinces,
            target.edges,
          ),
        };
        const isCreate = target.isNewUnsaved;
        const res = await apiFetch(
          isCreate
            ? '/studio/maps'
            : `/studio/maps/${encodeURIComponent(target.manifest.id)}`,
          {
            method: isCreate ? 'POST' : 'PUT',
            json: {
              manifest: target.manifest,
              nodes: syncedNodes,
              geometry: target.geometry,
              style: target.style,
              openings: target.openings,
            },
          },
        );
        if (!res.ok) {
          throw new Error(await readErrorDetail(res, 'Failed to save draft.'));
        }
        const saved = (await res.json()) as StudioMapDetailResponse;
        const updatedDraft: StudioDraft = {
          ...target,
          manifest: saved.manifest,
          nodes: saved.nodes,
          geometry: saved.geometry,
          style: saved.style,
          openings: saved.openings ?? { openings: [] },
          meta: saved.meta,
          isNewUnsaved: false,
        };
        setDraft(updatedDraft);
        setDirty(false);
        invalidateMapPack(saved.manifest.id);
        void fetchLibrary();
        triggerToast?.(`Saved '${saved.manifest.name}'.`);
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
    [draft, fetchLibrary, refuseWhileLoading, triggerToast],
  );

  const runServerValidation =
    useCallback(async (): Promise<MapValidationReport | null> => {
      setValidating(true);
      try {
        const syncedNodes = {
          ...draft.nodes,
          provinces: syncNodeLayerFromEdges(draft.nodes.provinces, draft.edges),
        };
        const res = await apiFetch('/studio/maps/validate', {
          method: 'POST',
          json: {
            manifest: draft.manifest,
            nodes: syncedNodes,
            geometry: draft.geometry,
            style: draft.style,
            openings: draft.openings,
          },
        });
        if (!res.ok) {
          throw new Error(
            await readErrorDetail(res, 'Validation request failed.'),
          );
        }
        const report = (await res.json()) as MapValidationReport;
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
      const ensured = draft.isNewUnsaved ? await saveDraft() : draft;
      if (!ensured) return null;

      const { contentType, contentBase64, inlineSvgText } =
        await encodeArtUpload(fileOrSvg);

      const res = await apiFetch(
        `/studio/maps/${encodeURIComponent(ensured.manifest.id)}/assets`,
        {
          method: 'POST',
          json: { assetPath, contentType, contentBase64 },
        },
      );
      if (!res.ok) {
        triggerToast?.(await readErrorDetail(res, 'Asset upload failed.'));
        return null;
      }
      const uploaded = (await res.json()) as {
        assetPath: string;
        url: string;
        kind: 'svg' | 'image';
      };
      if (inlineSvgText !== null) {
        setInlineSvgs((prev) => ({
          ...prev,
          [uploaded.url]: inlineSvgText as string,
          [uploaded.assetPath]: inlineSvgText as string,
        }));
      }
      invalidateMapPack(ensured.manifest.id);
      return { kind: uploaded.kind, asset: uploaded.url };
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
    undo,
    redo,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    dirty,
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
    runServerValidation,
    publishMap,
    unpublishMap,
    deleteCurrentMap,
    uploadArtFile,
  };
}
