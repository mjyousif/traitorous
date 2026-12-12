import { Download } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { downloadOwnData } from '../../lib/accountExport';
import { cx } from '../../utils/cx';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './AccountSettingsPage.module.css';

/**
 * Account Settings' "Your Data" card (#693): downloads one JSON file of everything the player can
 * see of their own account: profile, games, the press each of their seats reads, their resolved
 * orders and their saved sandboxes.
 */
export const DownloadDataSection: React.FC = () => {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setError(null);
    setDone(false);
    const { error: failure } = await downloadOwnData();
    setDownloading(false);
    if (failure) setError(failure);
    else setDone(true);
  };

  return (
    <section
      className={styles.sectionCard}
      aria-label="Your Data"
      data-testid="download-data-section"
    >
      <div className={styles.sessionRow}>
        <div>
          <h2 className={styles.sectionTitle}>Your Data</h2>
          <p className={styles.sessionHint}>
            Download your account, games, messages and moves as one JSON file.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={handleDownload}
          disabled={downloading}
          data-testid="download-data-btn"
        >
          {downloading ? <Spinner size={14} /> : <Download size={14} />}
          <span>{downloading ? 'Preparing...' : 'Download My Data'}</span>
        </Button>
      </div>
      {error && (
        <div
          className={cx(fieldStyles.errorAlert, styles.cardFeedback)}
          role="alert"
        >
          {error}
        </div>
      )}
      {done && (
        <p
          className={cx(styles.sessionHint, styles.cardFeedback)}
          role="status"
        >
          Your data was downloaded.
        </p>
      )}
    </section>
  );
};
