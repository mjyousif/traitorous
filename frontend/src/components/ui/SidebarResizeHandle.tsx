import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
} from '../../utils/sidebarWidth';
import styles from './SidebarResizeHandle.module.css';

const KEYBOARD_STEP = 16;
const KEYBOARD_STEP_LARGE = 32;

export interface SidebarResizeHandleProps {
  side: 'left' | 'right';
  width: number;
  otherOccupiedWidth: number;
  getWorkspaceWidth: () => number;
  onWidthChange: (width: number) => void;
  onResizeStateChange: (resizing: boolean) => void;
}

/**
 * Draggable edge handle for resizing an expanded desktop sidebar.
 * Supports pointer dragging, double-click to reset, and keyboard arrow keys.
 */
export const SidebarResizeHandle: React.FC<SidebarResizeHandleProps> = ({
  side,
  width,
  otherOccupiedWidth,
  getWorkspaceWidth,
  onWidthChange,
  onResizeStateChange,
}) => {
  const [dragging, setDragging] = useState(false);
  const cleanupDragRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupDragRef.current?.();
    };
  }, []);

  const clamp = (nextWidth: number) =>
    clampSidebarWidth(nextWidth, getWorkspaceWidth(), otherOccupiedWidth);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    cleanupDragRef.current?.();

    const startX = e.clientX;
    const startWidth = width;
    setDragging(true);
    onResizeStateChange(true);

    const handleMove = (ev: PointerEvent) => {
      const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
      onWidthChange(clamp(startWidth + delta));
    };

    const finish = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      cleanupDragRef.current = null;
      setDragging(false);
      onResizeStateChange(false);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    cleanupDragRef.current = finish;
  };

  const handleDoubleClick = () => {
    onWidthChange(clamp(DEFAULT_SIDEBAR_WIDTH));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP;
    const growKey = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
    const shrinkKey = side === 'left' ? 'ArrowLeft' : 'ArrowRight';

    if (e.key === growKey) {
      e.preventDefault();
      onWidthChange(clamp(width + step));
    } else if (e.key === shrinkKey) {
      e.preventDefault();
      onWidthChange(clamp(width - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onWidthChange(MIN_SIDEBAR_WIDTH);
    } else if (e.key === 'End') {
      e.preventDefault();
      onWidthChange(clamp(MAX_SIDEBAR_WIDTH));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      onWidthChange(clamp(DEFAULT_SIDEBAR_WIDTH));
    }
  };

  const maxAllowed = clamp(MAX_SIDEBAR_WIDTH);

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={
        side === 'left' ? 'Resize tools sidebar' : 'Resize orders sidebar'
      }
      aria-valuemin={MIN_SIDEBAR_WIDTH}
      aria-valuemax={maxAllowed}
      aria-valuenow={width}
      tabIndex={0}
      className={styles.resizeHandle}
      data-side={side}
      data-active={dragging ? 'true' : undefined}
      data-testid={`sidebar-resize-${side}`}
      onPointerDown={handlePointerDown}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
    />
  );
};
