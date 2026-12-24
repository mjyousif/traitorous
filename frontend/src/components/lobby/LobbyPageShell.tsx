import type React from 'react';
import { LobbyFooter } from './LobbyFooter';
import styles from './LobbyPageShell.module.css';

export interface LobbyPageShellProps {
  title: string;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  fillHeight?: boolean;
  testId?: string;
  headerTestId?: string;
  titleTestId?: string;
  children: React.ReactNode;
}

/**
 * Shared page shell for the top-level homepage sections (Games, Sandboxes, Join),
 * keeping container width, header typography, action alignment, and bottom footer consistent.
 */
export const LobbyPageShell: React.FC<LobbyPageShellProps> = ({
  title,
  subtitle,
  headerActions,
  fillHeight = false,
  testId,
  headerTestId,
  titleTestId,
  children,
}) => (
  <div
    className={styles.container}
    data-fill={fillHeight ? 'true' : undefined}
    data-testid={testId}
  >
    <header className={styles.header} data-testid={headerTestId}>
      <div className={styles.headerCopy}>
        <h1 className={styles.title} data-testid={titleTestId}>
          {title}
        </h1>
        {subtitle && <p className={styles.lead}>{subtitle}</p>}
      </div>
      {headerActions && <div className={styles.actions}>{headerActions}</div>}
    </header>
    {children}
    <LobbyFooter />
  </div>
);
