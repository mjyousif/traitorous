import {
  Maximize2,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import type React from 'react';
import { useRef, useState } from 'react';
import { useDismissableLayer } from '../../../hooks/useDismissableLayer';
import type { CameraPosition } from '../../../utils/displayPrefs';
import type { ZoomLimit } from '../../../utils/mapCameraHelpers';
import { useMapOptions } from '../mapOptions';
import styles from './MapCameraBar.module.css';
import { MapOptionsPanel } from './MapOptionsPanel';

export interface MapCameraBarProps {
  position?: CameraPosition;
  collapsed?: boolean;
  /** Shows the map-options button when options are writable. */
  showOptions?: boolean;
  onToggleSidebar?: () => void;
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
 * Desktop zoom and fit-map card, with the map options button under Fit Map.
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
  showOptions = true,
  onToggleSidebar,
  zoomLimit = null,
  onZoomIn,
  onZoomOut,
  onResetCamera,
}: MapCameraBarProps) {
  const mapOptions = useMapOptions();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsRootRef = useRef<HTMLDivElement>(null);
  const optionsTriggerRef = useRef<HTMLButtonElement>(null);
  useDismissableLayer({
    open: optionsOpen,
    rootRef: optionsRootRef,
    onDismiss: () => setOptionsOpen(false),
    restoreFocusRef: optionsTriggerRef,
  });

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

  const { onChange: onChangeMapOptions } = mapOptions;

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

      {/* Left out where nothing can save the options (tests, previews without App). */}
      {showOptions && onChangeMapOptions && (
        <>
          <span className={styles.separator} aria-hidden="true" />
          <div ref={optionsRootRef} className={styles.optionsRoot}>
            <CameraButton
              ref={optionsTriggerRef}
              data-open={optionsOpen ? 'true' : undefined}
              onClick={() => setOptionsOpen((prev) => !prev)}
              title="Map options"
              aria-label="Map options"
              aria-expanded={optionsOpen}
              aria-haspopup="dialog"
              data-testid="map-options-btn"
            >
              <SlidersHorizontal size={13} />
            </CameraButton>
            {optionsOpen && (
              <MapOptionsPanel
                position={position}
                options={{ ...mapOptions, onChange: onChangeMapOptions }}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
