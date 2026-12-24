import type React from 'react';
import { cx } from '../../utils/cx';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './LegalPage.module.css';

export interface LegalPageProps {
  /** The page heading, e.g. "Privacy Policy". */
  title: string;
  /** When the text last changed, shown under the heading. */
  updated: string;
  /** Test id of the page's `<main>`. */
  pageTestId: string;
  children: React.ReactNode;
}

/**
 * The frame every legal page shares (`/privacy`, `/terms`), built with the same
 * `LobbyPageShell` as the rest of the app.
 */
export const LegalPage: React.FC<LegalPageProps> = ({
  title,
  updated,
  pageTestId,
  children,
}) => (
  <main
    className={cx(styles.page, scrollbarStyles.thin)}
    data-testid={pageTestId}
  >
    <LobbyPageShell title={title} subtitle={`Last updated ${updated}`}>
      <article className={styles.body}>{children}</article>
    </LobbyPageShell>
  </main>
);
