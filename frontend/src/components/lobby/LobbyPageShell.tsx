import type React from 'react';
import styles from './LobbyPageShell.module.css';

export interface LobbyPageShellProps {
  title: string;
  subtitle: string;
  headerActions?: React.ReactNode;
  testId?: string;
  headerTestId?: string;
  children: React.ReactNode;
}

/**
 * Shared page shell for the top-level homepage sections (Games, Sandboxes, Join),
 * keeping container width, header typography, and action alignment consistent.
 */
export const LobbyPageShell: React.FC<LobbyPageShellProps> = ({
  title,
  subtitle,
  headerActions,
  testId,
  headerTestId,
  children,
}) => (
  <div className={styles.container} data-testid={testId}>
    <header className={styles.header} data-testid={headerTestId}>
      <div className={styles.headerCopy}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.lead}>{subtitle}</p>
      </div>
      {headerActions && <div className={styles.actions}>{headerActions}</div>}
    </header>
    {children}
  </div>
);
