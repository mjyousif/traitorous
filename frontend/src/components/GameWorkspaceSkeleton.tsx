import { Compass } from 'lucide-react';
import type { CSSProperties } from 'react';
import { DEFAULT_SIDEBAR_WIDTH } from '../utils/sidebarWidth';
import styles from './GameWorkspaceSkeleton.module.css';
import { spinIconClass } from './ui/Spinner';

export interface GameWorkspaceSkeletonProps {
  leftSidebarCollapsed?: boolean;
  rightSidebarCollapsed?: boolean;
  leftSidebarWidth?: number;
  rightSidebarWidth?: number;
}

/**
 * Matches `GameWorkspace`'s `flex: 1` bounding box and sidebar widths so mounting the map
 * pack causes zero layout shift.
 */
export function GameWorkspaceSkeleton({
  leftSidebarCollapsed = false,
  rightSidebarCollapsed = false,
  leftSidebarWidth = DEFAULT_SIDEBAR_WIDTH,
  rightSidebarWidth = DEFAULT_SIDEBAR_WIDTH,
}: GameWorkspaceSkeletonProps) {
  const style = {
    '--left-sidebar-width': `${leftSidebarWidth}px`,
    '--right-sidebar-width': `${rightSidebarWidth}px`,
  } as CSSProperties;

  return (
    <main
      className={styles.skeletonWorkspace}
      style={style}
      data-testid="game-workspace-skeleton"
      aria-busy="true"
    >
      <aside
        className={styles.skeletonSidebar}
        data-side="left"
        data-collapsed={leftSidebarCollapsed ? 'true' : undefined}
        aria-hidden="true"
      />
      <div className={styles.skeletonMapCenter}>
        <Compass className={spinIconClass} size={32} aria-hidden="true" />
        <span className={styles.skeletonLabel}>Loading Map Pack...</span>
      </div>
      <aside
        className={styles.skeletonSidebar}
        data-side="right"
        data-collapsed={rightSidebarCollapsed ? 'true' : undefined}
        aria-hidden="true"
      />
    </main>
  );
}
