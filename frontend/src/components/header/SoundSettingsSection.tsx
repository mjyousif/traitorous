import { Volume2 } from 'lucide-react';
import {
  type DisplayPrefs,
  SOUND_EVENT_LABELS,
  SOUND_EVENTS,
  SOUND_WHEN_LABELS,
  SOUND_WHENS,
} from '../../utils/displayPrefs';
import { playAttentionChime } from '../../utils/soundEffects';
import { IconButton } from '../ui/IconButton';
import styles from './DisplaySettings.module.css';

interface SoundSettingsSectionProps {
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
  /** Render with full-page typography matching Account Settings sections. */
  variant?: 'modal' | 'page';
}

/**
 * The Sound Notifications group: a master sound switch, one switch per match
 * event, and whether sounds play always or only in a background tab. The
 * per-event switches keep their values while the master switch is off.
 */
export function SoundSettingsSection({
  prefs,
  onChange,
  variant = 'modal',
}: SoundSettingsSectionProps) {
  const muted = !prefs.soundNotifications;

  return (
    <fieldset
      className={styles.displaySettingsGroup}
      data-variant={variant === 'page' ? 'page' : undefined}
      aria-label={variant === 'page' ? 'Sound notifications' : undefined}
    >
      {variant !== 'page' && <legend>Sound Notifications</legend>}

      <label className={styles.nativeControlRow}>
        <input
          type="checkbox"
          className={styles.nativeControlInput}
          checked={prefs.soundNotifications}
          onChange={(event) =>
            onChange({ soundNotifications: event.target.checked })
          }
          data-testid="sound-effects-toggle"
        />
        <span className={styles.displayOptionText}>
          <span className={styles.displayOptionName}>Sound effects</span>
          <span className={styles.displayOptionDescription}>
            Play a short chime when something happens in your match. Each event
            has its own sound.
          </span>
        </span>
      </label>

      <div className={styles.soundSectionBlock}>
        <div className={styles.soundSubgroupHeading}>Frequency</div>
        <fieldset
          className={styles.soundSubgroup}
          disabled={muted}
          aria-label="Frequency"
        >
          <div className={styles.nativeControlList}>
            {SOUND_WHENS.map((when) => (
              <label
                key={when}
                className={styles.nativeControlRow}
                data-center="true"
              >
                <input
                  type="radio"
                  name="display-sound-when"
                  className={styles.nativeControlInput}
                  checked={prefs.soundWhen === when}
                  onChange={() => onChange({ soundWhen: when })}
                />
                <span className={styles.displayOptionName}>
                  {SOUND_WHEN_LABELS[when].name}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className={styles.soundSectionBlock}>
        <div className={styles.soundSubgroupHeading}>Notification types</div>
        <fieldset
          className={styles.soundSubgroup}
          disabled={muted}
          aria-label="Notification types"
        >
          <div className={styles.nativeControlList}>
            {SOUND_EVENTS.map((event) => (
              <div key={event} className={styles.soundEventRow}>
                <label className={styles.nativeControlRow} data-center="true">
                  <input
                    type="checkbox"
                    className={styles.nativeControlInput}
                    checked={prefs.soundEvents[event]}
                    onChange={(e) =>
                      onChange({
                        soundEvents: {
                          ...prefs.soundEvents,
                          [event]: e.target.checked,
                        },
                      })
                    }
                  />
                  <span className={styles.displayOptionName}>
                    {SOUND_EVENT_LABELS[event].name}
                  </span>
                </label>
                <IconButton
                  size="xs"
                  tone="neutral"
                  disabled={false}
                  onClick={() => playAttentionChime(event)}
                  aria-label={`Play ${SOUND_EVENT_LABELS[event].name} sound`}
                  title="Preview sound"
                  data-testid={`sound-preview-${event}`}
                >
                  <Volume2 size={13} aria-hidden="true" />
                </IconButton>
              </div>
            ))}
          </div>
        </fieldset>
      </div>
    </fieldset>
  );
}
