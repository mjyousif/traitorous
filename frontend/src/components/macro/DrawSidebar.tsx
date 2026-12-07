import { Handshake } from 'lucide-react';
import type React from 'react';
import { cx } from '../../utils/cx';
import type { CameraPosition } from '../../utils/displayPrefs';
import type { SheetSnap } from '../../utils/sheetHelpers';
import macroStyles from '../MacroSidebar.module.css';
import { BottomSheet } from '../ui/BottomSheet';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import chromeStyles from '../ui/SidebarChrome.module.css';
import { SidebarCornerToggle } from '../ui/SidebarCornerToggle';
import {
  DrawCountryList,
  DrawDescription,
  DrawFooter,
  type DrawSectionProps,
} from './DrawSection';
import styles from './DrawSection.module.css';
import { SidebarExitButton, SidebarModeHeader } from './SidebarModeHeader';

export interface DrawSidebarProps {
  variant: 'panel' | 'sheet';
  sheetSnap: SheetSnap;
  onSheetSnapChange?: (snap: SheetSnap) => void;
  onToggleCollapse?: () => void;
  cameraPosition?: CameraPosition;
  draw: DrawSectionProps;
  onClose: () => void;
}

/**
 * Repurposes the right sidebar (or phone bottom sheet) into the Draw proposal view when the
 * player clicks the Propose draw button in the power header.
 */
export const DrawSidebar: React.FC<DrawSidebarProps> = ({
  variant,
  sheetSnap,
  onSheetSnapChange,
  onToggleCollapse,
  cameraPosition = 'top-left',
  draw,
  onClose,
}) => {
  const {
    seatPower,
    proposal,
    centers,
    remainingPowers,
    busy = false,
    error,
    onPropose,
    onAccept,
    onDecline,
  } = draw;

  const titleText = proposal ? 'Draw proposed' : 'Proposing draw';
  const description = <DrawDescription proposal={proposal} />;

  const exitButton = (
    <SidebarExitButton
      className={styles.drawExitBtn}
      data-testid="draw-exit-btn"
      onClick={onClose}
      aria-label="Return to orders"
      title="Return to orders"
    />
  );

  const list = (
    <div className={cx(styles.drawScrollArea, scrollbarStyles.thin)}>
      <DrawCountryList
        proposal={proposal}
        centers={centers}
        remainingPowers={remainingPowers}
        error={error}
      />
    </div>
  );

  const footer = (
    <DrawFooter
      seatPower={seatPower}
      proposal={proposal}
      canSubmit={remainingPowers.length >= 2}
      busy={busy}
      onSubmit={onPropose}
      onAccept={onAccept}
      onDecline={onDecline}
    />
  );

  if (variant === 'sheet') {
    return (
      <BottomSheet
        snap={sheetSnap}
        onSnapChange={(snap) => onSheetSnapChange?.(snap)}
        label="Draw"
        testId="macro-sidebar"
        peek={
          <div className={styles.drawSheetPeek} data-testid="draw-header">
            <div className={styles.drawSheetPeekRow}>
              <span className={styles.drawSheetPeekTitle}>
                <Handshake
                  size={14}
                  className={styles.drawHeaderIcon}
                  aria-hidden="true"
                />
                <span>{titleText}</span>
              </span>
              {exitButton}
            </div>
            {description}
          </div>
        }
      >
        {list}
        <div
          className={macroStyles.sidebarFooterActions}
          data-testid="draw-footer-actions"
        >
          {footer}
        </div>
      </BottomSheet>
    );
  }

  return (
    <aside
      className={cx(chromeStyles.sidebarShell, macroStyles.macroSidebar)}
      data-side="right"
      data-expanded="true"
      data-testid="macro-sidebar"
      aria-label="Draw Proposal"
    >
      {onToggleCollapse &&
        cameraPosition !== 'top-right' &&
        cameraPosition !== 'bottom-right' && (
          <SidebarCornerToggle
            side="right"
            collapsed={false}
            onToggle={onToggleCollapse}
          />
        )}
      <SidebarBody>
        <SidebarModeHeader
          className={styles.drawHeaderBar}
          data-testid="draw-header"
          icon={
            <Handshake
              size={13}
              className={styles.drawHeaderIcon}
              aria-hidden="true"
            />
          }
          title={titleText}
          titleClassName={styles.drawHeaderLabel}
          actions={<div className={styles.drawHeaderActions}>{exitButton}</div>}
        >
          {description}
        </SidebarModeHeader>
        {list}
        <div
          className={macroStyles.sidebarFooterActions}
          data-testid="draw-footer-actions"
        >
          {footer}
        </div>
      </SidebarBody>
    </aside>
  );
};
