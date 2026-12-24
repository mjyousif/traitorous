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
import { FadingPicture } from './FadingPicture';

/** A turn's new land and snow coming up over the last turn's (also in `ProvincesLayer`'s CSS). */
const TURN_FADE_MS = 500;
/** A close-up is only sharper than what it covers. */
const CLOSE_UP_FADE_MS = 200;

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
 * picture fades in over the one it replaces, so a turn changes the whole board softly, at once.
 * Close-ups of the squares on screen (`useCloseUps`) lie over the picture they belong to.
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
    const { shown = null, coming = [], onCovered } = painted ?? {};
    return (
      <g className="authentic-background-layer" pointerEvents="none">
        {!shown && renderArtContent(art.background, viewBox)}
        {/* One keyed list, so a picture that has faded in stays the same element under the next. */}
        {[
          shown && (
            <FadingPicture
              key={shown.id}
              url={shown.url}
              box={viewBox}
              duration={TURN_FADE_MS}
              instant
              testId="painted-map"
            />
          ),
          ...closeUps.map(({ url, box }) => (
            <FadingPicture
              key={url}
              url={url}
              box={box}
              duration={CLOSE_UP_FADE_MS}
              testId="painted-close-up"
            />
          )),
          ...coming.map(({ id, url }) => (
            <FadingPicture
              key={id}
              url={url}
              box={viewBox}
              duration={TURN_FADE_MS}
              onUp={() => onCovered?.(id)}
              testId="painted-map"
            />
          )),
        ]}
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
