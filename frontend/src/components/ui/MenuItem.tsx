import type React from 'react';
import { cx } from '../../utils/cx';
import styles from './MenuItem.module.css';

export type MenuItemTone = 'default' | 'danger';

interface MenuItemOwnProps {
  /** A leading icon, drawn in the menu's icon ink. */
  icon?: React.ReactNode;
  /** Something right-aligned after the label: a chevron, a shortcut or a value. */
  trailing?: React.ReactNode;
  tone?: MenuItemTone;
  /** The row is the open or chosen one (an expanded submenu, the current choice). */
  active?: boolean;
}

export type MenuItemProps = MenuItemOwnProps &
  (
    | ({ href?: undefined } & React.ComponentPropsWithRef<'button'>)
    | ({ href: string } & React.ComponentPropsWithRef<'a'>)
  );

/**
 * One row of a top-bar menu or a context menu: icon, label and an optional trailing element.
 * A `href` makes it a link (Privacy Policy, Terms), otherwise it is a button. Every look comes
 * from the active theme's `--menu-item-*` and `--popover-item-*` tokens; callers set layout only.
 */
export const MenuItem: React.FC<MenuItemProps> = ({
  icon,
  trailing,
  tone = 'default',
  active = false,
  className,
  children,
  ...props
}) => {
  const shared = {
    className: cx(styles.menuItem, className),
    'data-tone': tone !== 'default' ? tone : undefined,
    'data-active': active ? 'true' : undefined,
  };
  const content = (
    <>
      {icon !== undefined && <span className={styles.icon}>{icon}</span>}
      {children}
      {trailing !== undefined && (
        <span className={styles.trailing}>{trailing}</span>
      )}
    </>
  );
  if (props.href !== undefined) {
    return (
      <a {...shared} {...(props as React.ComponentPropsWithRef<'a'>)}>
        {content}
      </a>
    );
  }
  const { type = 'button', ...buttonProps } =
    props as React.ComponentPropsWithRef<'button'>;
  return (
    <button {...shared} type={type} {...buttonProps}>
      {content}
    </button>
  );
};
