import type React from 'react';
import { cx } from '../../utils/cx';
import styles from './Button.module.css';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'danger'
  | 'danger-soft'
  | 'ghost'
  /** Commit a decision: Finalize orders. */
  | 'confirm'
  /** Commit despite warnings: Finalize with blocking issues. */
  | 'caution'
  /** A decision already committed, which a click takes back: Orders Finalized. */
  | 'confirmed'
  /** A quiet action that is neither primary nor secondary: Resolve phase. */
  | 'neutral';

export type ButtonSize = 'md' | 'sm' | 'footer';

export interface ButtonProps extends React.ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

/**
 * Shared action button primitive covering the app's primary (brass CTA), secondary (slate),
 * danger (solid crimson), danger-soft (translucent crimson), ghost (sky-hover outline), confirm
 * (emerald commit), caution (amber commit), confirmed (soft emerald) and neutral (quiet slate)
 * archetypes, with consistent desktop and 44px compact touch sizing. Every look comes from the
 * active theme's `--button-*` tokens, so callers set layout and size only.
 */
export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  fullWidth = false,
  type = 'button',
  className,
  ...props
}) => (
  <button
    type={type}
    className={cx(styles.button, className)}
    data-variant={variant}
    data-size={size}
    data-full-width={fullWidth ? 'true' : undefined}
    {...props}
  />
);
