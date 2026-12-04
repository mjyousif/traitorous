export const DEFAULT_SIDEBAR_WIDTH = 360;
export const MIN_SIDEBAR_WIDTH = 310;
export const MAX_SIDEBAR_WIDTH = 640;
export const MIN_MAP_WIDTH = 240;
export const SIDEBAR_RAIL_WIDTH = 44;

const STORAGE_KEY = 'traitorous_sidebar_widths';

export interface SidebarWidths {
  left: number;
  right: number;
}

/**
 * Clamp a sidebar width within [MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH] and, when the
 * workspace width is known, ensure the two sidebars leave at least MIN_MAP_WIDTH for the map.
 */
export function clampSidebarWidth(
  width: number,
  workspaceWidth = 0,
  otherOccupiedWidth = 0,
): number {
  const safeWidth = Number.isFinite(width) ? width : DEFAULT_SIDEBAR_WIDTH;
  const maxByWorkspace =
    workspaceWidth > 0
      ? Math.max(
          MIN_SIDEBAR_WIDTH,
          workspaceWidth - otherOccupiedWidth - MIN_MAP_WIDTH,
        )
      : MAX_SIDEBAR_WIDTH;
  const upperBound = Math.min(MAX_SIDEBAR_WIDTH, maxByWorkspace);
  return Math.round(
    Math.min(upperBound, Math.max(MIN_SIDEBAR_WIDTH, safeWidth)),
  );
}

/** Read persisted desktop sidebar widths from localStorage, falling back to defaults. */
export function readSavedSidebarWidths(): SidebarWidths {
  try {
    if (typeof localStorage === 'undefined') {
      return { left: DEFAULT_SIDEBAR_WIDTH, right: DEFAULT_SIDEBAR_WIDTH };
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { left: DEFAULT_SIDEBAR_WIDTH, right: DEFAULT_SIDEBAR_WIDTH };
    }
    const parsed = JSON.parse(raw) as Partial<SidebarWidths> | null;
    return {
      left:
        typeof parsed?.left === 'number'
          ? clampSidebarWidth(parsed.left)
          : DEFAULT_SIDEBAR_WIDTH,
      right:
        typeof parsed?.right === 'number'
          ? clampSidebarWidth(parsed.right)
          : DEFAULT_SIDEBAR_WIDTH,
    };
  } catch {
    return { left: DEFAULT_SIDEBAR_WIDTH, right: DEFAULT_SIDEBAR_WIDTH };
  }
}

/** Persist desktop sidebar widths to localStorage, ignoring storage errors. */
export function saveSidebarWidths(left: number, right: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        left: clampSidebarWidth(left),
        right: clampSidebarWidth(right),
      }),
    );
  } catch {
    // Ignore quota or private-browsing storage errors.
  }
}
