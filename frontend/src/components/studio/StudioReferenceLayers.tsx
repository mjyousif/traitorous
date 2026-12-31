import { useMemo } from 'react';
import type { MapViewBox, Point } from '../../types/mapPack';
import type { StudioReferenceUnderlayVisibility } from '../../utils/studio/studioTypes';
import type {
  LockedSilhouetteData,
  ProjectedLine,
  ProjectedPolygon,
} from '../../utils/studio/worldCrop/types';

function ringToPath(ring: Point[]): string {
  if (ring.length < 2) return '';
  const fmt = (n: number) => Math.round(n * 10) / 10;
  let d = `M${fmt(ring[0].x)} ${fmt(ring[0].y)}`;
  for (let i = 1; i < ring.length; i++) {
    d += `L${fmt(ring[i].x)} ${fmt(ring[i].y)}`;
  }
  return `${d}Z`;
}

export function polygonsToPath(polys: ProjectedPolygon[]): string {
  const parts: string[] = [];
  for (const poly of polys) {
    if (poly.outer.length >= 3) parts.push(ringToPath(poly.outer));
    for (const hole of poly.holes) {
      if (hole.length >= 3) parts.push(ringToPath(hole));
    }
  }
  return parts.join('');
}

function linesToPath(lines: ProjectedLine[] | undefined): string {
  if (!lines || lines.length === 0) return '';
  const fmt = (n: number) => Math.round(n * 10) / 10;
  const parts: string[] = [];
  for (const line of lines) {
    if (line.length < 2) continue;
    let d = `M${fmt(line[0].x)} ${fmt(line[0].y)}`;
    for (let i = 1; i < line.length; i++) {
      d += `L${fmt(line[i].x)} ${fmt(line[i].y)}`;
    }
    parts.push(d);
  }
  return parts.join('');
}

export interface StudioSilhouetteBackdropProps {
  silhouette?: LockedSilhouetteData;
  viewBox: MapViewBox;
  visible: boolean;
  oceanColor?: string;
  landColor?: string;
}

/**
 * Unclaimed water and land silhouette rendered beneath drawn provinces when a
 * map has a world-crop coastline, so creators can see coastlines and open water
 * before any province is drawn.
 */
export function StudioSilhouetteBackdrop({
  silhouette,
  viewBox,
  visible,
  oceanColor = '#1f4156',
  landColor = '#cbb89d',
}: StudioSilhouetteBackdropProps) {
  const landPathD = useMemo(
    () => (silhouette ? polygonsToPath(silhouette.landPolygons) : ''),
    [silhouette],
  );
  if (!visible || !silhouette || !landPathD) return null;

  return (
    <g pointerEvents="none" data-testid="studio-coastline-backdrop">
      <rect
        x={viewBox.x}
        y={viewBox.y}
        width={viewBox.width}
        height={viewBox.height}
        fill={oceanColor}
      />
      <path d={landPathD} fill={landColor} fillRule="evenodd" />
    </g>
  );
}

export interface StudioReferenceOverlaysProps {
  silhouette?: LockedSilhouetteData;
  underlays: StudioReferenceUnderlayVisibility;
  zoom: number;
  visible: boolean;
}

/**
 * Vector coastline, river, country-border, and state-border guides rendered
 * over provinces during Borders authoring so magnetic snapping lines remain
 * visible even when carving or adjoining existing territories.
 */
export function StudioReferenceOverlays({
  silhouette,
  underlays,
  zoom,
  visible,
}: StudioReferenceOverlaysProps) {
  const paths = useMemo(() => {
    if (!silhouette) {
      return { coast: '', rivers: '', borders: '', admin1: '' };
    }
    return {
      coast: polygonsToPath(silhouette.landPolygons),
      rivers: linesToPath(silhouette.riverLines),
      borders: linesToPath(silhouette.borderLines),
      admin1: linesToPath(silhouette.admin1Lines),
    };
  }, [silhouette]);

  if (!visible || !silhouette) return null;
  const u = 1 / Math.max(0.4, zoom);

  return (
    <g pointerEvents="none" data-testid="studio-reference-overlays">
      {underlays.rivers && paths.rivers && (
        <path
          d={paths.rivers}
          fill="none"
          stroke="#2563eb"
          strokeOpacity={0.55}
          strokeWidth={1.35 * u}
          strokeLinecap="round"
          data-testid="studio-ref-rivers"
        />
      )}
      {underlays.admin1 && paths.admin1 && (
        <path
          d={paths.admin1}
          fill="none"
          stroke="#57534e"
          strokeOpacity={0.48}
          strokeWidth={0.9 * u}
          strokeDasharray={`${2.5 * u} ${3.5 * u}`}
          data-testid="studio-ref-admin1"
        />
      )}
      {underlays.borders && paths.borders && (
        <path
          d={paths.borders}
          fill="none"
          stroke="#334155"
          strokeOpacity={0.65}
          strokeWidth={1.15 * u}
          strokeDasharray={`${5 * u} ${4 * u}`}
          data-testid="studio-ref-borders"
        />
      )}
      {underlays.coastline && paths.coast && (
        <path
          d={paths.coast}
          fill="none"
          stroke="#1c1917"
          strokeOpacity={0.78}
          strokeWidth={1.3 * u}
          strokeLinejoin="round"
          data-testid="studio-ref-coastline"
        />
      )}
    </g>
  );
}
