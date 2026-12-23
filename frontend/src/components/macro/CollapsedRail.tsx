import {
  AlertTriangle,
  Clock,
  type LucideIcon,
  Pencil,
  Users,
} from 'lucide-react';
import type React from 'react';
import type { CameraPosition } from '../../utils/displayPrefs';
import type { OrderProgress } from '../../utils/orderProgress';
import chromeStyles from '../ui/SidebarChrome.module.css';
import styles from './CollapsedRail.module.css';

export type CollapsedRailAdminMode =
  'direct-edit' | 'turn-clock' | 'participants';

/** Icon and tooltip for each admin mode; typed so a new mode cannot be left without one. */
const ADMIN_MODE_DISPLAY: Record<
  CollapsedRailAdminMode,
  { icon: LucideIcon; title: string }
> = {
  'direct-edit': { icon: Pencil, title: 'Edit Board' },
  'turn-clock': { icon: Clock, title: 'Turn and Clock Settings' },
  participants: { icon: Users, title: 'Player Management' },
};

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
  const adminDisplay = adminMode ? ADMIN_MODE_DISPLAY[adminMode] : undefined;
  const AdminIcon = adminDisplay?.icon;
  const { myIssues } = progress;

  return (
    <>
      {cameraPosition === 'top-right' && (
        <div className={styles.railStripClearance} aria-hidden="true" />
      )}
      <div className={chromeStyles.railDivider} />

      {adminDisplay && AdminIcon ? (
        <>
          <div
            className={styles.railAdminCrest}
            data-testid="rail-admin-crest"
            title={adminDisplay.title}
          >
            <AdminIcon size={14} />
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
