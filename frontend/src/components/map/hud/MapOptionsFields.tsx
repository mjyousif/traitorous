import displayStyles from '../../header/DisplaySettings.module.css';
import type { MapOptionPrefs } from '../mapOptions';

interface MapOptionsFieldsProps {
  prefs: MapOptionPrefs;
  onChange: (change: Partial<MapOptionPrefs>) => void;
}

/**
 * The map's own options: the Display settings' Map group and the panel beside the zoom
 * controls draw this one list, so a new map option is added in one place.
 */
export function MapOptionsFields({ prefs, onChange }: MapOptionsFieldsProps) {
  return (
    <fieldset className={displayStyles.displaySettingsGroup}>
      <legend>Map</legend>
      <label className={displayStyles.nativeControlRow}>
        <input
          type="checkbox"
          className={displayStyles.nativeControlInput}
          checked={prefs.smoothZoom}
          onChange={(event) => onChange({ smoothZoom: event.target.checked })}
          data-testid="map-option-smooth-zoom"
        />
        <span className={displayStyles.displayOptionText}>
          <span className={displayStyles.displayOptionName}>Smooth zoom</span>
          <span className={displayStyles.displayOptionDescription}>
            Ease between zoom levels on the zoom and Fit Map buttons. Off while
            your system asks for reduced motion.
          </span>
        </span>
      </label>
    </fieldset>
  );
}
