import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { ZoomLimit } from '../../../utils/mapCameraHelpers';
import { IconButton } from '../../ui/IconButton';
import type { MapCameraTool } from './MapCameraBar';
import styles from './MapZoomControls.module.css';

interface MapZoomControlsProps {
  /** Optional mode/tool buttons shown at the top of the zoom controls (e.g. Map Studio). */
  topTools?: MapCameraTool[];
  /** The button for this end of the range is dimmed. */
  zoomLimit?: ZoomLimit;
  onZoomIn: () => void;
  onZoomOut: () => void;
  /** Fit the whole board on screen. */
  onReset: () => void;
}

/** A phone's zoom buttons, on the map: phones have no wheel and the tools rail is out of reach. */
export function MapZoomControls({
  topTools,
  zoomLimit = null,
  onZoomIn,
  onZoomOut,
  onReset,
}: MapZoomControlsProps) {
  return (
    <div className={styles.mapZoomControls} role="group" aria-label="Map zoom">
      {topTools && topTools.length > 0 && (
        <>
          {topTools.map((tool) => (
            <IconButton
              key={tool.id}
              tone={tool.active ? 'gold' : 'overlay'}
              size="lg"
              className={styles.mapZoomBtn}
              aria-label={tool.label}
              aria-pressed={tool.active}
              disabled={tool.disabled}
              data-testid={tool.testId}
              onClick={tool.onSelect}
            >
              {tool.icon}
            </IconButton>
          ))}
          <span className={styles.separator} aria-hidden="true" />
        </>
      )}
      <IconButton
        tone="overlay"
        size="lg"
        className={styles.mapZoomBtn}
        aria-label="Zoom in"
        aria-disabled={zoomLimit === 'max'}
        onClick={onZoomIn}
      >
        <ZoomIn size={20} />
      </IconButton>
      <IconButton
        tone="overlay"
        size="lg"
        className={styles.mapZoomBtn}
        aria-label="Zoom out"
        aria-disabled={zoomLimit === 'min'}
        onClick={onZoomOut}
      >
        <ZoomOut size={20} />
      </IconButton>
      <IconButton
        tone="overlay"
        size="lg"
        className={styles.mapZoomBtn}
        aria-label="Fit Map"
        onClick={onReset}
      >
        <Maximize2 size={18} />
      </IconButton>
    </div>
  );
}
