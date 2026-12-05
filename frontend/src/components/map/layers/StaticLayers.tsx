import type React from 'react';
import { memo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import { splitLongStrokes } from '../../../map/splitLongStrokes';
import type { LoadedArtAsset, MapViewBox } from '../../../types/mapPack';
import styles from './StaticLayers.module.css';

function renderArtContent(
  asset: LoadedArtAsset | undefined,
  viewBox: MapViewBox,
) {
  if (!asset) return null;
  const inner =
    asset.kind === 'image' ? (
      <image
        href={asset.url}
        x={viewBox.x}
        y={viewBox.y}
        width={viewBox.width}
        height={viewBox.height}
        preserveAspectRatio="none"
      />
    ) : (
      // Long outlines are drawn in short pieces, so zooming and dragging stay quick.
      <g dangerouslySetInnerHTML={{ __html: splitLongStrokes(asset.svg) }} />
    );

  const align = asset.alignment;
  if (!align) return inner;
  const ox = align.offsetX ?? 0;
  const oy = align.offsetY ?? 0;
  const scale = align.scale ?? 1;
  const opacity = align.opacity ?? 1;
  const transform =
    ox !== 0 || oy !== 0 || scale !== 1
      ? `translate(${ox}, ${oy}) scale(${scale})`
      : undefined;
  const style: React.CSSProperties | undefined = align.blendMode
    ? { mixBlendMode: align.blendMode as React.CSSProperties['mixBlendMode'] }
    : undefined;
  return (
    <g
      transform={transform}
      opacity={opacity !== 1 ? opacity : undefined}
      style={style}
    >
      {inner}
    </g>
  );
}

export const StaticBackgroundLayer = memo(() => {
  const { art, manifest, style } = useMapPack();
  if (!art.background) {
    return (
      <g className={styles.authenticBackgroundLayer} pointerEvents="none">
        <rect
          x={manifest.viewBox.x}
          y={manifest.viewBox.y}
          width={manifest.viewBox.width}
          height={manifest.viewBox.height}
          fill={style.theme.voidFill ?? '#2c2926'}
          data-testid="native-map-backdrop"
        />
      </g>
    );
  }
  return (
    <g className={styles.authenticBackgroundLayer} pointerEvents="none">
      {renderArtContent(art.background, manifest.viewBox)}
    </g>
  );
});

export const StaticForegroundLayer = memo(() => {
  const { art, manifest } = useMapPack();
  if (!art.foreground) return null;
  return (
    <g className="authentic-foreground-layer" pointerEvents="none">
      {renderArtContent(art.foreground, manifest.viewBox)}
    </g>
  );
});

export const StaticDefsLayer = memo(() => {
  const { art } = useMapPack();
  if (!art.defs || art.defs.kind !== 'svg') return null;
  return <g dangerouslySetInnerHTML={{ __html: art.defs.svg }} />;
});
