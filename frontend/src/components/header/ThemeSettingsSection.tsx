import { type DisplayPrefs, THEME_LABELS } from '../../utils/displayPrefs';
import { availableThemes } from '../../utils/themeFlags';
import { themePieceFor } from '../../utils/themePieces';
import styles from './DisplaySettings.module.css';
import { MapLookSettings } from './MapLookSettings';
import { UnitMarkPreview } from './UnitMarkPreview';
import { PictureOptionTiles } from './UnitMarkTiles';

interface ThemeSettingsSectionProps {
  prefs: DisplayPrefs;
  aeroThemeEnabled: boolean;
  onChange: (change: Partial<DisplayPrefs>) => void;
  /** Hide the fieldset legend when the parent pane already displays a "Theme" heading. */
  hideLegend?: boolean;
  /** Match the spacing and layout of Account Settings on `/display`. */
  variant?: 'modal' | 'page';
}

/**
 * The Theme group of Display Settings using the shared `PictureOptionTiles` component.
 * Each card carries its own `data-theme` scope so it always renders in that theme's palette and font.
 * The Map group follows when the chosen theme can draw the map in more than one look.
 */
export function ThemeSettingsSection({
  prefs,
  aeroThemeEnabled,
  onChange,
  hideLegend = false,
}: ThemeSettingsSectionProps) {
  return (
    <>
      <fieldset
        className={styles.displaySettingsGroup}
        aria-label={hideLegend ? 'Theme' : undefined}
      >
        {!hideLegend && <legend>Theme</legend>}
        <PictureOptionTiles
          name="display-theme"
          value={prefs.theme}
          testIdPrefix="display-theme"
          onChange={(theme) => onChange({ theme })}
          tiles={availableThemes(aeroThemeEnabled).map((theme) => {
            const themePiece = themePieceFor(theme);
            return {
              value: theme,
              label: THEME_LABELS[theme].name,
              cardTheme: theme,
              preview: (
                <UnitMarkPreview
                  mark={themePiece ?? prefs.unitMark}
                  style={themePiece ?? 'compact'}
                />
              ),
            };
          })}
        />
      </fieldset>
      <MapLookSettings prefs={prefs} onChange={onChange} />
    </>
  );
}
