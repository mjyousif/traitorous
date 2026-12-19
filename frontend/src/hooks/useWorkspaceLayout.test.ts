// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NARROW_DESKTOP_QUERY,
  TABLET_COLLAPSED_QUERY,
  useWorkspaceLayout,
  type WorkspaceLayoutOptions,
} from './useWorkspaceLayout';

const GAME: WorkspaceLayoutOptions = {
  viewMode: 'sandbox',
  activeGameId: 'saved_1',
  isCompact: true,
};

function renderLayout(initial: WorkspaceLayoutOptions = GAME) {
  return renderHook(
    (props: WorkspaceLayoutOptions) => useWorkspaceLayout(props),
    {
      initialProps: initial,
    },
  );
}

describe('useWorkspaceLayout: desktop rails', () => {
  beforeEach(() => {
    stubViewportQueries({
      [NARROW_DESKTOP_QUERY]: false,
      [TABLET_COLLAPSED_QUERY]: false,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts with both sidebars open', () => {
    const { result } = renderLayout();
    expect(result.current.leftSidebarCollapsed).toBe(false);
    expect(result.current.rightSidebarCollapsed).toBe(false);
  });

  it('collapses each rail on its own', () => {
    const { result } = renderLayout();
    act(() => result.current.setLeftSidebarCollapsed((prev) => !prev));
    expect(result.current.leftSidebarCollapsed).toBe(true);
    expect(result.current.rightSidebarCollapsed).toBe(false);
    act(() => result.current.setRightSidebarCollapsed((prev) => !prev));
    expect(result.current.rightSidebarCollapsed).toBe(true);
  });

  it('keeps the rails as they were across games', () => {
    const { result, rerender } = renderLayout({ ...GAME, isCompact: false });
    act(() => result.current.setLeftSidebarCollapsed(true));
    rerender({ ...GAME, isCompact: false, activeGameId: 'game_2' });
    expect(result.current.leftSidebarCollapsed).toBe(true);
  });
});

describe('useWorkspaceLayout: phone sheet and drawer', () => {
  it('starts with the sheet lowered and the drawer shut', () => {
    const { result } = renderLayout();
    expect(result.current.sheetSnap).toBe('peek');
    expect(result.current.toolsDrawerOpen).toBe(false);
  });

  it('paints its first frame with the sheet lowered, before any effect runs', () => {
    const firstSnaps: string[] = [];
    renderHook(() => {
      const layout = useWorkspaceLayout(GAME);
      firstSnaps.push(layout.sheetSnap);
      return layout;
    });
    expect(firstSnaps[0]).toBe('peek');
  });

  it('drops the sheet to its peek when the docked unit bar shows', () => {
    const { result } = renderLayout();
    act(() => result.current.setSheetSnap('full'));
    act(() => result.current.handleDockedBarChange(false));
    expect(result.current.sheetSnap).toBe('full');
    act(() => result.current.handleDockedBarChange(true));
    expect(result.current.sheetSnap).toBe('peek');
  });

  it('closes the drawer and hands focus back to its toggle', () => {
    const { result } = renderLayout();
    const toggle = document.createElement('button');
    document.body.append(toggle);
    result.current.toolsToggleRef.current = toggle;

    act(() => result.current.setToolsDrawerOpen(true));
    expect(result.current.toolsDrawerOpen).toBe(true);
    act(() => result.current.closeToolsDrawer());
    expect(result.current.toolsDrawerOpen).toBe(false);
    expect(document.activeElement).toBe(toggle);
    toggle.remove();
  });

  it('closes the drawer without a toggle to focus', () => {
    const { result } = renderLayout();
    act(() => result.current.setToolsDrawerOpen(true));
    act(() => result.current.closeToolsDrawer());
    expect(result.current.toolsDrawerOpen).toBe(false);
  });

  it('keeps its handlers stable across renders', () => {
    const { result, rerender } = renderLayout();
    const { handleDockedBarChange, closeToolsDrawer } = result.current;
    rerender({ ...GAME, activeGameId: 'game_2' });
    expect(result.current.handleDockedBarChange).toBe(handleDockedBarChange);
    expect(result.current.closeToolsDrawer).toBe(closeToolsDrawer);
  });

  it.each<[string, Partial<WorkspaceLayoutOptions>]>([
    ['the view changes', { viewMode: 'multiplayer' }],
    ['the game changes', { activeGameId: 'game_2' }],
    ['the layout changes', { isCompact: false }],
  ])('lowers the sheet and shuts the drawer when %s', (_label, change) => {
    const { result, rerender } = renderLayout();
    act(() => {
      result.current.setSheetSnap('full');
      result.current.setToolsDrawerOpen(true);
    });
    rerender({ ...GAME, ...change });
    expect(result.current.sheetSnap).toBe('peek');
    expect(result.current.toolsDrawerOpen).toBe(false);
  });

  it('leaves the sheet and drawer alone on a render with nothing changed', () => {
    const { result, rerender } = renderLayout();
    act(() => {
      result.current.setSheetSnap('full');
      result.current.setToolsDrawerOpen(true);
    });
    rerender({ ...GAME });
    expect(result.current.sheetSnap).toBe('full');
    expect(result.current.toolsDrawerOpen).toBe(true);
  });
});

function stubViewportQueries(initial: Record<string, boolean>) {
  const listeners = new Map<string, Set<() => void>>();
  const state = { ...initial };
  const queries = new Map<string, MediaQueryList>();

  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => {
      let entry = queries.get(query);
      if (!entry) {
        const set = new Set<() => void>();
        listeners.set(query, set);
        entry = {
          get matches() {
            return Boolean(state[query]);
          },
          media: query,
          onchange: null,
          addEventListener: (_: string, cb: () => void) => set.add(cb),
          removeEventListener: (_: string, cb: () => void) => set.delete(cb),
          addListener: (cb: () => void) => set.add(cb),
          removeListener: (cb: () => void) => set.delete(cb),
          dispatchEvent: () => true,
        } as unknown as MediaQueryList;
        queries.set(query, entry);
      }
      return entry;
    }),
  );

  return {
    setMatch(query: string, matches: boolean) {
      state[query] = matches;
      for (const cb of listeners.get(query) ?? []) cb();
    },
    listenerCount(query: string) {
      return listeners.get(query)?.size ?? 0;
    },
  };
}

