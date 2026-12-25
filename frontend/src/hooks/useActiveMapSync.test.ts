// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { activateMapPack } from '../map/mapPackStore';
import type { ViewMode } from '../utils/viewMode';
import { useActiveMapSync } from './useActiveMapSync';

vi.mock('../map/mapPackStore', () => ({
  activateMapPack: vi.fn(() => Promise.resolve()),
}));

/** Opens the views one after another, and gives the map that is active at the end. */
function mapAfter(...views: [ViewMode, string | undefined][]) {
  const { rerender } = renderHook(
    ([viewMode, mapId]: [ViewMode, string | undefined]) =>
      useActiveMapSync(viewMode, mapId),
    { initialProps: views[0] },
  );
  for (const view of views.slice(1)) rerender(view);
  return vi.mocked(activateMapPack).mock.lastCall?.[0];
}

describe('useActiveMapSync', () => {
  beforeEach(() => vi.clearAllMocks());

  it("draws a board on its own map, and the lobby on the app's", () => {
    expect(mapAfter(['sandbox', 'ancient_greece'])).toBe('ancient_greece');
    expect(mapAfter(['sandbox', 'ancient_greece'], ['lobby', undefined])).toBe(
      'europe_1901',
    );
  });

  it("keeps the board's map in Display Settings, so its own looks are offered", () => {
    const board: [ViewMode, string] = ['multiplayer', 'ancient_greece'];
    expect(mapAfter(board, ['display', 'ancient_greece'])).toBe(
      'ancient_greece',
    );
    expect(mapAfter(board, ['display', undefined])).toBe('ancient_greece');
  });

  it("offers the default map's looks from the lobby, even after another map's board", () => {
    expect(
      mapAfter(
        ['sandbox', 'ancient_greece'],
        ['lobby', 'ancient_greece'],
        ['display', 'ancient_greece'],
      ),
    ).toBe('europe_1901');
    expect(mapAfter(['display', undefined])).toBe('europe_1901');
  });
});
