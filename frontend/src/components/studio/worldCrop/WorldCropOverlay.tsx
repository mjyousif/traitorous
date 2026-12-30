import type React from 'react';
import type { CropHandle } from '../../../utils/studio/studioCamera';

export interface WorldCropOverlayProps {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  strokeUnit: number;
  interactive: boolean;
  showGuides: boolean;
  onHandlePointerDown: (handle: CropHandle, e: React.PointerEvent) => void;
}

/**
 * Photoshop/Figma-style crop overlay: dimmed outside scrim, rule-of-thirds guides while
 * resizing/moving, interior drag-to-move, and 8 zoom-invariant edge/corner resize handles.
 */
export function WorldCropOverlay({
  boxX,
  boxY,
  boxW,
  boxH,
  strokeUnit,
  interactive,
  showGuides,
  onHandlePointerDown,
}: WorldCropOverlayProps) {
  const edgeHit = Math.max(1.5 * strokeUnit, 1.2);
  const handleR = Math.max(2.6 * strokeUnit, 0.9);
  const cornerHit = Math.max(handleR * 2.2, 2.2);

  const scrimPath = `M-180 -90H180V90H-180Z M${boxX} ${boxY}H${boxX + boxW}V${boxY + boxH}H${boxX}Z`;

  const corners: {
    handle: CropHandle;
    x: number;
    y: number;
    cursor: string;
  }[] = [
    { handle: 'nw', x: boxX, y: boxY, cursor: 'nwse-resize' },
    { handle: 'ne', x: boxX + boxW, y: boxY, cursor: 'nesw-resize' },
    { handle: 'sw', x: boxX, y: boxY + boxH, cursor: 'nesw-resize' },
    { handle: 'se', x: boxX + boxW, y: boxY + boxH, cursor: 'nwse-resize' },
  ];

  const edges: {
    handle: CropHandle;
    x: number;
    y: number;
    w: number;
    h: number;
    cursor: string;
  }[] = [
    {
      handle: 'n',
      x: boxX,
      y: boxY - edgeHit * 0.5,
      w: boxW,
      h: edgeHit,
      cursor: 'ns-resize',
    },
    {
      handle: 's',
      x: boxX,
      y: boxY + boxH - edgeHit * 0.5,
      w: boxW,
      h: edgeHit,
      cursor: 'ns-resize',
    },
    {
      handle: 'w',
      x: boxX - edgeHit * 0.5,
      y: boxY,
      w: edgeHit,
      h: boxH,
      cursor: 'ew-resize',
    },
    {
      handle: 'e',
      x: boxX + boxW - edgeHit * 0.5,
      y: boxY,
      w: edgeHit,
      h: boxH,
      cursor: 'ew-resize',
    },
  ];

  return (
    <g data-testid="world-selector-bbox">
      {/* Dimmed area outside the active crop rectangle */}
      <path
        d={scrimPath}
        fill="rgba(10, 12, 16, 0.42)"
        fillRule="evenodd"
        pointerEvents="none"
      />

      {/* Subtle rule-of-thirds guides while dragging/resizing */}
      {showGuides && (
        <g
          stroke="rgba(252, 211, 77, 0.45)"
          strokeWidth={0.55 * strokeUnit}
          strokeDasharray={`${2 * strokeUnit} ${2 * strokeUnit}`}
          pointerEvents="none"
        >
          <line
            x1={boxX + boxW / 3}
            y1={boxY}
            x2={boxX + boxW / 3}
            y2={boxY + boxH}
          />
          <line
            x1={boxX + (boxW * 2) / 3}
            y1={boxY}
            x2={boxX + (boxW * 2) / 3}
            y2={boxY + boxH}
          />
          <line
            x1={boxX}
            y1={boxY + boxH / 3}
            x2={boxX + boxW}
            y2={boxY + boxH / 3}
          />
          <line
            x1={boxX}
            y1={boxY + (boxH * 2) / 3}
            x2={boxX + boxW}
            y2={boxY + (boxH * 2) / 3}
          />
        </g>
      )}

      {/* Crop border frame */}
      <rect
        x={boxX}
        y={boxY}
        width={boxW}
        height={boxH}
        fill="rgba(212, 163, 73, 0.08)"
        stroke="#fcd34d"
        strokeWidth={1.6 * strokeUnit}
        pointerEvents="none"
      />
      <rect
        x={boxX}
        y={boxY}
        width={boxW}
        height={boxH}
        fill="none"
        stroke="#141820"
        strokeWidth={0.55 * strokeUnit}
        strokeDasharray={`${3 * strokeUnit} ${2 * strokeUnit}`}
        pointerEvents="none"
      />

      {/* Direct-manipulation move area & resize handles */}
      {interactive && (
        <>
          <rect
            x={boxX}
            y={boxY}
            width={boxW}
            height={boxH}
            fill="transparent"
            style={{ cursor: 'move' }}
            data-testid="world-crop-move-area"
            onPointerDown={(e) => onHandlePointerDown('move', e)}
          />
          {edges.map((edge) => (
            <rect
              key={edge.handle}
              x={edge.x}
              y={edge.y}
              width={Math.max(0.1, edge.w)}
              height={Math.max(0.1, edge.h)}
              fill="transparent"
              style={{ cursor: edge.cursor }}
              data-testid={`world-crop-handle-${edge.handle}`}
              onPointerDown={(e) => onHandlePointerDown(edge.handle, e)}
            />
          ))}
          {corners.map((corner) => (
            <g
              key={corner.handle}
              style={{ cursor: corner.cursor }}
              data-testid={`world-crop-handle-${corner.handle}`}
              onPointerDown={(e) => onHandlePointerDown(corner.handle, e)}
            >
              <rect
                x={corner.x - cornerHit * 0.5}
                y={corner.y - cornerHit * 0.5}
                width={cornerHit}
                height={cornerHit}
                fill="transparent"
              />
              <rect
                x={corner.x - handleR * 0.5}
                y={corner.y - handleR * 0.5}
                width={handleR}
                height={handleR}
                fill="#fcd34d"
                stroke="#141820"
                strokeWidth={0.6 * strokeUnit}
              />
            </g>
          ))}
        </>
      )}
    </g>
  );
}
