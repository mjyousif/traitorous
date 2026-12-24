import type React from 'react';
import { memo } from 'react';
import { cleanSvg } from '../../../map/cleanSvg';
import { useMapPack } from '../../../map/mapPackStore';
import {
  isPreSplitAsset,
  splitLongStrokes,
} from '../../../map/splitLongStrokes';
import type { LoadedArtAsset, MapViewBox } from '../../../types/mapPack';
import { InlineSvg } from '../../ui/InlineSvg';
import type { CloseUp } from '../hooks/useCloseUps';
import type { LandPaintState } from '../hooks/useLandPaint';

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
      // Explicit viewBox bounds keep nested `<svg viewBox="...">` art pinned to the canonical
      // board coordinates even when the outer map `<svg>` carries an overscan margin.
      <svg
        x={viewBox.x}
        y={viewBox.y}
        width={viewBox.width}
        height={viewBox.height}
        overflow="visible"
      >
        <InlineSvg
          markup={
            isPreSplitAsset(asset)
              ? asset.svg
              : splitLongStrokes(cleanSvg(asset.svg))
          }
        />
      </svg>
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

/**
 * The look's background art, or the board's painted picture in its place (`useLandPaint`). A new
 * picture is drawn over the one it replaces until it is on screen, so the map never blinks.
 * Close-ups of the squares on screen (`useCloseUps`) lie over it.
 */
export const StaticBackgroundLayer = memo(
  ({
    painted,
    closeUps = [],
  }: {
    painted?: LandPaintState;
    closeUps?: CloseUp[];
  }) => {
    const { art, manifest, style } = useMapPack();
    const { viewBox } = manifest;
    if (!art.background) {
      return (
        <g className="authentic-background-layer" pointerEvents="none">
          <rect
            x={viewBox.x}
            y={viewBox.y}
            width={viewBox.width}
            height={viewBox.height}
            fill={style.theme.voidFill ?? '#2c2926'}
            data-testid="native-map-backdrop"
          />
        </g>
      );
    }
    const pictures = [painted?.shown, painted?.next].flatMap(
      (picture) => picture ?? [],
    );
    return (
      <g className="authentic-background-layer" pointerEvents="none">
        {!painted?.shown && renderArtContent(art.background, viewBox)}
        {pictures.map((picture) => (
          <image
            key={picture.url}
            href={picture.url}
            x={viewBox.x}
            y={viewBox.y}
            width={viewBox.width}
            height={viewBox.height}
            preserveAspectRatio="none"
            onLoad={picture === painted?.next ? painted.onNextShown : undefined}
            data-testid="painted-map"
          />
        ))}
        {closeUps.map(({ url, box }) => (
          <image
            key={url}
            href={url}
            x={box.x}
            y={box.y}
            width={box.width}
            height={box.height}
            preserveAspectRatio="none"
            data-testid="painted-close-up"
          />
        ))}
      </g>
    );
  },
);

/**
 * The pack's overlay texture (over the province fills, so it tints the owners' colours too),
 * then its foreground borders and coastlines. Neither ever takes the pointer.
 */
export const StaticForegroundLayer = memo(() => {
  const { art, manifest } = useMapPack();
  if (!art.overlay && !art.foreground) return null;
  return (
    <>
      {art.overlay && (
        <g
          className="map-overlay-layer"
          data-testid="map-overlay-layer"
          pointerEvents="none"
        >
          {renderArtContent(art.overlay, manifest.viewBox)}
        </g>
      )}
      {art.foreground && (
        <g className="authentic-foreground-layer" pointerEvents="none">
          {renderArtContent(art.foreground, manifest.viewBox)}
        </g>
      )}
    </>
  );
});

export const StaticDefsLayer = memo(() => {
  const { art } = useMapPack();
  if (!art.defs || art.defs.kind !== 'svg') return null;
  return <InlineSvg markup={art.defs.svg} />;
});
