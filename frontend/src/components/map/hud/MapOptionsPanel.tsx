import type { CameraPosition } from '../../../utils/displayPrefs';
import type { MapOptions } from '../mapOptions';
import { MapOptionsFields } from './MapOptionsFields';
import styles from './MapOptionsPanel.module.css';

interface MapOptionsPanelProps {
  /** The camera bar's corner: the panel opens toward the map from it. */
  position: Exclude<CameraPosition, 'hidden'>;
  options: Required<MapOptions>;
}

/**
 * The small panel the map options button under Fit Map opens beside the camera bar. The same
 * options sit in Display settings; both save through the player's display preferences.
 */
export function MapOptionsPanel({ position, options }: MapOptionsPanelProps) {
  const { onChange, ...prefs } = options;
  return (
    <div
      className={styles.panel}
      role="dialog"
      aria-label="Map options"
      data-side={position.endsWith('left') ? 'left' : 'right'}
      data-edge={position.startsWith('top') ? 'top' : 'bottom'}
      data-testid="map-options-panel"
    >
      <MapOptionsFields prefs={prefs} onChange={onChange} />
    </div>
  );
}
