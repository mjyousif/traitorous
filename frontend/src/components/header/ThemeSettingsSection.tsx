import { type DisplayPrefs, THEME_LABELS } from '../../utils/displayPrefs';
import { availableThemes } from '../../utils/themeFlags';
import { Button } from '../ui/Button';
import styles from './DisplaySettings.module.css';

interface ThemeSettingsSectionProps {
  prefs: DisplayPrefs;
  aeroThemeEnabled: boolean;
  onChange: (change: Partial<DisplayPrefs>) => void;
}

/**
 * The Theme group of Display Settings. Each option previews its package by drawing real buttons
 * inside its own `data-theme` scope, so the preview is the theme's stylesheet and nothing else.
 */
export function ThemeSettingsSection({
  prefs,
  aeroThemeEnabled,
  onChange,
}: ThemeSettingsSectionProps) {
  return (
    <fieldset className={styles.displaySettingsGroup}>
      <legend>Theme</legend>
      <div className={styles.nativeControlList}>
        {availableThemes(aeroThemeEnabled).map((theme) => (
          <label key={theme} className={styles.nativeControlRow}>
            <input
              type="radio"
              name="display-theme"
              className={styles.nativeControlInput}
              checked={prefs.theme === theme}
              onChange={() => onChange({ theme })}
              data-testid={`display-theme-${theme}`}
            />
            <span className={styles.displayOptionText}>
              <span className={styles.displayOptionName}>
                {THEME_LABELS[theme].name}
              </span>
              <span className={styles.displayOptionDescription}>
                {THEME_LABELS[theme].description}
              </span>
              <span
                className={styles.themePreview}
                data-theme={theme}
                aria-hidden="true"
              >
                <Button size="sm" variant="primary" tabIndex={-1}>
                  Submit
                </Button>
                <Button size="sm" variant="secondary" tabIndex={-1}>
                  Save
                </Button>
                <Button size="sm" variant="danger" tabIndex={-1}>
                  Surrender
                </Button>
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
