import { ArrowLeft } from 'lucide-react';
import type React from 'react';
import { cx } from '../../utils/cx';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './LegalPage.module.css';

export interface LegalPageProps {
  /** The page heading, e.g. "Privacy Policy". */
  title: string;
  /** When the text last changed, shown under the heading. */
  updated: string;
  icon: React.ReactNode;
  /** Prefix for the page's test ids: `<prefix>-page`, `<prefix>-back-lobby-btn`. */
  testIdPrefix: string;
  onBackToLobby: () => void;
  children: React.ReactNode;
}

/**
 * The frame every legal page shares (`/privacy`, `/terms`): a Back to Lobby button (hidden on
 * phones, where the compact top bar has its own), a header card with the title and date, and a
 * reading column for the text.
 */
export const LegalPage: React.FC<LegalPageProps> = ({
  title,
  updated,
  icon,
  testIdPrefix,
  onBackToLobby,
  children,
}) => (
  <main
    className={cx(styles.page, scrollbarStyles.thin)}
    data-testid={`${testIdPrefix}-page`}
  >
    <div className={styles.inner}>
      <div className={styles.topNavRow}>
        <Button
          variant="ghost"
          size="sm"
          onClick={onBackToLobby}
          data-testid={`${testIdPrefix}-back-lobby-btn`}
        >
          <ArrowLeft size={14} />
          <span>Back to Lobby</span>
        </Button>
      </div>

      <header className={styles.headerCard}>
        <span className={styles.goldAccent} aria-hidden>
          {icon}
        </span>
        <div className={styles.headerText}>
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.subtitle}>Last updated {updated}</p>
        </div>
      </header>

      <article className={styles.body}>{children}</article>
    </div>
  </main>
);
