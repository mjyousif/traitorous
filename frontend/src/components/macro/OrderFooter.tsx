import {
  AlertTriangle,
  Clock,
  Eraser,
  Flag,
  Lock,
  Play,
  Unlock,
  Users,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { OrderPendingState } from '../../hooks/useMatchActions';
import type { PowerMeta } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { ConsensusStatusInfo } from '../../utils/orderHelpers';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import styles from './OrderFooter.module.css';

/**
 * "Clear All": resets every order of the power to its phase default. The first click only asks:
 * the button's spot splits into Yes (clears) and Cancel, and either one, or Escape, puts the
 * button back. The question never times out. `MacroSidebar` keys this by the phase, so an open
 * question does not carry into the next turn.
 */
export const ClearAllButton: React.FC<{
  onClearAllOrders: () => void;
  compact?: boolean;
  clearing?: boolean;
  confirming?: boolean;
  onConfirmingChange?: (confirming: boolean) => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
}> = ({
  onClearAllOrders,
  compact = false,
  clearing = false,
  confirming: controlledConfirming,
  onConfirmingChange,
  buttonRef,
}) => {
  const [internalConfirming, setInternalConfirming] = useState(false);
  const confirming = controlledConfirming ?? internalConfirming;
  const cancelRef = useRef<HTMLButtonElement>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  // Focus follows the swap only when the player was using these buttons, so a rerender never
  // pulls focus away from somewhere else.
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (confirming ? cancelRef : clearRef).current?.focus();
  }, [confirming]);

  const swap = (next: boolean) => {
    moveFocus.current = true;
    if (controlledConfirming === undefined) setInternalConfirming(next);
    onConfirmingChange?.(next);
  };

  if (!confirming) {
    return (
      <button
        ref={(el) => {
          clearRef.current = el;
          if (typeof buttonRef === 'function') buttonRef(el);
          else if (buttonRef) buttonRef.current = el;
        }}
        type="button"
        className={cx(styles.quickActionBtn, styles.clearAllBtn)}
        data-testid="btn-clear-all"
        data-compact={compact ? 'true' : undefined}
        aria-label={clearing ? 'Clearing orders' : 'Clear all orders'}
        title="Clear all orders and return every unit to its default"
        disabled={clearing}
        onClick={() => swap(true)}
      >
        {clearing ? (
          <Spinner size={compact ? 13 : 14} />
        ) : (
          <Eraser size={compact ? 13 : 14} aria-hidden="true" />
        )}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Clear all orders?"
      className={styles.clearAllConfirm}
      data-testid="clear-all-confirm"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        swap(false);
      }}
    >
      <div className={styles.clearAllChoices}>
        <button
          type="button"
          className={cx(styles.quickActionBtn, styles.clearAllBtn)}
          data-testid="btn-clear-all-confirm"
          title="Yes, clear all orders"
          onClick={() => {
            swap(false);
            onClearAllOrders();
          }}
        >
          <Eraser size={12} aria-hidden="true" /> Clear All
        </button>
        <button
          ref={cancelRef}
          type="button"
          className={styles.quickActionBtn}
          data-testid="btn-clear-all-cancel"
          title="Keep the orders"
          onClick={() => swap(false)}
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

/** Multiplayer resolution / consensus progress card. */
export const MultiplayerConsensusCard: React.FC<{
  consensusInfo: ConsensusStatusInfo;
}> = ({ consensusInfo }) => (
  <div
    className={styles.mpResolutionControls}
    data-testid="mp-resolution-controls"
  >
    <div
      className={styles.mpConsensusStatusCard}
      data-testid="mp-consensus-status-card"
      data-waiting={consensusInfo.isWaitingForPlayers ? 'true' : undefined}
    >
      <div className={styles.mpConsensusHeader}>
        {consensusInfo.isWaitingForPlayers ? (
          <Users size={14} className={styles.consensusIcon} />
        ) : (
          <Clock size={13} className={styles.consensusIcon} />
        )}
        <span data-testid="consensus-title">{consensusInfo.title}</span>
      </div>
      <div className={styles.mpConsensusDesc} data-testid="mp-consensus-desc">
        {consensusInfo.description}
      </div>
    </div>
  </div>
);

