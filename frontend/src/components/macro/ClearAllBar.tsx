import { AlertTriangle, Eraser, LogOut } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button';
import { ClearAllButton } from './OrderFooter';
import orderFooterStyles from './OrderFooter.module.css';
import styles from './PowerHeader.module.css';

/** Red-tinted header bar shown while confirming Clear All Orders, keeping orders visible below. */
export const ClearAllBar: React.FC<{
  onCancel: () => void;
}> = ({ onCancel }) => {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  return (
    <div
      className={styles.historyLockBar}
      data-clearing="true"
      data-testid="clear-all-header"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onCancel();
      }}
    >
      <div className={styles.historyLockMainRow}>
        <AlertTriangle
          size={13}
          className={styles.historyLockIcon}
          aria-hidden="true"
        />
        <span className={styles.clearAllLabel}>Clear all orders?</span>
        <div className={styles.clearAllHeaderActions}>
          <Button
            ref={cancelRef}
            variant="ghost"
            className={styles.clearAllExitBtn}
            data-testid="btn-clear-all-cancel"
            aria-label="Cancel and keep orders"
            title="Keep the orders"
            onClick={onCancel}
          >
            <LogOut size={13} aria-hidden="true" />
          </Button>
        </div>
      </div>
      <p className={styles.clearAllWarning}>
        All orders for this phase will be reset to default (Hold).
      </p>
    </div>
  );
};

/** Full-width Clear All footer button replacing Finalize Orders while confirming. */
export const ClearAllFooter: React.FC<{
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ onConfirm, onCancel }) => (
  <Button
    variant="danger-soft"
    className={orderFooterStyles.finalizeBtn}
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
  onClearAllOrders,
}: {
  disabled: boolean;
  compact: boolean;
  clearing?: boolean;
  phaseKey: string;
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

  const clearAllBar =
    isClearingAll && !disabled ? <ClearAllBar onCancel={handleCancel} /> : null;

  const clearAllFooter =
    isClearingAll && !disabled ? (
      <ClearAllFooter onConfirm={handleConfirm} onCancel={handleCancel} />
    ) : null;

  return { isClearingAll, clearAllButton, clearAllBar, clearAllFooter };
}
