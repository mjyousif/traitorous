import { Check, Eye, EyeOff, Undo2, X } from 'lucide-react';
import type React from 'react';
import type { LoadedArtAsset, MapViewBox } from '../../types/mapPack';
import type { StudioLayerVisibility } from '../../utils/studio/studioTypes';
import { InlineSvg } from '../ui/InlineSvg';
import styles from './StudioCanvas.module.css';

export function renderStudioArt(
  asset: LoadedArtAsset | undefined,
  vb: MapViewBox,
) {
  if (!asset) return null;
  const inner =
    asset.kind === 'image' ? (
      <image
        href={asset.url}
        x={vb.x}
        y={vb.y}
        width={vb.width}
        height={vb.height}
        preserveAspectRatio="none"
      />
    ) : (
      <InlineSvg markup={asset.svg} />
    );
  const a = asset.alignment;
  if (!a) return inner;
  const transform =
    a.offsetX || a.offsetY || (a.scale !== undefined && a.scale !== 1)
      ? `translate(${a.offsetX ?? 0}, ${a.offsetY ?? 0}) scale(${a.scale ?? 1})`
      : undefined;
  return (
    <g
      transform={transform}
      opacity={a.opacity ?? 1}
      style={
        a.blendMode
          ? { mixBlendMode: a.blendMode as React.CSSProperties['mixBlendMode'] }
          : undefined
      }
    >
      {inner}
    </g>
  );
}

export interface StudioLayerHudProps {
  layers: StudioLayerVisibility;
  shifted: boolean;
  onToggleLayer: (key: keyof StudioLayerVisibility) => void;
}

export function StudioLayerHud({
  layers,
  shifted,
  onToggleLayer,
}: StudioLayerHudProps) {
  return (
    <div
      className={styles.canvasHudTopLeft}
      data-shifted={shifted ? 'true' : undefined}
    >
      {(
        [
          ['borders', 'Borders'],
          ['graph', 'Graph'],
          ['markers', 'Markers'],
          ['labels', 'Labels'],
        ] as [keyof StudioLayerVisibility, string][]
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          className={styles.layerToggleBtn}
          data-active={layers[key]}
          onClick={() => onToggleLayer(key)}
        >
          {layers[key] ? <Eye size={12} /> : <EyeOff size={12} />}
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

export interface StudioLassoHudProps {
  count: number;
  shifted: boolean;
  onUndoPoint: () => void;
  onCloseLoop: () => void;
  onCancelLoop: () => void;
}

export function StudioLassoHud({
  count,
  shifted,
  onUndoPoint,
  onCloseLoop,
  onCancelLoop,
}: StudioLassoHudProps) {
  return (
    <div
      className={styles.lassoHud}
      data-shifted={shifted ? 'true' : undefined}
      data-testid="studio-canvas-lasso-hud"
    >
      <button
        type="button"
        className={styles.layerToggleBtn}
        title="Undo last point (Backspace)"
        onClick={onUndoPoint}
      >
        <Undo2 size={12} />
        <span>Back</span>
      </button>
      <button
        type="button"
        className={styles.layerToggleBtn}
        data-active={count >= 3}
        disabled={count < 3}
        title="Close loop and create province (Enter)"
        onClick={onCloseLoop}
      >
        <Check size={12} />
        <span>Close</span>
      </button>
      <button
        type="button"
        className={styles.layerToggleBtn}
        title="Cancel active loop (Escape)"
        onClick={onCancelLoop}
      >
        <X size={12} />
      </button>
    </div>
  );
}
