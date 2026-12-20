import { AlertTriangle, Eraser } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button';
import { ClearAllButton } from './OrderFooter';
import styles from './PowerHeader.module.css';
import { SidebarModeHeader } from './SidebarModeHeader';

/** Accurate warning copy describing what Clear All resets orders to for the active phase. */
export function clearAllWarningText({
  isRetreatPhase,
  isAdjustmentPhase,
  isSetupTurn,
}: {
  isRetreatPhase?: boolean;
  isAdjustmentPhase?: boolean;
  isSetupTurn?: boolean;
}): string {
  if (isSetupTurn) {
    return 'All picks for this turn will be reset to their usual starting units.';
  }
  if (isRetreatPhase) {
    return 'All retreat orders will be reset to Disband. Dislodged units will be removed unless ordered to retreat.';
  }
  if (isAdjustmentPhase) {
    return 'All adjustment orders will be reset to default (Waive for builds, Keep for existing units).';
  }
  return 'All orders for this phase will be reset to default (Hold).';
}

/** Red-tinted header bar shown while confirming Clear All Orders, keeping orders visible below. */
export const ClearAllBar: React.FC<{
  warningText: string;
  onCancel: () => void;
}> = ({ warningText, onCancel }) => {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  return (
    <SidebarModeHeader
      data-clearing="true"
      data-testid="clear-all-header"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onCancel();
      }}
      icon={
        <AlertTriangle
          size={13}
          className={styles.historyLockIcon}
          aria-hidden="true"
        />
      }
      title="Clear all orders?"
      titleClassName={styles.clearAllLabel}
      actions={
        <div className={styles.clearAllHeaderActions}>
          <Button
            ref={cancelRef}
            variant="secondary"
            size="sm"
            data-testid="btn-clear-all-cancel"
            aria-label="Cancel and keep orders"
            title="Keep the orders"
            onClick={onCancel}
          >
            Cancel
          </Button>
        </div>
      }
    >
      <p className={styles.clearAllWarning}>{warningText}</p>
    </SidebarModeHeader>
  );
};

/** Full-width Clear All footer button replacing Finalize Orders while confirming. */
export const ClearAllFooter: React.FC<{
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ onConfirm, onCancel }) => (
  <Button
    variant="danger-soft"
    size="footer"
    data-testid="btn-clear-all-confirm"
    title="Yes, clear all orders"
    onClick={onConfirm}
    onKeyDown={(e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onCancel();
    }}
  >
    <Eraser size={14} aria-hidden="true" />
    <span>Clear All</span>
  </Button>
);

/** Coordinates Clear All confirmation state, focus restoration, header bar, and footer. */
export function useClearAllConfirm({
  disabled,
  compact,
  clearing,
  phaseKey,
  isRetreatPhase,
  isAdjustmentPhase,
  isSetupTurn,
  onClearAllOrders,
}: {
  disabled: boolean;
  compact: boolean;
  clearing?: boolean;
  phaseKey: string;
  isRetreatPhase?: boolean;
  isAdjustmentPhase?: boolean;
  isSetupTurn?: boolean;
  onClearAllOrders: () => void;
}) {
  const [isClearingAll, setIsClearingAll] = useState(false);
  const clearAllBtnRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef(false);

  useEffect(() => {
    restoreFocusRef.current = false;
    setIsClearingAll(false);
  }, [phaseKey]);

  useEffect(() => {
    if (!isClearingAll && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      clearAllBtnRef.current?.focus();
    }
  }, [isClearingAll]);

  const handleConfirm = () => {
    restoreFocusRef.current = true;
    setIsClearingAll(false);
    onClearAllOrders();
  };

  const handleCancel = () => {
    restoreFocusRef.current = true;
    setIsClearingAll(false);
  };

  const clearAllButton = disabled ? null : (
    <ClearAllButton
      key={phaseKey}
      compact={compact}
      clearing={clearing}
      confirming={isClearingAll}
      onClearAllOrders={onClearAllOrders}
      onConfirmingChange={setIsClearingAll}
      buttonRef={clearAllBtnRef}
    />
  );

  const warningText = clearAllWarningText({
    isRetreatPhase,
    isAdjustmentPhase,
    isSetupTurn,
  });

  const clearAllBar =
    isClearingAll && !disabled ? (
      <ClearAllBar warningText={warningText} onCancel={handleCancel} />
    ) : null;

  const clearAllFooter =
    isClearingAll && !disabled ? (
      <ClearAllFooter onConfirm={handleConfirm} onCancel={handleCancel} />
    ) : null;

  return { isClearingAll, clearAllButton, clearAllBar, clearAllFooter };
}
