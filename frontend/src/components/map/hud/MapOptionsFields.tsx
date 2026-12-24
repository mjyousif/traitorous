import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '../../../utils/cameraTween';
import displayStyles from '../../header/DisplaySettings.module.css';
import type { MapOptionPrefs } from '../mapOptions';

interface MapOptionsFieldsProps {
  prefs: MapOptionPrefs;
  onChange: (change: Partial<MapOptionPrefs>) => void;
  /** Omit the fieldset and "Map" legend when embedded inside an existing Map group. */
  bare?: boolean;
}

/**
 * The map's own options: the Display settings' Map group and the panel beside the zoom
 * controls draw this one list, so a new map option is added in one place.
 */
export function MapOptionsFields({
  prefs,
  onChange,
  bare = false,
}: MapOptionsFieldsProps) {
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onUpdate = () => setReducedMotion(query.matches);
    onUpdate();
    query.addEventListener('change', onUpdate);
    return () => query.removeEventListener('change', onUpdate);
  }, []);

  const row = (
    <label
      className={displayStyles.nativeControlRow}
      style={
        reducedMotion ? { opacity: 0.5, cursor: 'not-allowed' } : undefined
      }
    >
      <input
        type="checkbox"
        className={displayStyles.nativeControlInput}
        checked={reducedMotion ? false : prefs.smoothZoom}
        disabled={reducedMotion}
        onChange={(event) => onChange({ smoothZoom: event.target.checked })}
        data-testid="map-option-smooth-zoom"
      />
      <span className={displayStyles.displayOptionText}>
        <span className={displayStyles.displayOptionName}>Smooth zoom</span>
        {reducedMotion && (
          <span className={displayStyles.displayOptionDescription}>
            Disabled because reduced motion is on.
          </span>
        )}
      </span>
    </label>
  );

  if (bare) return row;

  return (
    <fieldset className={displayStyles.displaySettingsGroup}>
      <legend>Map</legend>
      {row}
    </fieldset>
  );
}
