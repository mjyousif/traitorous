import type { ReactNode } from 'react';
import { cx } from '../../utils/cx';
import styles from './SegmentedControl.module.css';

export interface SegmentedToggle<T extends string = string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  title?: string;
  testId?: string;
  /** Extra `data-*` attributes for the button, such as `data-power`. */
  data?: Record<`data-${string}`, string>;
}

export interface SegmentedTogglesProps<T extends string = string> {
  /** The options turned on. */
  values: readonly T[];
  options: readonly SegmentedToggle<T>[];
  onToggle: (value: T) => void;
  ariaLabel: string;
  testId?: string;
  className?: string;
}

/** `SegmentedControl`'s track for a set where any number of options can be on at once. */
export function SegmentedToggles<T extends string = string>({
  values,
  options,
  onToggle,
  ariaLabel,
  testId,
  className,
}: SegmentedTogglesProps<T>) {
  return (
    <div
      className={cx(styles.track, className)}
      role="group"
      aria-label={ariaLabel}
      data-testid={testId}
      data-size="md"
    >
      {options.map((opt) => {
        const active = values.includes(opt.value);
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            data-active={active ? 'true' : undefined}
            data-tone="gold"
            data-testid={opt.testId}
            title={opt.title}
            className={styles.option}
            onClick={() => onToggle(opt.value)}
            {...opt.data}
          >
            {opt.icon}
            {typeof opt.label === 'string' ? (
              <span>{opt.label}</span>
            ) : (
              opt.label
            )}
          </button>
        );
      })}
    </div>
  );
}
