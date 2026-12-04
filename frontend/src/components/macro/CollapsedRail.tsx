import { AlertTriangle, Clock, Pencil } from 'lucide-react';
import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import type { CameraPosition } from '../../utils/displayPrefs';
import type { OrderProgress } from '../../utils/orderProgress';
import { PowerFlag } from '../ui/PowerFlag';
import chromeStyles from '../ui/SidebarChrome.module.css';
import styles from './CollapsedRail.module.css';

export type CollapsedRailAdminMode = 'direct-edit' | 'turn-clock';

/**
 * The contents of the slim desktop rail: either the admin mode crest and status, or the power's
 * crest, unconfirmed order count, and warning dot. The `<aside>` itself stays in the parent
 * sidebar so collapsing and expanding keep one element and width transitions still play.
 */
export const CollapsedRail: React.FC<{
  activePower: Power;
  progress: OrderProgress;
  onToggleCollapse?: () => void;
  cameraPosition?: CameraPosition;
  adminMode?: CollapsedRailAdminMode;
  stagedChangesCount?: number;
}> = ({
  activePower,
  progress,
  cameraPosition = 'top-left',
  adminMode,
  stagedChangesCount = 0,
}) => {
  const isDirectEdit = adminMode === 'direct-edit';

  const powerMeta = getPowerMeta(activePower);
  const { myActiveFieldUnits, myIssues, scCountByPower, unconfirmedCount } =
    progress;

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
        <>
          <div
            className={styles.railPowerCrest}
            data-testid="rail-power-crest"
            title={`Commanding ${powerMeta.name} (${myActiveFieldUnits.length} Units, ${scCountByPower[activePower]} SC)`}
            style={{ borderColor: powerMeta.color }}
          >
            <PowerFlag power={activePower} width={18} height={12} />
          </div>

          <div
            className={styles.railCounterBadge}
            title={`${unconfirmedCount} unconfirmed orders`}
          >
            {unconfirmedCount > 0 ? (
              <span
                className={styles.railBadgeUnconfirmed}
                data-testid="rail-badge-unconfirmed"
              >
                {unconfirmedCount}
              </span>
            ) : (
              <span
                className={styles.railBadgeClean}
                data-testid="rail-badge-clean"
              >
                ✓
              </span>
            )}
          </div>

          {myIssues.length > 0 && (
            <div
              className={styles.railWarnBadge}
              data-testid="rail-warn-badge"
              title={`${myIssues.length} tactical issues`}
            >
              <AlertTriangle size={14} />
            </div>
          )}
        </>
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
