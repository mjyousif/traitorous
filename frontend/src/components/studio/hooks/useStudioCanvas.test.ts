// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type React from 'react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parsePolygonPath } from '../../../utils/studio/polygonGenerator';
import { useStudioCanvas } from './useStudioCanvas';
import { useStudioDocument } from './useStudioDocument';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ myMaps: [], templates: [] }), {
          status: 200,
        }),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderStudio(stage: 'nodes' | 'borders') {
  const hook = renderHook(
    () => {
      const doc = useStudioDocument({});
      const canvas = useStudioCanvas({
        draft: doc.draft,
        stage,
        tool: 'select',
        vertexEditMode: true,
        selectedProvinceId: null,
        onSelectProvince: () => {},
        onCommitDraft: doc.commitDraft,
      });
      return { doc, canvas };
    },
    { wrapper: StrictMode },
  );
  // One SVG unit per client pixel.
  const vb = hook.result.current.doc.draft.manifest.viewBox;
  hook.result.current.canvas.svgRef.current = {
    getBoundingClientRect: () => ({
      left: vb.x,
      top: vb.y,
      width: vb.width,
      height: vb.height,
    }),
  } as unknown as SVGSVGElement;
  return hook;
}

const at = (clientX: number, clientY: number) =>
  ({ clientX, clientY }) as React.PointerEvent<SVGSVGElement>;
const press = { stopPropagation: () => {} } as React.PointerEvent;

describe('useStudioCanvas drag undo', () => {
  it('undoes a whole node drag in one step', () => {
    const { result } = renderStudio('nodes');
    const before = result.current.doc.draft;
    const [id, start] = Object.entries(before.nodePositions)[0];

    act(() => result.current.canvas.handleNodePointerDown(id, press));
    act(() => result.current.canvas.handleSvgPointerMove(at(start.x, start.y)));
    expect(result.current.doc.canUndo).toBe(false);

    act(() => result.current.canvas.handleSvgPointerMove(at(300, 310)));
    act(() => result.current.canvas.handleSvgPointerMove(at(320, 330)));
    act(() => result.current.canvas.handleSvgPointerUp());
    expect(result.current.doc.draft.nodePositions[id]).toEqual({
      x: 320,
      y: 330,
    });

    act(() => result.current.doc.undo());
    expect(result.current.doc.draft.nodePositions[id]).toEqual(start);
    expect(result.current.doc.canUndo).toBe(false);
  });

  it('adds no step for a click without movement', () => {
    const { result } = renderStudio('nodes');
    const id = Object.keys(result.current.doc.draft.nodePositions)[0];
    act(() => result.current.canvas.handleNodePointerDown(id, press));
    act(() => result.current.canvas.handleSvgPointerUp());
    expect(result.current.doc.canUndo).toBe(false);
  });

  it('undoes a whole vertex drag in one step', () => {
    const { result } = renderStudio('borders');
    const { geometry } = result.current.doc.draft;
    const origin = parsePolygonPath(
      Object.values(geometry.provinces)[0].path,
    )[0];

    act(() =>
      result.current.canvas.setDrag({
        kind: 'vertex',
        origin,
        current: origin,
      }),
    );
    act(() =>
      result.current.canvas.handleSvgPointerMove(
        at(origin.x + 20, origin.y + 20),
      ),
    );
    act(() =>
      result.current.canvas.handleSvgPointerMove(
        at(origin.x + 40, origin.y + 40),
      ),
    );
    act(() => result.current.canvas.handleSvgPointerUp());
    expect(result.current.doc.draft.geometry).not.toEqual(geometry);

    act(() => result.current.doc.undo());
    expect(result.current.doc.draft.geometry).toEqual(geometry);
    expect(result.current.doc.canUndo).toBe(false);
  });
});
