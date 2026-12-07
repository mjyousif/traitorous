import { Hourglass, X } from 'lucide-react';
import type { PhaseToastState } from '../../hooks/useToast';
import { Button } from './Button';
import styles from './PhaseToast.module.css';

export interface PhaseToastProps {
  toast: PhaseToastState;
  onDismiss: () => void;
}

/**
 * What happened when a phase completed: the turn, the player's part in a sentence or two, and
 * View results, which opens the resolved phase in the turn selector. It sits apart from the
 * one-line banner, so an error never wipes it, and the player can close it.
 */
export function PhaseToast({ toast, onDismiss }: PhaseToastProps) {
  return (
    <div
      key={toast.id}
      className={styles.phaseToast}
      role="status"
      aria-live="polite"
      data-testid="phase-toast"
    >
      <Hourglass size={16} className={styles.icon} aria-hidden="true" />
      <div className={styles.text}>
        <strong className={styles.title} data-testid="phase-toast-title">
          {toast.title}
        </strong>
        {toast.body && (
          <span className={styles.body} data-testid="phase-toast-body">
            {toast.body}
          </span>
        )}
        {toast.action && (
          <Button
            variant="secondary"
            size="sm"
            className={styles.action}
            data-testid="phase-toast-action"
            onClick={() => {
              toast.action?.onClick();
              onDismiss();
            }}
          >
            {toast.action.label}
          </Button>
        )}
      </div>
      <Button
        variant="ghost"
        size="sm"
        className={styles.dismiss}
        aria-label="Dismiss"
        data-testid="phase-toast-dismiss"
        onClick={onDismiss}
      >
        <X size={14} />
      </Button>
    </div>
  );
}
