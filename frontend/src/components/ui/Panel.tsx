import type React from 'react';
import { cx } from '../../utils/cx';
import styles from './Panel.module.css';

/** `default` is a section of a page, `inset` a well inside one (an empty state, a note), and
 * `featured` the one panel a page leads with (the lobby's game that needs you). */
export type PanelTone = 'default' | 'inset' | 'featured';
export type PanelPadding = 'none' | 'sm' | 'md';

export interface PanelProps extends React.ComponentPropsWithRef<'section'> {
  tone?: PanelTone;
  padding?: PanelPadding;
  as?: 'section' | 'div' | 'aside' | 'article';
}

/**
 * A surface that holds a section of a page, such as a lobby section or a form card. It owns its
 * paper, border, corner and shadow through the active theme's `--panel-*` tokens; callers set
 * layout only. A list item inside one is a `Card`.
 */
export const Panel: React.FC<PanelProps> = ({
  tone = 'default',
  padding = 'md',
  as: Element = 'section',
  className,
  ...props
}) => (
  <Element
    className={cx(styles.panel, className)}
    data-tone={tone}
    data-padding={padding}
    {...(props as React.ComponentPropsWithRef<'div'>)}
  />
);
