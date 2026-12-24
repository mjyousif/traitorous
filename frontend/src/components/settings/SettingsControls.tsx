import type React from 'react';
import styles from './SettingsControls.module.css';

export interface RadioChoice<T extends string> {
  value: T;
  label: string;
  description?: string;
  testId?: string;
  title?: string;
}

/**
 * Shared radio list matching the `/settings` and `/display` left-border subgroup layout.
 */
export function RadioOptionList<T extends string>({
  name,
  value,
  options,
  onChange,
  ariaLabel,
  testId,
  indented = true,
  renderAfter,
}: {
  name: string;
  value: T;
  options: readonly RadioChoice<T>[];
  onChange: (next: T) => void;
  ariaLabel?: string;
  testId?: string;
  indented?: boolean;
  /** Optional nested controls rendered directly beneath the selected option row. */
  renderAfter?: (optValue: T) => React.ReactNode;
}) {
  return (
    <div
      className={indented ? styles.subgroup : styles.list}
      role="radiogroup"
      aria-label={ariaLabel}
      data-testid={testId}
    >
      {options.map((opt) => (
        <div key={opt.value}>
          <label
            className={styles.row}
            data-center={!opt.description ? 'true' : undefined}
            title={opt.title}
          >
            <input
              type="radio"
              name={name}
              className={styles.input}
              checked={value === opt.value}
              onChange={() => onChange(opt.value)}
              data-testid={opt.testId}
            />
            <span className={styles.text}>
              <span className={styles.name}>{opt.label}</span>
              {opt.description && (
                <span className={styles.description}>{opt.description}</span>
              )}
            </span>
          </label>
          {value === opt.value && renderAfter?.(opt.value)}
        </div>
      ))}
    </div>
  );
}

/**
 * Shared checkbox row matching the `/settings` and `/display` style.
 */
export function CheckboxOptionRow({
  checked,
  onChange,
  label,
  icon,
  testId,
  title,
  data,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  icon?: React.ReactNode;
  testId?: string;
  title?: string;
  data?: Record<string, string>;
}) {
  return (
    <label className={styles.row} data-center="true" title={title} {...data}>
      <input
        type="checkbox"
        className={styles.input}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        data-testid={testId}
      />
      <span className={styles.name}>
        {icon}
        <span>{label}</span>
      </span>
    </label>
  );
}
