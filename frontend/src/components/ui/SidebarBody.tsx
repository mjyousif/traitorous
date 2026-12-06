import type React from 'react';
import chromeStyles from './SidebarChrome.module.css';

/**
 * An expanded sidebar's content. It is laid out at the sidebar's final width while the `<aside>`
 * is still animating there, so the transition reveals it instead of re-wrapping it. The clip is
 * in here because the `<aside>` can't clip: its corner toggle hangs outside it.
 */
export const SidebarBody: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className={chromeStyles.sidebarClip}>
    <div className={chromeStyles.sidebarBody} data-testid="sidebar-body">
      {children}
    </div>
  </div>
);
