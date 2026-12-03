import { memo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { LoadedArtAsset, MapViewBox } from '../../../types/mapPack';
import styles from './StaticLayers.module.css';

function renderArtContent(
  asset: LoadedArtAsset | undefined,
  viewBox: MapViewBox,
) {
  if (!asset) return null;
  if (asset.kind === 'image') {
    return (
      <image
        href={asset.url}
        x={viewBox.x}
        y={viewBox.y}
        width={viewBox.width}
        height={viewBox.height}
        preserveAspectRatio="none"
      />
    );
  }
  return <g dangerouslySetInnerHTML={{ __html: asset.svg }} />;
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
          fill={style.theme.seaFill}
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
