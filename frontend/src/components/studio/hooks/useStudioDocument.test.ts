// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAegeanStarterDraft } from '../../../utils/studio/studioTemplates';
import type { StudioMapDetailResponse } from '../../../utils/studio/studioTypes';
import { useStudioDocument } from './useStudioDocument';

const MAP_ID = 'my_real_map';

function realMapDetail(): StudioMapDetailResponse {
  const base = createAegeanStarterDraft();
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

  it('does not save or publish the placeholder starter draft while loading', async () => {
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
