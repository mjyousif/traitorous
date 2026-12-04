import { AlertTriangle, Clock, Pencil } from 'lucide-react';
import type React from 'react';
import type { CameraPosition } from '../../utils/displayPrefs';
import type { OrderProgress } from '../../utils/orderProgress';
import chromeStyles from '../ui/SidebarChrome.module.css';
import styles from './CollapsedRail.module.css';

export type CollapsedRailAdminMode = 'direct-edit' | 'turn-clock';

/**
 * The contents of the slim desktop rail: either the admin mode crest and status, or the warning
 * dot when tactical issues exist. The `<aside>` itself stays in the parent sidebar so collapsing
 * and expanding keep one element and width transitions still play.
 */
export const CollapsedRail: React.FC<{
  activePower?: string;
  progress: OrderProgress;
  onToggleCollapse?: () => void;
  cameraPosition?: CameraPosition;
  adminMode?: CollapsedRailAdminMode;
  stagedChangesCount?: number;
}> = ({
  progress,
  cameraPosition = 'top-left',
  adminMode,
  stagedChangesCount = 0,
}) => {
  const isDirectEdit = adminMode === 'direct-edit';
  const { myIssues } = progress;

  return (
    <>
      {cameraPosition === 'top-right' && (
        <div className={styles.railStripClearance} aria-hidden="true" />
      )}
      {cameraPosition !== 'bottom-right' && (
        <div className={chromeStyles.railDivider} />
      )}

      {adminMode ? (
        <>
          <div
            className={styles.railAdminCrest}
            data-testid="rail-admin-crest"
            title={isDirectEdit ? 'Edit Board' : 'Turn and Clock Settings'}
          >
            {isDirectEdit ? <Pencil size={14} /> : <Clock size={14} />}
          </div>

          {isDirectEdit && stagedChangesCount > 0 && (
            <div
              className={styles.railCounterBadge}
              title={`${stagedChangesCount} staged board change${stagedChangesCount === 1 ? '' : 's'}`}
            >
              <span
                className={styles.railBadgeStaged}
                data-testid="rail-badge-staged"
              >
                {stagedChangesCount}
              </span>
            </div>
          )}
        </>
      ) : (
        myIssues.length > 0 && (
          <div
            className={styles.railWarnBadge}
            data-testid="rail-warn-badge"
            title={`${myIssues.length} tactical issues`}
          >
            <AlertTriangle size={14} />
          </div>
        )
      )}

      {cameraPosition === 'bottom-right' && (
        <>
          <div className={chromeStyles.railSpacer} aria-hidden="true" />
          <div className={chromeStyles.railDivider} />
          <div className={styles.railStripClearance} aria-hidden="true" />
        </>
      )}
    </>
  );
};
