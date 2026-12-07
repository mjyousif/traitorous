import type React from 'react';
import { cx } from '../../utils/cx';
import styles from './Card.module.css';

/** A stripe down the card's leading edge: a unit that must retreat, or one being disbanded. */
export type CardAccent = 'warning' | 'danger';
export type CardDensity = 'default' | 'list' | 'compact';

export interface CardProps extends React.ComponentPropsWithRef<'div'> {
  selected?: boolean;
  /** Hover the caller tracks itself (from the map, say), on top of the pointer's own. */
  hovered?: boolean;
  accent?: CardAccent;
  /** Shared list-row density: 'list' (9px 11px) or 'compact' (2px 7px). */
  density?: CardDensity;
}

/**
 * A raised surface holding one item in a list, such as a unit's orders. Background, border,
 * radius, hover, selection and accent stripe come from the active theme's `--card-*` tokens, and
 * `--card-well-*` / `--card-chip-bg` are there for the insets drawn inside one. Callers set
 * layout (padding, size) only.
 */
export const Card: React.FC<CardProps> = ({
  selected = false,
  hovered = false,
  accent,
  density = 'default',
  className,
  ...props
}) => (
  <div
    className={cx(styles.card, className)}
    data-selected={selected ? 'true' : undefined}
    data-hovered={hovered ? 'true' : undefined}
    data-accent={accent}
    data-density={density !== 'default' ? density : undefined}
    {...props}
  />
);
