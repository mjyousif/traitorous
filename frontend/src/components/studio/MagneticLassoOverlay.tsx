import type { Point } from '../../types/mapPack';
import type { DrawnProvinceTerrain } from '../../utils/studio/applyDrawnProvince';
import {
  flattenMagneticSegments,
  type SnapMagneticResult,
} from '../../utils/studio/magneticLasso';

export interface MagneticLassoOverlayProps {
  active: boolean;
  terrain: DrawnProvinceTerrain | null;
  anchors: Point[];
  segments: Point[][];
  hoverSnap: SnapMagneticResult | null;
  previewSegment: Point[] | null;
  zoom: number;
}

function pointsToSvgPath(pts: Point[], closed = false): string {
  if (pts.length === 0) return '';
  const fmt = (n: number) => Math.round(n * 10) / 10;
  let d = `M${fmt(pts[0].x)} ${fmt(pts[0].y)}`;
  for (let i = 1; i < pts.length; i++) {
    d += `L${fmt(pts[i].x)} ${fmt(pts[i].y)}`;
  }
  if (closed) d += 'Z';
  return d;
}

export function MagneticLassoOverlay({
  active,
  terrain,
  anchors,
  segments,
  hoverSnap,
  previewSegment,
  zoom,
}: MagneticLassoOverlayProps) {
  if (!active) return null;

  const u = 1 / Math.max(0.4, zoom);
  const committedPts =
    segments.length > 0 ? flattenMagneticSegments(segments) : anchors;
  const fullPreviewPts =
    previewSegment && previewSegment.length > 0
      ? flattenMagneticSegments([...segments, previewSegment])
      : committedPts;

  const accentColor =
    terrain === 'SEA'
      ? '#38bdf8'
      : terrain === 'IMPASSABLE'
        ? '#f87171'
        : '#facc15';
  const closing = Boolean(hoverSnap?.closingLoop && anchors.length >= 3);

  const keyCounts = new Map<string, number>();

  return (
    <g pointerEvents="none" data-testid="studio-magnetic-lasso-overlay">
      {fullPreviewPts.length >= 3 && (
        <path
          d={pointsToSvgPath(fullPreviewPts, true)}
          fill={closing ? '#22c55e' : accentColor}
          fillOpacity={closing ? 0.24 : 0.14}
          stroke="none"
          data-testid="studio-magnetic-preview-fill"
        />
      )}

      {committedPts.length >= 2 && (
        <>
          <path
            d={pointsToSvgPath(committedPts)}
            fill="none"
            stroke="#0f172a"
            strokeWidth={3.8 * u}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={pointsToSvgPath(committedPts)}
            fill="none"
            stroke={accentColor}
            strokeWidth={2.1 * u}
            strokeLinecap="round"
            strokeLinejoin="round"
            data-testid="studio-magnetic-committed-path"
          />
        </>
      )}

      {previewSegment && previewSegment.length >= 2 && (
        <>
          <path
            d={pointsToSvgPath(previewSegment)}
            fill="none"
            stroke="#0f172a"
            strokeWidth={3.2 * u}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={pointsToSvgPath(previewSegment)}
            fill="none"
            stroke={closing ? '#22c55e' : '#ffffff'}
            strokeWidth={1.8 * u}
            strokeDasharray={`${5 * u} ${3.5 * u}`}
            strokeLinecap="round"
            strokeLinejoin="round"
            data-testid="studio-magnetic-live-segment"
          />
        </>
      )}

      {anchors.map((pt, idx) => {
        const isFirst = idx === 0;
        const canClose = isFirst && anchors.length >= 3;
        const baseKey = `anchor_${pt.x}_${pt.y}_${isFirst ? 'start' : 'mid'}`;
        const occ = (keyCounts.get(baseKey) ?? 0) + 1;
        keyCounts.set(baseKey, occ);
        const ptKey = `${baseKey}_${occ}`;
        return (
          <g
            key={ptKey}
            transform={`translate(${pt.x}, ${pt.y})`}
            data-testid={
              isFirst
                ? 'studio-magnetic-anchor-start'
                : `studio-magnetic-anchor-${idx}`
            }
          >
            {canClose && (
              <circle
                r={(closing ? 13 : 10) * u}
                fill={closing ? '#22c55e' : accentColor}
                fillOpacity={closing ? 0.35 : 0.2}
                stroke={closing ? '#22c55e' : accentColor}
                strokeWidth={1.6 * u}
              />
            )}
            <circle
              r={(isFirst ? 4.2 : 3.0) * u}
              fill={
                closing && isFirst
                  ? '#22c55e'
                  : isFirst
                    ? '#ffffff'
                    : accentColor
              }
              stroke="#0f172a"
              strokeWidth={1.2 * u}
            />
          </g>
        );
      })}

      {hoverSnap && !closing && (
        <circle
          cx={hoverSnap.point.x}
          cy={hoverSnap.point.y}
          r={(hoverSnap.snapped ? 3.4 : 2.4) * u}
          fill={hoverSnap.snapped ? '#38bdf8' : '#ffffff'}
          fillOpacity={0.9}
          stroke="#0f172a"
          strokeWidth={1.1 * u}
          data-testid="studio-magnetic-snap-cursor"
          data-snapped={String(hoverSnap.snapped)}
        />
      )}
    </g>
  );
}
