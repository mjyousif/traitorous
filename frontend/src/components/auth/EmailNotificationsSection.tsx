import type React from 'react';
import { useEffect, useState } from 'react';
import {
  loadNotificationSettings,
  type NotificationSettings,
  saveEmailOnAdjudication,
} from '../../lib/notificationSettings';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './EmailNotificationsSection.module.css';

export interface EmailNotificationsSectionProps {
  userId: string;
}

/**
 * Account Settings' Turn Emails card (#494): one switch for "email me when a turn resolves". It belongs
 * to the account, not the browser, so it is saved on the server and holds on every device. Only
 * long matches send these emails.
 */
export const EmailNotificationsSection: React.FC<
  EmailNotificationsSectionProps
> = ({ userId }) => {
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSettings(null);
    setError(null);
    loadNotificationSettings().then((res) => {
      if (cancelled) return;
      setSettings(res.settings);
      setError(res.error);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const handleChange = async (enabled: boolean) => {
    if (!settings || saving) return;
    const previous = settings;
    setSettings({ ...settings, email_on_adjudication: enabled });
    setSaving(true);
    setError(null);
    const res = await saveEmailOnAdjudication(enabled);
    setSaving(false);
    if (res.settings) {
      setSettings(res.settings);
    } else {
      setSettings(previous);
      setError(res.error);
    }
  };

  return (
    <section
      className={styles.card}
      aria-label="Turn Emails"
      data-testid="email-notifications-section"
    >
      <h2 className={styles.title}>Turn Emails</h2>
      {settings ? (
        <label className={styles.row}>
          <input
            type="checkbox"
            className={styles.input}
            checked={settings.email_on_adjudication}
            disabled={saving}
            onChange={(e) => handleChange(e.target.checked)}
            data-testid="email-on-adjudication-toggle"
          />
          <span className={styles.text}>
            <span className={styles.name}>Email me when a turn resolves</span>
            <span className={styles.description}>
              In long matches only, and only when you have orders to give or the
              game has ended. Every email has a link to stop them.
            </span>
            {!settings.delivery_enabled && (
              <span
                className={styles.description}
                data-testid="email-delivery-off"
              >
                This server is not sending emails yet. Your choice is saved for
                when it does.
              </span>
            )}
          </span>
        </label>
      ) : (
        !error && <Spinner size={15} />
      )}
      {error && (
        <div className={fieldStyles.errorAlert} role="alert">
          {error}
        </div>
      )}
    </section>
  );
};
