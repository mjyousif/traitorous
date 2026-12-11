import { LogOut } from 'lucide-react';
import React from 'react';
import { cx } from '../../utils/cx';
import { IconButton, type IconButtonProps } from '../ui/IconButton';
import styles from './PowerHeader.module.css';

export interface SidebarModeHeaderProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  icon: React.ReactNode;
  title: React.ReactNode;
  titleClassName?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  'data-testid'?: string;
  'data-admin-phase'?: string;
  'data-hypothetical'?: string;
  'data-clearing'?: string;
}

/** Shared mode banner header for sidebar states (history, hypothetical, draw, clear-all, suggestion). */
export const SidebarModeHeader: React.FC<SidebarModeHeaderProps> = ({
  icon,
  title,
  titleClassName,
  actions,
  children,
  className,
  ...rest
}) => (
  <div className={cx(styles.historyLockBar, className)} {...rest}>
    <div className={styles.historyLockMainRow}>
      {icon}
      <span className={titleClassName ?? styles.historyLockLabel}>{title}</span>
      {actions}
    </div>
    {children}
  </div>
);

export interface SidebarExitButtonProps
  extends Omit<IconButtonProps, 'children' | 'emphasis' | 'size' | 'tone'> {
  /** The mode's colour: the banner it leaves (danger for Clear all, info for Draw, ...). */
  tone: NonNullable<IconButtonProps['tone']>;
  icon?: React.ReactNode;
  'data-testid'?: string;
}

/** The icon-only exit / return button in a sidebar mode header: a solid square in its mode's
 * tone. */
export const SidebarExitButton = React.forwardRef<
  HTMLButtonElement,
  SidebarExitButtonProps
>(({ icon, ...rest }, ref) => (
  <IconButton ref={ref} emphasis="solid" size="sm" {...rest}>
    {icon ?? <LogOut size={13} aria-hidden="true" />}
  </IconButton>
));
