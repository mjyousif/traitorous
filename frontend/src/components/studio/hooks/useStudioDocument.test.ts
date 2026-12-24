// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAegeanDraft } from '../../../test/studioDraftFixtures';
import type { StudioMapDetailResponse } from '../../../utils/studio/studioTypes';
import { useStudioDocument } from './useStudioDocument';

const MAP_ID = 'my_real_map';

function realMapDetail(): StudioMapDetailResponse {
  const base = makeAegeanDraft();
  return {
    manifest: { ...base.manifest, id: MAP_ID, name: 'My Real Map' },
    nodes: base.nodes,
    geometry: base.geometry,
    style: base.style,
    openings: base.openings,
    meta: { ...base.meta, isPublic: false },
  } as StudioMapDetailResponse;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

let fetchMock: ReturnType<typeof vi.fn>;
let releaseMapLoad: () => void;

beforeEach(() => {
  const mapLoad = new Promise<void>((resolve) => {
    releaseMapLoad = resolve;
  });
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === 'POST' && url.endsWith('/studio/maps')) {
      // Saving a new draft echoes it back as a freshly created pack.
      const body = JSON.parse(String(init.body));
      return jsonResponse({ ...body, meta: realMapDetail().meta });
    }
    if (url.endsWith(`/studio/maps/${MAP_ID}`)) {
      await mapLoad;
      return jsonResponse(realMapDetail());
    }
    if (url.endsWith('/studio/maps')) {
      return jsonResponse({ myMaps: [], templates: [] });
    }
    return jsonResponse({});
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function mutatingCalls(): string[] {
  return fetchMock.mock.calls
    .filter(([, init]) => {
      const method = (init as RequestInit | undefined)?.method ?? 'GET';
      return method !== 'GET';
    })
    .map(([input]) => String(input));
}

describe('useStudioDocument initial map load', () => {
  it('reports loading until the map being returned to has loaded', async () => {
    const { result } = renderHook(() =>
      useStudioDocument({ initialMapId: MAP_ID }),
    );
    expect(result.current.loadingMap).toBe(true);
    await act(async () => releaseMapLoad());
    await waitFor(() => expect(result.current.loadingMap).toBe(false));
    expect(result.current.draft.manifest.id).toBe(MAP_ID);
  });

  it('does not save or publish the placeholder draft while loading', async () => {
    const triggerToast = vi.fn();
    const { result } = renderHook(() =>
      useStudioDocument({ initialMapId: MAP_ID, triggerToast }),
    );
    expect(result.current.draft.isNewUnsaved).toBe(true);

    await act(async () => {
      await result.current.publishMap();
      expect(await result.current.saveDraft()).toBeNull();
    });
    expect(mutatingCalls()).toEqual([]);

    await act(async () => releaseMapLoad());
    await waitFor(() => expect(result.current.draft.manifest.id).toBe(MAP_ID));
    await act(async () => {
      await result.current.publishMap();
    });
    expect(mutatingCalls()).toEqual([`/api/studio/maps/${MAP_ID}/publish`]);
  });

  it('starts ready when the studio opens without a map to load', () => {
    const { result } = renderHook(() => useStudioDocument({}));
    expect(result.current.loadingMap).toBe(false);
  });
});

describe('useStudioDocument rules lock & fork', () => {
  it('blocks saving rule edits on a locked map while allowing cosmetic edits and forking to v2', async () => {
    const lockedDetail = realMapDetail();
    lockedDetail.meta.rulesLocked = true;
    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === 'PUT' && url.endsWith(`/studio/maps/${MAP_ID}`)) {
          const body = JSON.parse(String(init.body));
          return jsonResponse({ ...body, meta: lockedDetail.meta });
        }
        if (url.endsWith(`/studio/maps/${MAP_ID}`)) {
          return jsonResponse(lockedDetail);
        }
        if (url.endsWith('/studio/maps')) {
          return jsonResponse({ myMaps: [], templates: [] });
        }
        return jsonResponse({});
      },
    );

    const { result } = renderHook(() =>
      useStudioDocument({ initialMapId: MAP_ID }),
    );
    await waitFor(() => expect(result.current.loadingMap).toBe(false));
    expect(result.current.draft.meta.rulesLocked).toBe(true);
    expect(result.current.rulesChanged).toBe(false);

    // Cosmetic edit stays saveable
    act(() => {
      result.current.commitDraft((prev) => ({
        ...prev,
        manifest: { ...prev.manifest, name: 'My Real Map Remastered' },
      }));
    });
    expect(result.current.rulesChanged).toBe(false);
    await act(async () => {
      expect(await result.current.saveDraft()).not.toBeNull();
    });

    // Rule edit marks rulesChanged and blocks in-place PUT
    act(() => {
      result.current.commitDraft((prev) => ({
        ...prev,
        manifest: {
          ...prev.manifest,
          victoryCenters: prev.manifest.victoryCenters + 1,
        },
      }));
    });
    expect(result.current.rulesChanged).toBe(true);
    const putCountBefore = mutatingCalls().length;
    await act(async () => {
      expect(await result.current.saveDraft()).toBeNull();
    });
    expect(mutatingCalls().length).toBe(putCountBefore);

    // Forking keeps the unsaved rule edit on an unlocked new draft
    const editedVictory = result.current.draft.manifest.victoryCenters;
    act(() => {
      result.current.forkAsNewVersion();
    });
    expect(result.current.draft.manifest.id).toBe(`${MAP_ID}_v2`);
    expect(result.current.draft.manifest.victoryCenters).toBe(editedVictory);
    expect(result.current.draft.isNewUnsaved).toBe(true);
    expect(result.current.draft.meta.rulesLocked).toBe(false);
    expect(result.current.rulesChanged).toBe(false);
  });
});

