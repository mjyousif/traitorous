import { MessagesSquare } from 'lucide-react';
import type React from 'react';
import { usePressBadge } from '../../hooks/usePress';
import { cx } from '../../utils/cx';
import styles from '../ToolsSidebar.module.css';
import chromeStyles from '../ui/SidebarChrome.module.css';
import { PressUnreadBadge, pressBadgeAnchor } from './press/PressUnreadBadge';
import type { ToolsSidebarProps } from './toolsSidebarProps';

export type CollapsedRailProps = Pick<
  ToolsSidebarProps,
  'onToggleCollapse' | 'cameraPosition'
>;

/**
 * The contents of the minimalist desktop rail: the `<aside>` itself stays in `ToolsSidebar`
 * so collapsing and expanding keep one element and width transitions still play.
 */
export const CollapsedRail: React.FC<CollapsedRailProps> = ({
  onToggleCollapse,
  cameraPosition = 'top-left',
}) => {
  const press = usePressBadge();
  const hasLeftCamera =
    cameraPosition === 'top-left' || cameraPosition === 'bottom-left';
  return (
    <>
      {cameraPosition === 'top-left' && (
        <div className={styles.railStripClearance} aria-hidden="true" />
      )}

      {press.enabled && (
        <>
          {cameraPosition !== 'bottom-left' && (
            <div className={chromeStyles.railDivider} />
          )}
          <button
            type="button"
            data-testid="tools-rail-press-btn"
            className={cx(chromeStyles.sidebarRailBtn, pressBadgeAnchor)}
            onClick={onToggleCollapse}
            title="Open Press"
          >
            <MessagesSquare size={15} />
            <PressUnreadBadge />
          </button>
        </>
      )}

      {cameraPosition === 'bottom-left' && (
        <>
          <div className={chromeStyles.railSpacer} aria-hidden="true" />
          <div className={chromeStyles.railDivider} />
          <div className={styles.railStripClearance} aria-hidden="true" />
        </>
      )}

      {!hasLeftCamera && !press.enabled && (
        <div className={chromeStyles.railDivider} />
      )}
    </>
  );
};
