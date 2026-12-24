import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
  loadNotificationSettings,
  type NotificationSettings,
  saveEmailOnAdjudication,
  saveNotificationTimezone,
} from '../../lib/notificationSettings';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import { Spinner } from '../ui/Spinner';
import styles from './EmailNotificationsSection.module.css';

export interface EmailNotificationsSectionProps {
  userId: string;
}

const FALLBACK_TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Rome',
  'Europe/Warsaw',
  'Europe/Stockholm',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Kolkata',
  'Australia/Sydney',
  'Pacific/Auckland',
];

function getTimezoneOptions(current: string | null): string[] {
  const intl = Intl as typeof Intl & {
    supportedValuesOf?: (key: 'timeZone') => string[];
  };
  const supported =
    typeof intl.supportedValuesOf === 'function'
      ? intl.supportedValuesOf('timeZone')
      : FALLBACK_TIMEZONES;
  const unique = new Set(supported.filter((tz) => tz && tz !== 'UTC'));
  if (current && current !== 'UTC') unique.add(current);
  return Array.from(unique).sort();
}

function detectDeviceTimezone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz?.trim() ? tz.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Account Settings' Notifications card (#494, #831): per-channel switches saved on the account so
 * they hold on every device. In-app bell notices are always on. Push stays hidden until Web Push
 * ships (#832). Only long matches send turn emails.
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

  const timezoneOptions = useMemo(
    () => getTimezoneOptions(settings?.timezone ?? null),
    [settings?.timezone],
  );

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

  const handleTimezoneChange = async (value: string) => {
    if (!settings || saving) return;
    const nextTz = value === 'UTC' ? null : value;
    if (nextTz === (settings.timezone ?? null)) return;
    const previous = settings;
    setSettings({ ...settings, timezone: nextTz });
    setSaving(true);
    setError(null);
    const res = await saveNotificationTimezone(nextTz);
    setSaving(false);
    if (res.settings) {
      setSettings(res.settings);
    } else {
      setSettings(previous);
      setError(res.error);
    }
  };

  const handleUseDeviceTimezone = async () => {
    const detected = detectDeviceTimezone();
    if (!detected) return;
    await handleTimezoneChange(detected);
  };

  const timezoneDisabled = !settings?.email_on_adjudication || saving;

  const timezoneDropdownOptions: IconSelectOption<string>[] = useMemo(
    () => [
      { value: 'UTC', label: 'UTC (default)' },
      ...timezoneOptions.map((tz) => ({ value: tz, label: tz })),
    ],
    [timezoneOptions],
  );

  return (
    <section
      className={styles.card}
      aria-labelledby="notifications-settings-heading"
      data-testid="email-notifications-section"
    >
      <h2 id="notifications-settings-heading" className={styles.title}>
        Notifications
      </h2>
      {settings ? (
        <>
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
                Sent for long matches when you have orders due or a game ends.
              </span>
              {!settings.delivery_enabled && (
                <span
                  className={styles.description}
                  data-testid="email-delivery-off"
                >
                  This server is not sending emails yet. Your choice is saved
                  for when it does.
                </span>
              )}
            </span>
          </label>
          <div className={styles.timezoneField}>
            <label
              htmlFor="email-timezone-select"
              className={styles.timezoneLabel}
            >
              Email timezone
            </label>
            <span className={styles.description}>
              Deadlines in turn emails are shown in this timezone (UTC if
              unset).
            </span>
            <div className={styles.timezoneControls}>
              <div className={styles.timezoneSelectWrap}>
                <IconSelectDropdown<string>
                  id="email-timezone-select"
                  value={settings.timezone ?? 'UTC'}
                  options={timezoneDropdownOptions}
                  disabled={timezoneDisabled}
                  onChange={(next) => handleTimezoneChange(next ?? 'UTC')}
                  ariaLabel="Email timezone"
                  testId="email-timezone-select"
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={timezoneDisabled}
                onClick={handleUseDeviceTimezone}
                data-testid="use-device-timezone-btn"
              >
                Use device timezone
              </Button>
            </div>
          </div>
        </>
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