describe('useStudioDocument coalesced undo', () => {
  afterEach(() => vi.useRealTimers());

  type Doc = ReturnType<typeof useStudioDocument>;
  const rename = (doc: Doc, name: string, key?: string) =>
    doc.commitDraft(
      (prev) => ({ ...prev, manifest: { ...prev.manifest, name } }),
      { coalesceKey: key },
    );

  it('keeps a run of same-key commits as one step', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useStudioDocument({}));
    const original = result.current.draft.manifest.name;

    for (const name of ['A', 'Ab', 'Abc']) {
      act(() => rename(result.current, name, 'map-name'));
      act(() => vi.advanceTimersByTime(600));
    }
    act(() => result.current.undo());
    expect(result.current.draft.manifest.name).toBe(original);
    expect(result.current.canUndo).toBe(false);
  });

  it('starts a new step after a pause, another key, or an undo', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useStudioDocument({}));

    act(() => rename(result.current, 'A', 'map-name'));
    act(() => vi.advanceTimersByTime(1500));
    act(() => rename(result.current, 'B', 'map-name'));
    act(() => rename(result.current, 'C', 'other'));
    act(() => result.current.undo());
    expect(result.current.draft.manifest.name).toBe('B');

    act(() => rename(result.current, 'D', 'map-name'));
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.undo());
    expect(result.current.draft.manifest.name).toBe('B');
    act(() => result.current.undo());
    expect(result.current.draft.manifest.name).toBe('A');
  });
});

describe('useStudioDocument edits made during a save', () => {
  async function startSave() {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === 'POST' && url.endsWith('/studio/maps')) {
          const body = JSON.parse(String(init.body));
          await gate;
          return jsonResponse({ ...body, meta: realMapDetail().meta });
        }
        return jsonResponse({ myMaps: [], templates: [] });
      },
    );
    const { result } = renderHook(() => useStudioDocument({}));
    let saving: Promise<unknown> = Promise.resolve();
    act(() => {
      saving = result.current.saveDraft();
    });
    const finish = () =>
      act(async () => {
        release();
        await saving;
      });
    return { result, finish };
  }

  it('keeps them and leaves the map unsaved', async () => {
    const { result, finish } = await startSave();
    act(() => {
      result.current.commitDraft((prev) => ({
        ...prev,
        manifest: { ...prev.manifest, name: 'Typed meanwhile' },
      }));
    });
    await finish();
    expect(result.current.draft.manifest.name).toBe('Typed meanwhile');
    expect(result.current.draft.isNewUnsaved).toBe(false);
    expect(result.current.dirty).toBe(true);
  });

  it('leaves a map opened meanwhile untouched', async () => {
    const { result, finish } = await startSave();
    act(() => result.current.openNewDraft(makeAegeanDraft('opened')));
    const opened = result.current.draft;
    await finish();
    expect(result.current.draft).toBe(opened);
  });
});

