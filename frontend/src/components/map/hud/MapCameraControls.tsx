import type { CameraPosition } from '../../../utils/displayPrefs';
import { MapCameraBar } from './MapCameraBar';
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
  if (cameraPosition === 'hidden') {
    return null;
  }

  if (compact) {
    return (
      <MapZoomControls
        onZoomIn={onCompactZoomIn}
        onZoomOut={onCompactZoomOut}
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
      onZoomIn={onDesktopZoomIn}
      onZoomOut={onDesktopZoomOut}
      onResetCamera={onResetCamera}
    />
  );
}
