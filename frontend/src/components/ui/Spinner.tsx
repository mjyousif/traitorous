import { Loader2 } from 'lucide-react';
import type React from 'react';
import { cx } from '../../utils/cx';
import styles from './Spinner.module.css';

export interface SpinnerProps {
  size?: number;
  className?: string;
  /** Accessible label when the spinner stands alone; omit when paired with visible status text. */
  label?: string;
  testId?: string;
}

/** Shared CSS class for spinning icons (e.g. RefreshCw, Compass) so they match <Spinner>. */
export const spinIconClass = styles.spinner;

/** Consistent spinning Loader2 indicator for async actions and data fetches. */
export const Spinner: React.FC<SpinnerProps> = ({
  size = 15,
  className,
  label,
  testId,
}) => (
  <Loader2
    size={size}
    className={cx(styles.spinner, className)}
    aria-hidden={label ? undefined : true}
    aria-label={label}
    data-spinner="true"
    data-testid={testId}
  />
);
