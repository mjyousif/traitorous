import {
  Maximize2,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
} from 'lucide-react';
import type { CameraPosition } from '../../../utils/displayPrefs';
import styles from './MapCameraBar.module.css';

export interface MapCameraBarProps {
  position?: CameraPosition;
  collapsed?: boolean;
  onToggleSidebar?: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetCamera: () => void;
}

/**
 * Desktop zoom and fit-map card.
 * - `top-left` / `bottom-left`: floats in the chosen left corner with the left sidebar's
 *   collapse/expand button, and moves onto the 44px left rail when collapsed.
 * - `top-right` / `bottom-right`: floats in the chosen right corner with the right sidebar's
 *   collapse/expand button, and moves onto the 44px right rail when collapsed.
 */
export function MapCameraBar({
  position = 'top-left',
  collapsed = false,
  onToggleSidebar,
  onZoomIn,
  onZoomOut,
  onResetCamera,
}: MapCameraBarProps) {
  if (position === 'hidden') {
    return null;
  }

  const isLeft = position === 'top-left' || position === 'bottom-left';
  const SidebarIcon = isLeft
    ? collapsed
      ? PanelLeftOpen
      : PanelLeftClose
    : collapsed
      ? PanelRightOpen
      : PanelRightClose;

  const sidebarToggle = onToggleSidebar ? (
    <button
      type="button"
      className={styles.cameraBtn}
      data-testid={
        isLeft
          ? collapsed
            ? 'tools-sidebar-expand-btn'
            : 'tools-sidebar-collapse-btn'
          : collapsed
            ? 'macro-sidebar-expand-btn'
            : 'macro-sidebar-collapse-btn'
      }
      onClick={onToggleSidebar}
      title={
        isLeft
          ? collapsed
            ? 'Expand Chancellery Tools & Intel'
            : 'Collapse Tools Sidebar'
          : collapsed
            ? 'Expand Tactical Command & Orders'
            : 'Collapse Tactical Orders'
      }
      aria-label={
        isLeft
          ? collapsed
            ? 'Expand Tools Sidebar'
            : 'Collapse Tools Sidebar'
          : collapsed
            ? 'Expand Tactical Orders'
            : 'Collapse Tactical Orders'
      }
    >
      <SidebarIcon size={14} />
    </button>
  ) : null;

  return (
    <div
      className={styles.mapCameraBar}
      data-testid="map-camera-bar"
      data-position={position}
      data-collapsed={collapsed ? 'true' : undefined}
      role="group"
      aria-label="Map view and camera controls"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {sidebarToggle && (
        <>
          {sidebarToggle}
          <span
            className={styles.separator}
            data-divider="sidebar"
            aria-hidden="true"
          />
        </>
      )}

      <button
        type="button"
        className={styles.cameraBtn}
        onClick={onZoomIn}
        title="Zoom In"
        aria-label="Zoom In"
      >
        <Plus size={14} />
      </button>

      <button
        type="button"
        className={styles.cameraBtn}
        onClick={onZoomOut}
        title="Zoom Out"
        aria-label="Zoom Out"
      >
        <Minus size={14} />
      </button>

      <span className={styles.separator} aria-hidden="true" />

      <button
        type="button"
        className={styles.cameraBtn}
        onClick={onResetCamera}
        title="Fit Map"
        aria-label="Fit Map"
      >
        <Maximize2 size={13} />
      </button>
    </div>
  );
}
