import type { CameraPosition } from '../../../utils/displayPrefs';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { useMapOptions } from '../mapOptions';
import { MapCameraBar } from './MapCameraBar';
import styles from './MapCameraControls.module.css';
import { UNIT_ZOOM_SCALE_OPTIONS } from './MapOptionsFields';
import { MapZoomControls } from './MapZoomControls';

export interface MapCameraControlsProps {
  compact?: boolean;
  cameraPosition?: CameraPosition;
  leftSidebarCollapsed?: boolean;
  rightSidebarCollapsed?: boolean;
  onToggleLeftSidebar?: () => void;
  onToggleRightSidebar?: () => void;
  onCompactZoomIn: () => void;
  onCompactZoomOut: () => void;
  onDesktopZoomIn: () => void;
  onDesktopZoomOut: () => void;
  onResetCamera: () => void;
}

/**
 * Chooses between the phone touch zoom buttons (`MapZoomControls`) and the
 * desktop floating/rail camera bar (`MapCameraBar`).
 */
export function MapCameraControls({
  compact,
  cameraPosition = 'top-left',
  leftSidebarCollapsed,
  rightSidebarCollapsed,
  onToggleLeftSidebar,
  onToggleRightSidebar,
  onCompactZoomIn,
  onCompactZoomOut,
  onDesktopZoomIn,
  onDesktopZoomOut,
  onResetCamera,
}: MapCameraControlsProps) {
  const { unitZoomScale, onChange: onChangeMapOptions } = useMapOptions();

  const unitZoomPill = onChangeMapOptions ? (
    <div
      className={styles.unitZoomPill}
      data-testid="unit-zoom-scale-pill"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <span className={styles.unitZoomLabel}>Units</span>
      <SegmentedControl
        value={unitZoomScale}
        options={UNIT_ZOOM_SCALE_OPTIONS}
        onChange={(next) => onChangeMapOptions({ unitZoomScale: next })}
        ariaLabel="Quick unit zoom scaling toggle"
        tone="gold"
        size="sm"
        testId="unit-zoom-scale-quick-toggle"
      />
    </div>
  ) : null;

  if (cameraPosition === 'hidden') {
    return unitZoomPill;
  }

  if (compact) {
    return (
      <>
        {unitZoomPill}
        <MapZoomControls
          onZoomIn={onCompactZoomIn}
          onZoomOut={onCompactZoomOut}
          onReset={onResetCamera}
        />
      </>
    );
  }

  const isLeft =
    cameraPosition === 'top-left' || cameraPosition === 'bottom-left';
  return (
    <>
      {unitZoomPill}
      <MapCameraBar
        position={cameraPosition}
        collapsed={isLeft ? leftSidebarCollapsed : rightSidebarCollapsed}
        onToggleSidebar={isLeft ? onToggleLeftSidebar : onToggleRightSidebar}
        onZoomIn={onDesktopZoomIn}
        onZoomOut={onDesktopZoomOut}
        onResetCamera={onResetCamera}
      />
    </>
  );
}
