import type React from 'react';
import { cx } from '../../utils/cx';
import styles from './ToggleButton.module.css';

/** What choosing the button means: a plain choice, a risky one (Retreat) or a loss (Disband). */
export type ToggleTone = 'default' | 'warning' | 'danger';

export interface ToggleButtonProps
  extends React.ComponentPropsWithRef<'button'> {
  /** Whether this choice is the one in force. Sets `aria-pressed` and `data-active`. */
  active: boolean;
  tone?: ToggleTone;
}

/**
 * One choice in a row of choices that stand side by side, such as a unit's Hold / Move / Support
 * buttons. Every look, resting, hovered and chosen, comes from the active theme's `--toggle-*`
 * tokens, and a tone picks the chosen look's `--toggle-<tone>-*` set. Callers set layout and size
 * only. For a single control with a sliding track use `SegmentedControl`.
 */
export const ToggleButton: React.FC<ToggleButtonProps> = ({
  active,
  tone = 'default',
  type = 'button',
  className,
  ...props
}) => (
  <button
    type={type}
    className={cx(styles.toggle, className)}
    aria-pressed={active}
    data-active={active ? 'true' : undefined}
    data-tone={tone === 'default' ? undefined : tone}
    {...props}
  />
);
