import { Handshake, LogOut } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type { Power } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { CameraPosition } from '../../utils/displayPrefs';
import type { SheetSnap } from '../../utils/sheetHelpers';
import macroStyles from '../MacroSidebar.module.css';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import chromeStyles from '../ui/SidebarChrome.module.css';
import { SidebarCornerToggle } from '../ui/SidebarCornerToggle';
import {
  DrawCountryList,
  DrawFooter,
  type DrawSectionProps,
  drawPowerName,
} from './DrawSection';
import styles from './DrawSection.module.css';
import powerHeaderStyles from './PowerHeader.module.css';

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
    majority,
    eligiblePowers,
    busy = false,
    error,
    onPropose,
    onAccept,
    onDecline,
  } = draw;

  const [partners, setPartners] = useState<Power[]>([]);
  if (proposal && partners.length > 0) {
    setPartners([]);
  }

  const togglePartner = (power: Power) =>
    setPartners((prev) =>
      prev.includes(power) ? prev.filter((p) => p !== power) : [...prev, power],
    );

  const coalition = seatPower ? [seatPower, ...partners] : partners;
  const held = coalition.reduce((sum, p) => sum + (centers[p] ?? 0), 0);
  const enough = partners.length > 0 && held >= majority;

  const submit = () => {
    onPropose(partners);
    setPartners([]);
  };

  const hasProposal = Boolean(proposal);
  const titleText = hasProposal ? 'Draw proposed' : 'Proposing draw';
  const description = proposal ? (
    <p className={styles.drawHeaderDesc}>
      <strong>{drawPowerName(proposal.proposer)}</strong> has proposed a draw
      with the following powers. Draws count separately from wins in your stats.
    </p>
  ) : (
    <>
      <p className={styles.drawHeaderDesc}>
        Pick the powers to share the draw with. Together you need at least{' '}
        <strong>{majority}</strong> supply centers.
      </p>
      <p
        className={styles.total}
        data-enough={enough ? 'true' : undefined}
        data-testid="draw-total"
      >
        {held} of {majority} centers
      </p>
    </>
  );

  const exitButton = (
    <Button
      variant="ghost"
      className={styles.drawExitBtn}
      data-testid="draw-exit-btn"
      onClick={onClose}
      aria-label="Return to orders"
      title="Return to orders"
    >
      <LogOut size={13} aria-hidden="true" />
    </Button>
  );

  const list = (
    <div className={cx(styles.drawScrollArea, scrollbarStyles.thin)}>
      <DrawCountryList
        seatPower={seatPower}
        proposal={proposal}
        centers={centers}
        eligiblePowers={eligiblePowers}
        partners={partners}
        onTogglePartner={togglePartner}
        error={error}
      />
    </div>
  );

  const footer = (
    <DrawFooter
      seatPower={seatPower}
      proposal={proposal}
      enough={enough}
      busy={busy}
      onSubmit={submit}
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
        <div
          className={cx(powerHeaderStyles.historyLockBar, styles.drawHeaderBar)}
          data-testid="draw-header"
        >
          <div className={powerHeaderStyles.historyLockMainRow}>
            <Handshake
              size={13}
              className={styles.drawHeaderIcon}
              aria-hidden="true"
            />
            <span className={styles.drawHeaderLabel}>{titleText}</span>
            <div className={styles.drawHeaderActions}>{exitButton}</div>
          </div>
          {description}
        </div>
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
