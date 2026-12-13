import { AlertTriangle, Users } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type {
  GameState,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { CameraPosition } from '../../utils/displayPrefs';
import type { OrderProgress } from '../../utils/orderProgress';
import type { SheetSnap } from '../../utils/sheetHelpers';
import { ParticipantsAdminSection } from '../admin/ParticipantsAdminSection';
import macroStyles from '../MacroSidebar.module.css';
import { useConfirm } from '../modal/ConfirmModal';
import { BottomSheet } from '../ui/BottomSheet';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import chromeStyles from '../ui/SidebarChrome.module.css';
import { SidebarCornerToggle } from '../ui/SidebarCornerToggle';
import adminSidebarStyles from './AdminSidebar.module.css';
import styles from './AdminTurnClockSidebar.module.css';
import { CollapsedRail } from './CollapsedRail';

export interface AdminParticipantsSettings {
  isOpen: boolean;
  onClose?: () => void;
  gameId: string;
  summary: MultiplayerGameSummary;
  onStateUpdated: (newState: GameState) => void;
  onSummaryUpdated?: (summary: MultiplayerGameSummary) => void;
  onToast: (msg: string) => void;
}

export interface AdminParticipantsSidebarProps {
  variant: 'panel' | 'sheet';
  sheetSnap: SheetSnap;
  onSheetSnapChange?: (snap: SheetSnap) => void;
  collapsed: boolean;
  onToggleCollapse?: () => void;
  cameraPosition?: CameraPosition;
  activePower: Power;
  progress: OrderProgress;
  settings: AdminParticipantsSettings;
}

/**
 * Repurposes the right sidebar (or phone bottom sheet) into the Player Management
 * administrator panel when opened from the top bar Administrator menu.
 */
export const AdminParticipantsSidebar: React.FC<
  AdminParticipantsSidebarProps
> = ({
  variant,
  sheetSnap,
  onSheetSnapChange,
  collapsed,
  onToggleCollapse,
  cameraPosition = 'top-left',
  activePower,
  progress,
  settings,
}) => {
  const { gameId, summary, onStateUpdated, onSummaryUpdated, onToast } =
    settings;
  const [actionError, setActionError] = useState<string | null>(null);
  const { confirm, confirmModal } = useConfirm();

  const bodyContent = (
    <div
      className={styles.adminTurnClockSidebarBody}
      data-testid="admin-participants-panel"
    >
      {actionError && (
        <div className={styles.adminErrorBanner}>
          <AlertTriangle size={15} />
          <span>{actionError}</span>
        </div>
      )}
      <ParticipantsAdminSection
        gameId={gameId}
        summary={summary}
        onStateUpdated={onStateUpdated}
        onSummaryUpdated={onSummaryUpdated}
        onToast={onToast}
        onError={setActionError}
        confirm={confirm}
      />
      {confirmModal}
    </div>
  );

  if (variant === 'sheet') {
    return (
      <BottomSheet
        snap={sheetSnap}
        onSnapChange={(snap) => onSheetSnapChange?.(snap)}
        label="Player Management"
        testId="macro-sidebar"
        peek={
          <div
            className={cx(macroStyles.macroSheetPeek, 'admin-sheet-peek')}
            style={{ borderLeftColor: 'var(--admin-panel-stripe)' }}
          >
            <div className={adminSidebarStyles.adminSidebarHeaderRow}>
              <div className={adminSidebarStyles.adminSidebarTitle}>
                <Users
                  size={15}
                  className={adminSidebarStyles.adminSidebarIcon}
                />
                <strong>Player Management</strong>
              </div>
            </div>
          </div>
        }
      >
        <div className={macroStyles.macroSheetBody}>
          <div
            className={cx(
              macroStyles.macroUnitsScrollArea,
              scrollbarStyles.thin,
            )}
          >
            {bodyContent}
          </div>
        </div>
      </BottomSheet>
    );
  }

  if (collapsed) {
    return (
      <aside
        className={cx(chromeStyles.sidebarShell, macroStyles.macroSidebar)}
        data-side="right"
        data-collapsed="true"
        aria-label="Player Management Collapsed"
      >
        {onToggleCollapse &&
          cameraPosition !== 'top-right' &&
          cameraPosition !== 'bottom-right' && (
            <SidebarCornerToggle
              side="right"
              collapsed={true}
              onToggle={onToggleCollapse}
              title="Expand Player Management"
            />
          )}
        <CollapsedRail
          activePower={activePower}
          progress={progress}
          onToggleCollapse={onToggleCollapse}
          cameraPosition={cameraPosition}
          adminMode="turn-clock"
        />
      </aside>
    );
  }

  return (
    <aside
      className={cx(
        chromeStyles.sidebarShell,
        macroStyles.macroSidebar,
        'admin-direct-edit-sidebar',
        'admin-turn-clock-sidebar',
      )}
      data-side="right"
      data-expanded="true"
      data-testid="macro-sidebar"
      aria-label="Player Management"
    >
      {onToggleCollapse &&
        cameraPosition !== 'top-right' &&
        cameraPosition !== 'bottom-right' && (
          <SidebarCornerToggle
            side="right"
            collapsed={false}
            onToggle={onToggleCollapse}
            title="Collapse Right Sidebar"
            ariaLabel="Collapse Right Sidebar"
          />
        )}
      <SidebarBody>
        <div
          className={cx(
            macroStyles.activePowerBanner,
            adminSidebarStyles.adminSidebarBanner,
          )}
          style={{ borderLeft: '4px solid var(--admin-panel-stripe)' }}
        >
          <div className={adminSidebarStyles.adminSidebarHeaderRow}>
            <div className={adminSidebarStyles.adminSidebarTitle}>
              <Users
                size={16}
                className={adminSidebarStyles.adminSidebarIcon}
              />
              <h2 className={adminSidebarStyles.adminSidebarHeading}>
                Player Management
              </h2>
            </div>
          </div>
        </div>

        <div
          className={cx(macroStyles.macroUnitsScrollArea, scrollbarStyles.thin)}
        >
          {bodyContent}
        </div>
      </SidebarBody>
    </aside>
  );
};
