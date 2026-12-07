import { LogOut } from 'lucide-react';
import React from 'react';
import { cx } from '../../utils/cx';
import { Button, type ButtonProps } from '../ui/Button';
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

export interface SidebarExitButtonProps extends Omit<ButtonProps, 'children'> {
  icon?: React.ReactNode;
  'data-testid'?: string;
}

/** Compact icon-only exit/return button used in sidebar mode headers. */
export const SidebarExitButton = React.forwardRef<
  HTMLButtonElement,
  SidebarExitButtonProps
>(({ variant = 'ghost', icon, ...rest }, ref) => (
  <Button ref={ref} variant={variant} {...rest}>
    {icon ?? <LogOut size={13} aria-hidden="true" />}
  </Button>
));
