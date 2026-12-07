import {
  type DisplayPrefs,
  SOUND_EVENT_LABELS,
  SOUND_EVENTS,
  SOUND_WHEN_LABELS,
  SOUND_WHENS,
} from '../../utils/displayPrefs';
import styles from './DisplaySettings.module.css';

interface SoundSettingsSectionProps {
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
}

/**
 * The Notifications group of Display Settings: phase summaries, a master sound switch, one
 * switch per match event, and whether sounds play always or only in a background tab. The per-event switches keep their
 * values while the master switch is off.
 */
export function SoundSettingsSection({
  prefs,
  onChange,
}: SoundSettingsSectionProps) {
  const muted = !prefs.soundNotifications;
  return (
    <fieldset className={styles.displaySettingsGroup}>
      <legend>Notifications</legend>
      <label className={styles.nativeControlRow}>
        <input
          type="checkbox"
          className={styles.nativeControlInput}
          data-testid="phase-toasts-toggle"
          checked={prefs.phaseToasts}
          onChange={(event) => onChange({ phaseToasts: event.target.checked })}
        />
        <span className={styles.displayOptionText}>
          <span className={styles.displayOptionName}>Phase summaries</span>
          <span className={styles.displayOptionDescription}>
            When a phase resolves, show what happened to you and what is due
            next, with a link to the results.
          </span>
        </span>
      </label>
      <label className={styles.nativeControlRow}>
        <input
          type="checkbox"
          className={styles.nativeControlInput}
          checked={prefs.soundNotifications}
          onChange={(event) =>
            onChange({ soundNotifications: event.target.checked })
          }
        />
        <span className={styles.displayOptionText}>
          <span className={styles.displayOptionName}>Sound effects</span>
          <span className={styles.displayOptionDescription}>
            Play a short chime when something happens in your match. Each event
            has its own sound.
          </span>
        </span>
      </label>

      <fieldset
        className={styles.soundSubgroup}
        disabled={muted}
        aria-label="Sound events"
      >
        <div className={styles.nativeControlList}>
          {SOUND_EVENTS.map((event) => (
            <label key={event} className={styles.nativeControlRow}>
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
              <span className={styles.displayOptionText}>
                <span className={styles.displayOptionName}>
                  {SOUND_EVENT_LABELS[event].name}
                </span>
                <span className={styles.displayOptionDescription}>
                  {SOUND_EVENT_LABELS[event].description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset
        className={styles.soundSubgroup}
        disabled={muted}
        aria-label="When to play sounds"
      >
        <div className={styles.nativeControlList}>
          {SOUND_WHENS.map((when) => (
            <label key={when} className={styles.nativeControlRow}>
              <input
                type="radio"
                name="display-sound-when"
                className={styles.nativeControlInput}
                checked={prefs.soundWhen === when}
                onChange={() => onChange({ soundWhen: when })}
              />
              <span className={styles.displayOptionText}>
                <span className={styles.displayOptionName}>
                  {SOUND_WHEN_LABELS[when].name}
                </span>
                <span className={styles.displayOptionDescription}>
                  {SOUND_WHEN_LABELS[when].description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </fieldset>
  );
}
