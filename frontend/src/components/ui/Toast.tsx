import { CheckCircle2, X } from 'lucide-react';
import styles from './Toast.module.css';

/** Where the toast sits on the phone layout; desktop always centres it at the bottom. */
export type ToastAnchor = 'top-bar' | 'bottom';

export interface ToastProps {
  message: string;
  /**
   * `top-bar` drops it from under the phone's top bar (the bottom of a game belongs to the
   * order sheet); `bottom` raises it from the bottom, for a page with no top bar whose own
   * title sits at the top (the guest landing).
   */
  anchor: ToastAnchor;
  /** Closes it at once. */
  onDismiss: () => void;
}

/**
 * The one toast banner, a telegram surface. It is a button: a tap, click, Enter or Space on it
 * closes it, so it never blocks the page longer than the player wants.
 */
export function Toast({ message, anchor, onDismiss }: ToastProps) {
  return (
    <button
      type="button"
      className={styles.toast}
      data-testid="toast-banner"
      data-surface="telegram"
      data-anchor={anchor}
      aria-label={`Dismiss: ${message}`}
      onClick={onDismiss}
    >
      <CheckCircle2 size={16} aria-hidden="true" />
      <span className={styles.message}>{message}</span>
      <X size={14} aria-hidden="true" className={styles.close} />
    </button>
  );
}