describe('useWorkspaceLayout: tablet and narrow-desktop viewports', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts with both sidebars open at wide desktop (>= 1200px)', () => {
    stubViewportQueries({
      [NARROW_DESKTOP_QUERY]: false,
      [TABLET_COLLAPSED_QUERY]: false,
    });
    const { result } = renderLayout({ ...GAME, isCompact: false });
    expect(result.current.leftSidebarCollapsed).toBe(false);
    expect(result.current.rightSidebarCollapsed).toBe(false);
  });

  it('collapses the left sidebar on 960px-1199px viewports', () => {
    stubViewportQueries({
      [NARROW_DESKTOP_QUERY]: true,
      [TABLET_COLLAPSED_QUERY]: false,
    });
    const { result } = renderLayout({ ...GAME, isCompact: false });
    expect(result.current.leftSidebarCollapsed).toBe(true);
    expect(result.current.rightSidebarCollapsed).toBe(false);
  });

  it('collapses both sidebars below 960px and updates when crossing breakpoints', () => {
    const media = stubViewportQueries({
      [NARROW_DESKTOP_QUERY]: true,
      [TABLET_COLLAPSED_QUERY]: true,
    });
    const { result, unmount } = renderLayout({ ...GAME, isCompact: false });
    expect(result.current.leftSidebarCollapsed).toBe(true);
    expect(result.current.rightSidebarCollapsed).toBe(true);

    act(() => media.setMatch(TABLET_COLLAPSED_QUERY, false));
    expect(result.current.leftSidebarCollapsed).toBe(true);
    expect(result.current.rightSidebarCollapsed).toBe(false);

    act(() => media.setMatch(NARROW_DESKTOP_QUERY, false));
    expect(result.current.leftSidebarCollapsed).toBe(false);
    expect(result.current.rightSidebarCollapsed).toBe(false);

    unmount();
    expect(media.listenerCount(NARROW_DESKTOP_QUERY)).toBe(0);
    expect(media.listenerCount(TABLET_COLLAPSED_QUERY)).toBe(0);
  });

  // #820: widened from a phone, the panels used to animate out from the 44px rail, and a
  // browser that skipped those frames left them stuck at 44px with their controls clipped.
  describe('crossing a breakpoint', () => {
    let frames: FrameRequestCallback[];
    const runFrame = () => {
      const due = frames;
      frames = [];
      for (const cb of due) cb(0);
    };

    beforeEach(() => {
      frames = [];
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        frames.push(cb);
        return frames.length;
      });
      vi.stubGlobal('cancelAnimationFrame', () => {
        frames = [];
      });
    });

    it('skips the sidebar animation until the new widths are painted', () => {
      const media = stubViewportQueries({
        [NARROW_DESKTOP_QUERY]: true,
        [TABLET_COLLAPSED_QUERY]: true,
      });
      const { result } = renderLayout({ ...GAME, isCompact: false });
      expect(result.current.layoutShifting).toBe(false);

      act(() => media.setMatch(TABLET_COLLAPSED_QUERY, false));
      expect(result.current.rightSidebarCollapsed).toBe(false);
      expect(result.current.layoutShifting).toBe(true);

      act(runFrame);
      expect(result.current.layoutShifting).toBe(true);
      act(runFrame);
      expect(result.current.layoutShifting).toBe(false);
    });

    it('skips it when the phone layout starts or ends, in that same render', () => {
      stubViewportQueries({
        [NARROW_DESKTOP_QUERY]: false,
        [TABLET_COLLAPSED_QUERY]: false,
      });
      const { result, rerender } = renderLayout({ ...GAME, isCompact: true });
      expect(result.current.layoutShifting).toBe(false);

      rerender({ ...GAME, isCompact: false });
      expect(result.current.layoutShifting).toBe(true);
      act(runFrame);
      act(runFrame);
      expect(result.current.layoutShifting).toBe(false);
    });

    it('waits again from the start when a second breakpoint follows the first', () => {
      const media = stubViewportQueries({
        [NARROW_DESKTOP_QUERY]: true,
        [TABLET_COLLAPSED_QUERY]: true,
      });
      const { result } = renderLayout({ ...GAME, isCompact: false });

      act(() => media.setMatch(TABLET_COLLAPSED_QUERY, false));
      act(runFrame);
      act(() => media.setMatch(NARROW_DESKTOP_QUERY, false));
      act(runFrame);
      expect(result.current.layoutShifting).toBe(true);
      act(runFrame);
      expect(result.current.layoutShifting).toBe(false);
    });

    it('leaves the animation on for a click on a toggle', () => {
      stubViewportQueries({
        [NARROW_DESKTOP_QUERY]: false,
        [TABLET_COLLAPSED_QUERY]: false,
      });
      const { result } = renderLayout({ ...GAME, isCompact: false });
      act(() => result.current.setRightSidebarCollapsed(true));
      expect(result.current.layoutShifting).toBe(false);
    });
  });
});
