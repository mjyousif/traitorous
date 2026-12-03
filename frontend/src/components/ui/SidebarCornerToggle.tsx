import {
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import type React from 'react';
import chromeStyles from './SidebarChrome.module.css';

export interface SidebarCornerToggleProps {
  side: 'left' | 'right';
  collapsed: boolean;
  onToggle: () => void;
  title?: string;
  ariaLabel?: string;
}

/**
 * Collapse/expand tab hanging off the outer top corner of a desktop sidebar (`left` or `right`),
 * staying anchored to `<aside>` across both expanded and collapsed rail widths.
 */
export const SidebarCornerToggle: React.FC<SidebarCornerToggleProps> = ({
  side,
  collapsed,
  onToggle,
  title,
  ariaLabel,
}) => {
  const defaultTitle =
    side === 'left'
      ? collapsed
        ? 'Expand Chancellery Tools & Intel'
        : 'Collapse Tools Sidebar'
      : collapsed
        ? 'Expand Tactical Command & Orders'
        : 'Collapse Tactical Orders';

  const defaultAriaLabel =
    side === 'left'
      ? collapsed
        ? 'Expand Tools Sidebar'
        : 'Collapse Tools Sidebar'
      : collapsed
        ? 'Expand Tactical Orders'
        : 'Collapse Tactical Orders';

  const testId =
    side === 'left'
      ? collapsed
        ? 'tools-sidebar-expand-btn'
        : 'tools-sidebar-collapse-btn'
      : collapsed
        ? 'macro-sidebar-expand-btn'
        : 'macro-sidebar-collapse-btn';

  const Icon =
    side === 'left'
      ? collapsed
        ? PanelLeftOpen
        : PanelLeftClose
      : collapsed
        ? PanelRightOpen
        : PanelRightClose;

  return (
    <button
      type="button"
      data-testid={testId}
      data-side={side}
      className={chromeStyles.sidebarCornerToggle}
      onClick={onToggle}
      title={title ?? defaultTitle}
      aria-label={ariaLabel ?? defaultAriaLabel}
    >
      <Icon size={14} />
    </button>
  );
};