describe('useStudioDocument which map is open', () => {
  const crop = {
    bbox: { minLon: 0, minLat: 0, maxLon: 10, maxLat: 10 },
    resolution: '110m' as const,
    maxVertices: 400,
    layers: [],
  };

  function serveCroppedMap(geoStatus: number) {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/studio-geo/')) {
        const ring = [
          [2, 2],
          [8, 2],
          [8, 8],
          [2, 8],
          [2, 2],
        ];
        const geometry = { type: 'Polygon', coordinates: [ring] };
        const features = url.includes('land')
          ? [{ type: 'Feature', geometry }]
          : [];
        return new Response(
          JSON.stringify({ type: 'FeatureCollection', features }),
          { status: geoStatus },
        );
      }
      if (url.endsWith(`/studio/maps/${MAP_ID}`)) {
        const detail = realMapDetail();
        return jsonResponse({
          ...detail,
          geometry: { ...detail.geometry, crop },
        });
      }
      return jsonResponse({ myMaps: [], templates: [] });
    });
  }

  // The failing case runs first: loaded world data is kept for the session.
  it('still opens a cropped map when the world data does not load', async () => {
    serveCroppedMap(500);
    const triggerToast = vi.fn();
    const { result } = renderHook(() =>
      useStudioDocument({ initialMapId: MAP_ID, triggerToast }),
    );
    await waitFor(() => expect(result.current.loadingMap).toBe(false));
    expect(result.current.draft.manifest.id).toBe(MAP_ID);
    expect(result.current.draft.lockedSilhouette).toBeUndefined();
    expect(triggerToast).toHaveBeenLastCalledWith(
      expect.stringContaining('without its coastline'),
    );
  });

  it('rebuilds the coastline of a saved crop', async () => {
    serveCroppedMap(200);
    const { result } = renderHook(() =>
      useStudioDocument({ initialMapId: MAP_ID }),
    );
    await waitFor(() => expect(result.current.loadingMap).toBe(false));
    expect(result.current.draft.lockedSilhouette?.landPolygons).toHaveLength(1);
    expect(result.current.draft.geometry.crop).toEqual(crop);
  });

  it('points the page at a new map only once it is saved', async () => {
    const onMapIdChange = vi.fn();
    const { result } = renderHook(() => useStudioDocument({ onMapIdChange }));
    expect(result.current.hasDocument).toBe(false);

    act(() => result.current.openNewDraft(makeAegeanDraft('fresh')));
    expect(result.current.hasDocument).toBe(true);
    expect(result.current.dirty).toBe(true);
    expect(onMapIdChange).toHaveBeenLastCalledWith(null);

    await act(async () => {
      await result.current.saveDraft();
    });
    expect(onMapIdChange).toHaveBeenLastCalledWith('fresh');
  });

  it('drops a load that a newer map overtook', async () => {
    const { result } = renderHook(() => useStudioDocument({}));
    let loading: Promise<unknown> = Promise.resolve();
    act(() => {
      loading = result.current.loadMapIntoStudio(MAP_ID);
    });
    act(() => result.current.openNewDraft(makeAegeanDraft('fresh')));
    await act(async () => {
      releaseMapLoad();
      await loading;
    });
    expect(result.current.draft.manifest.id).toBe('fresh');
    expect(result.current.loadingMap).toBe(false);
  });
});
