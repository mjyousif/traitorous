import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { IconButton } from '../../ui/IconButton';
import styles from './MapZoomControls.module.css';

interface MapZoomControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  /** Fit the whole board on screen. */
  onReset: () => void;
}

/** A phone's zoom buttons, on the map: phones have no wheel and the tools rail is out of reach. */
export function MapZoomControls({
  onZoomIn,
  onZoomOut,
  onReset,
}: MapZoomControlsProps) {
  return (
    <div className={styles.mapZoomControls} role="group" aria-label="Map zoom">
      <IconButton
        tone="overlay"
        size="lg"
        className={styles.mapZoomBtn}
        aria-label="Zoom in"
        onClick={onZoomIn}
      >
        <ZoomIn size={20} />
      </IconButton>
      <IconButton
        tone="overlay"
        size="lg"
        className={styles.mapZoomBtn}
        aria-label="Zoom out"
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
