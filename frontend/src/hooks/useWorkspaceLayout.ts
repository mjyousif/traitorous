import { useCallback, useEffect, useRef, useState } from 'react';
import type { SheetSnap } from '../utils/sheetHelpers';
import {
  readSavedSidebarWidths,
  saveSidebarWidths,
} from '../utils/sidebarWidth';
import type { ViewMode } from '../utils/viewMode';

/** Below 1200px (narrow desktop / landscape tablet), start with Tools collapsed for map room. */
export const NARROW_DESKTOP_QUERY = '(max-width: 1199px)';
/** Below 960px (portrait tablet), start with both sidebars collapsed as rails. */
export const TABLET_COLLAPSED_QUERY = '(max-width: 959px)';

function getMediaQuery(query: string): MediaQueryList | null {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return null;
  }
  return window.matchMedia(query);
}

export interface WorkspaceLayoutOptions {
  viewMode: ViewMode;
  activeGameId: string;
  /** From `useCompactLayout()`: true on a phone. */
  isCompact: boolean;
}

/**
 * How the game screen is laid out around the map: the desktop sidebars' rails (defaulting to
 * collapsed on mid-width / tablet viewports so the map stays unobstructed), and on a phone the
 * order sheet's snap and the tools drawer.
 */
export function useWorkspaceLayout({
  viewMode,
  activeGameId,
  isCompact,
}: WorkspaceLayoutOptions) {
  // The desktop sidebars' rails. Phones have no rails: orders live in a sheet and tools in a drawer.
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState<boolean>(
    () => getMediaQuery(NARROW_DESKTOP_QUERY)?.matches ?? false,
  );
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState<boolean>(
    () => getMediaQuery(TABLET_COLLAPSED_QUERY)?.matches ?? false,
  );
  const [leftSidebarWidth, setLeftSidebarWidth] = useState<number>(
    () => readSavedSidebarWidths().left,
  );
  const [rightSidebarWidth, setRightSidebarWidth] = useState<number>(
    () => readSavedSidebarWidths().right,
  );
  // Counts the times the window crossed a breakpoint; nonzero while the sidebars should jump to
  // their new widths instead of animating (#820). The width animation is for a click on a
  // toggle: when a resize folds or opens a rail, the sidebar must be at its final width in the
  // same frame as the map, and a browser that skips frames (a window in the background) would
  // otherwise leave an open panel stuck at the 44px rail width it was animating from.
  const [layoutShift, setLayoutShift] = useState(0);
  const markLayoutShift = useCallback(
    () => setLayoutShift((count) => count + 1),
    [],
  );
  // Entering or leaving the phone layout swaps the sidebars between drawer/sheet and panel/rail,
  // in the same render that `isCompact` changes (React's adjust-state-during-render pattern).
  const [lastCompact, setLastCompact] = useState(isCompact);
  if (lastCompact !== isCompact) {
    setLastCompact(isCompact);
    markLayoutShift();
  }
  // Animations come back once the new widths have been painted. A fresh crossing restarts the
  // wait, so a pending frame from an earlier one can't turn them back on too soon.
  useEffect(() => {
    if (layoutShift === 0) return;
    if (typeof requestAnimationFrame !== 'function') {
      setLayoutShift(0);
      return;
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setLayoutShift(0));
    });
    return () => cancelAnimationFrame(frame);
  }, [layoutShift]);

  useEffect(() => {
    saveSidebarWidths(leftSidebarWidth, rightSidebarWidth);
  }, [leftSidebarWidth, rightSidebarWidth]);

  useEffect(() => {
    const narrowQuery = getMediaQuery(NARROW_DESKTOP_QUERY);
    const tabletQuery = getMediaQuery(TABLET_COLLAPSED_QUERY);
    const listen = (
      query: MediaQueryList | null,
      onChange: () => void,
    ): (() => void) => {
      if (!query) return () => {};
      if (typeof query.addEventListener === 'function') {
        query.addEventListener('change', onChange);
        return () => query.removeEventListener('change', onChange);
      }
      query.addListener(onChange);
      return () => query.removeListener(onChange);
    };
    const offNarrow = listen(narrowQuery, () => {
      if (!narrowQuery) return;
      markLayoutShift();
      setLeftSidebarCollapsed(narrowQuery.matches);
    });
    const offTablet = listen(tabletQuery, () => {
      if (!tabletQuery) return;
      markLayoutShift();
      setRightSidebarCollapsed(tabletQuery.matches);
    });
    return () => {
      offNarrow();
      offTablet();
    };
  }, [markLayoutShift]);
  // The phone order sheet starts lowered, so the map gets as much room as it can.
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('peek');
  const [toolsDrawerOpen, setToolsDrawerOpen] = useState<boolean>(false);
  const toolsToggleRef = useRef<HTMLButtonElement | null>(null);
  // While the map's docked unit bar is up, the sheet drops to its peek so the bar and the
  // provinces to tap stay in view.
  const handleDockedBarChange = useCallback((visible: boolean) => {
    if (visible) setSheetSnap('peek');
  }, []);
  const closeToolsDrawer = useCallback(() => {
    setToolsDrawerOpen(false);
    toolsToggleRef.current?.focus();
  }, []);

  // Every visit to a game starts with the sheet lowered and the drawer shut, and leaving the
  // phone layout (rotating a tablet, widening a window) shuts the drawer too.
  useEffect(() => {
    setSheetSnap('peek');
    setToolsDrawerOpen(false);
  }, [viewMode, activeGameId, isCompact]);

  return {
    leftSidebarCollapsed,
    setLeftSidebarCollapsed,
    rightSidebarCollapsed,
    setRightSidebarCollapsed,
    leftSidebarWidth,
    setLeftSidebarWidth,
    rightSidebarWidth,
    setRightSidebarWidth,
    /** True while the window has just crossed a breakpoint: the sidebars skip their animation. */
    layoutShifting: layoutShift > 0,
    sheetSnap,
    setSheetSnap,
    toolsDrawerOpen,
    setToolsDrawerOpen,
    toolsToggleRef,
    handleDockedBarChange,
    closeToolsDrawer,
  };
}
