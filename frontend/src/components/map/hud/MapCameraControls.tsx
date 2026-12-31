import type { CameraPosition } from '../../../utils/displayPrefs';
import type { ZoomLimit } from '../../../utils/mapCameraHelpers';
import { MapCameraBar, type MapCameraTool } from './MapCameraBar';
import { MapZoomControls } from './MapZoomControls';

export type { MapCameraTool };

export interface MapCameraControlsProps {
  compact?: boolean;
  cameraPosition?: CameraPosition;
  leftSidebarCollapsed?: boolean;
  rightSidebarCollapsed?: boolean;
  onToggleLeftSidebar?: () => void;
  onToggleRightSidebar?: () => void;
  /** Optional mode/tool buttons shown at the top of the zoom controls (e.g. Map Studio). */
  topTools?: MapCameraTool[];
  zoomLimit?: ZoomLimit;
  onZoomIn: () => void;
  onZoomOut: () => void;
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
  topTools,
  zoomLimit,
  onZoomIn,
  onZoomOut,
  onResetCamera,
}: MapCameraControlsProps) {
  if (cameraPosition === 'hidden') {
    return null;
  }

  if (compact) {
    return (
      <MapZoomControls
        topTools={topTools}
        zoomLimit={zoomLimit}
        onZoomIn={onZoomIn}
        onZoomOut={onZoomOut}
        onReset={onResetCamera}
      />
    );
  }

  const isLeft =
    cameraPosition === 'top-left' || cameraPosition === 'bottom-left';
  return (
    <MapCameraBar
      position={cameraPosition}
      collapsed={isLeft ? leftSidebarCollapsed : rightSidebarCollapsed}
      onToggleSidebar={isLeft ? onToggleLeftSidebar : onToggleRightSidebar}
      topTools={topTools}
      zoomLimit={zoomLimit}
      onZoomIn={onZoomIn}
      onZoomOut={onZoomOut}
      onResetCamera={onResetCamera}
    />
  );
}