interface OrderFooterProps {
  powerMeta: PowerMeta;
  isFinalized: boolean;
  /** A surrendered power is in Civil Disorder: finalizing and unlocking are off. */
  isSurrendered?: boolean;
  blockingIssueCount: number;
  unconfirmedCount: number;
  isMultiplayer: boolean;
  gameOver: boolean;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  consensusInfo: ConsensusStatusInfo;
  /** Desktop renders the consensus card right after Finalize; phone sheet moves it into the body. */
  showConsensusCard?: boolean;
  /** Phone sheet peek uses shorter button labels to fit on one row. */
  compactLabels?: boolean;
  orderPending?: OrderPendingState;
  onFinalizeClick: () => void;
  onUnfinalizeClick: () => void;
  onAdjudicateTurn: () => void;
}

/**
 * Finalize or unlock, then Resolve (solo) or the multiplayer consensus card. A fragment, because
 * the sheet's CSS styles these buttons as direct children of its controls row.
 */
export const OrderFooter: React.FC<OrderFooterProps> = ({
  powerMeta,
  isFinalized,
  isSurrendered = false,
  blockingIssueCount,
  unconfirmedCount: _unconfirmedCount,
  isMultiplayer,
  gameOver,
  isAdjustmentPhase,
  isRetreatPhase,
  consensusInfo: _consensusInfo,
  showConsensusCard: _showConsensusCard = true,
  compactLabels = false,
  orderPending,
  onFinalizeClick,
  onUnfinalizeClick,
  onAdjudicateTurn,
}) => {
  const finalizing = Boolean(orderPending?.finalizing);
  const adjudicating = Boolean(orderPending?.adjudicating);
  const warningText = compactLabels
    ? `Finalize (${blockingIssueCount} Warning${blockingIssueCount > 1 ? 's' : ''})`
    : `Finalize ${powerMeta.shortName} (${blockingIssueCount} Warning${blockingIssueCount > 1 ? 's' : ''})`;
  const finalizeText = compactLabels
    ? 'Finalize Orders'
    : `Finalize ${powerMeta.shortName} Orders`;
  const surrenderedText = compactLabels
    ? 'Civil Disorder'
    : 'Units in Civil Disorder';
  const unfinalizeText = 'Orders Finalized';
  const resolveText = gameOver
    ? 'Game Over'
    : adjudicating
      ? compactLabels
        ? 'Resolving…'
        : 'Resolving Phase…'
      : compactLabels
        ? 'Resolve'
        : isAdjustmentPhase
          ? 'Resolve Adjustments & Advance'
          : isRetreatPhase
            ? 'Resolve Retreats & Advance'
            : 'Resolve Phase';

  return (
    <>
      {!isFinalized ? (
        <Button
          variant={
            isSurrendered
              ? 'neutral'
              : blockingIssueCount > 0
                ? 'caution'
                : 'confirm'
          }
          size="footer"
          data-testid="btn-finalize-orders"
          disabled={isSurrendered || finalizing}
          data-warning={blockingIssueCount > 0 ? 'true' : undefined}
          onClick={onFinalizeClick}
        >
          {finalizing ? (
            <>
              <Spinner size={15} />
              <span>Finalizing…</span>
            </>
          ) : isSurrendered ? (
            // The seat surrendered: its units hold in Civil Disorder, so there is nothing to finalize.
            <>
              <Flag size={15} />
              <span>{surrenderedText}</span>
            </>
          ) : blockingIssueCount > 0 ? (
            <>
              <AlertTriangle size={15} />
              <span>{warningText}</span>
            </>
          ) : (
            <>
              <Lock size={15} />
              <span>{finalizeText}</span>
            </>
          )}
        </Button>
      ) : (
        <Button
          variant="confirmed"
          size="footer"
          data-testid="btn-unfinalize-orders"
          disabled={isSurrendered || finalizing}
          className={styles.unfinalizeBtn}
          onClick={onUnfinalizeClick}
        >
          {finalizing ? <Spinner size={15} /> : <Unlock size={15} />}
          <span>{finalizing ? 'Unlocking…' : unfinalizeText}</span>
        </Button>
      )}

      {!isMultiplayer && (
        <Button
          variant="neutral"
          data-testid="btn-adjudicate-phase"
          className={styles.adjudicateTurnBtn}
          title="Execute turn adjudication and advance to the next season"
          onClick={onAdjudicateTurn}
          disabled={gameOver || adjudicating}
        >
          {adjudicating ? <Spinner size={14} /> : <Play size={14} />}
          <span>{resolveText}</span>
        </Button>
      )}
    </>
  );
};
