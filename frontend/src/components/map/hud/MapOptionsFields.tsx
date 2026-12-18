import type { UnitZoomScale } from '../../../utils/displayPrefs';
import displayStyles from '../../header/DisplaySettings.module.css';
import {
  SegmentedControl,
  type SegmentedOption,
} from '../../ui/SegmentedControl';
import type { MapOptionPrefs } from '../mapOptions';

export const UNIT_ZOOM_SCALE_OPTIONS: readonly SegmentedOption<UnitZoomScale>[] =
  [
    {
      value: 'map',
      label: 'Map',
      title: 'Constant size on the map (scales with territories)',
      testId: 'unit-zoom-scale-map',
    },
    {
      value: 'damped',
      label: 'Damped',
      title: 'Grows slower than the map when zoomed in',
      testId: 'unit-zoom-scale-damped',
    },
    {
      value: 'screen',
      label: 'Screen',
      title: 'Constant pixel size on screen at every zoom',
      testId: 'unit-zoom-scale-screen',
    },
  ];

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
      <div className={displayStyles.displaySettingItem}>
        <span className={displayStyles.displayOptionText}>
          <span className={displayStyles.displayOptionName}>
            Unit zoom scaling
          </span>
          <span className={displayStyles.displayOptionDescription}>
            Keep pieces constant on the map, damped when zoomed in, or constant
            on screen.
          </span>
        </span>
        <SegmentedControl
          value={prefs.unitZoomScale}
          options={UNIT_ZOOM_SCALE_OPTIONS}
          onChange={(unitZoomScale) => onChange({ unitZoomScale })}
          ariaLabel="Unit zoom scaling"
          tone="gold"
          size="sm"
          fullWidth
          testId="map-option-unit-zoom-scale"
        />
      </div>
    </fieldset>
  );
}
