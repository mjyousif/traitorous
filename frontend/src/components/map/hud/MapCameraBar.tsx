import {
  Maximize2,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
} from 'lucide-react';
import type React from 'react';
import type { CameraPosition } from '../../../utils/displayPrefs';
import type { ZoomLimit } from '../../../utils/mapCameraHelpers';
import styles from './MapCameraBar.module.css';

export interface MapCameraTool {
  id: string;
  label: string;
  icon: React.ReactNode;
  active: boolean;
  disabled?: boolean;
  testId?: string;
  onSelect: () => void;
}

export interface MapCameraBarProps {
  position?: CameraPosition;
  collapsed?: boolean;
  onToggleSidebar?: () => void;
  /** Optional mode/tool buttons shown at the top of the zoom controls (e.g. Map Studio). */
  topTools?: MapCameraTool[];
  /** The button for this end of the range is dimmed, but keeps its focus. */
  zoomLimit?: ZoomLimit;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetCamera: () => void;
}

/** One of the bar's small square icon buttons. */
function CameraButton(props: React.ComponentPropsWithRef<'button'>) {
  return <button type="button" className={styles.cameraBtn} {...props} />;
}

/**
 * Desktop zoom and fit-map card.
 * - `top-left`: floats in the upper-left corner with the left sidebar's collapse/expand button,
 *   and moves onto the 44px left rail when collapsed.
 * - `top-right`: floats in the upper-right corner with the right sidebar's collapse/expand button,
 *   and moves onto the 44px right rail when collapsed.
 * - `bottom-left` / `bottom-right`: floats in the chosen bottom corner (or at the bottom of the
 *   44px rail when collapsed) without a sidebar toggle, so each sidebar's collapse/expand button
 *   stays at its top corner.
 */
export function MapCameraBar({
  position = 'top-left',
  collapsed = false,
  onToggleSidebar,
  topTools,
  zoomLimit = null,
  onZoomIn,
  onZoomOut,
  onResetCamera,
}: MapCameraBarProps) {
  if (position === 'hidden') {
    return null;
  }

  const isTop = position === 'top-left' || position === 'top-right';
  const isLeft = position === 'top-left' || position === 'bottom-left';
  const SidebarIcon = isLeft
    ? collapsed
      ? PanelLeftOpen
      : PanelLeftClose
    : collapsed
      ? PanelRightOpen
      : PanelRightClose;

  const sidebarToggle =
    isTop && onToggleSidebar ? (
      <CameraButton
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
      </CameraButton>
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

      {topTools && topTools.length > 0 && (
        <>
          {topTools.map((tool) => (
            <CameraButton
              key={tool.id}
              data-testid={tool.testId}
              onClick={tool.disabled ? undefined : tool.onSelect}
              title={tool.label}
              aria-label={tool.label}
              aria-pressed={tool.active}
              aria-disabled={tool.disabled || undefined}
            >
              {tool.icon}
            </CameraButton>
          ))}
          <span className={styles.separator} aria-hidden="true" />
        </>
      )}

      <CameraButton
        onClick={onZoomIn}
        title="Zoom In"
        aria-label="Zoom In"
        aria-disabled={zoomLimit === 'max'}
      >
        <Plus size={14} />
      </CameraButton>

      <CameraButton
        onClick={onZoomOut}
        title="Zoom Out"
        aria-label="Zoom Out"
        aria-disabled={zoomLimit === 'min'}
      >
        <Minus size={14} />
      </CameraButton>

      <span className={styles.separator} aria-hidden="true" />

      <CameraButton
        onClick={onResetCamera}
        title="Fit Map"
        aria-label="Fit Map"
      >
        <Maximize2 size={13} />
      </CameraButton>
    </div>
  );
}
