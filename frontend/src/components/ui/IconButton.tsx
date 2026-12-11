import type React from 'react';
import { cx } from '../../utils/cx';
import styles from './IconButton.module.css';

/** The colour family of an icon action. `overlay` is for controls drawn over the map. */
export type IconButtonTone =
  | 'neutral'
  | 'danger'
  | 'info'
  | 'success'
  | 'gold'
  | 'warning'
  | 'overlay';

/** `soft` is a tinted chip; `solid` a filled one with bright ink, for the one action that
 * leaves a mode (the sidebar banners' exit buttons); `ghost` shows no chip until hovered,
 * pressed or open (a bar's navigation icons). */
export type IconButtonEmphasis = 'soft' | 'solid' | 'ghost';

/** Square sizes on the wide layout: 22, 26, 28 and 36 px. On the phone layout xs is 28 px, sm
 * and md are 40 px and lg is the touch target, and every size reaches the touch target around
 * itself. */
export type IconButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface IconButtonProps
  extends Omit<React.ComponentPropsWithRef<'button'>, 'aria-label'> {
  /** An icon button has no text, so its name is required. */
  'aria-label': string;
  tone?: IconButtonTone;
  size?: IconButtonSize;
  emphasis?: IconButtonEmphasis;
  /** A toggle: sets aria-pressed and the pressed look. Leave undefined for a plain action. */
  pressed?: boolean;
}

/**
 * A square button holding one icon, such as the order panel's Clear all, Openings, Draw and
 * Hypothetical actions. Every look comes from the active theme's `--icon-button-*` tokens: a
 * tone's colour is tinted for rest, hover and pressed, so callers set layout only.
 */
export const IconButton: React.FC<IconButtonProps> = ({
  tone = 'neutral',
  size = 'md',
  emphasis = 'soft',
  pressed,
  type = 'button',
  className,
  ...props
}) => (
  <button
    type={type}
    className={cx(styles.iconButton, className)}
    data-tone={tone}
    data-size={size}
    data-emphasis={emphasis !== 'soft' ? emphasis : undefined}
    aria-pressed={pressed}
    {...props}
  />
);
