import type { CameraPosition } from '../../../utils/displayPrefs';
import type { ZoomLimit } from '../../../utils/mapCameraHelpers';
import { MapCameraBar } from './MapCameraBar';
import { MapZoomControls } from './MapZoomControls';

export interface MapCameraControlsProps {
  compact?: boolean;
  cameraPosition?: CameraPosition;
  showOptions?: boolean;
  leftSidebarCollapsed?: boolean;
  rightSidebarCollapsed?: boolean;
  onToggleLeftSidebar?: () => void;
  onToggleRightSidebar?: () => void;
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
  showOptions = true,
  leftSidebarCollapsed,
  rightSidebarCollapsed,
  onToggleLeftSidebar,
  onToggleRightSidebar,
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
      showOptions={showOptions}
      collapsed={isLeft ? leftSidebarCollapsed : rightSidebarCollapsed}
      onToggleSidebar={isLeft ? onToggleLeftSidebar : onToggleRightSidebar}
      zoomLimit={zoomLimit}
      onZoomIn={onZoomIn}
      onZoomOut={onZoomOut}
      onResetCamera={onResetCamera}
    />
  );
}
