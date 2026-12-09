import { type RefObject, useRef } from 'react';
import { paintDesk, paintFrameShadow } from './deskPainting';
import styles from './MapDesk.module.css';
import { useBakedBackground } from './useBakedBackground';

/**
 * Paints the wooden desk the board lies on as the map container's background. It shows wherever
 * the board does not reach. Its look is painted once into an image (`deskPainting.ts`), because
 * as CSS it was redrawn for every frame of a pan or zoom on machines without GPU compositing
 * (#621). The container keeps its flat base colour until the image is ready.
 */
export function useMapDesk(containerRef: RefObject<HTMLElement | null>): void {
  useBakedBackground(containerRef, paintDesk);
}

/**
 * The brass frame over the part of the map the sidebars leave uncovered, with a shadow inside it
 * that darkens the board's edges. The border is CSS; the shadow is painted into an image. It goes
 * last in the map container, over the board and under the map's HUD.
 */
export function MapFrame() {
  const ref = useRef<HTMLDivElement>(null);
  useBakedBackground(ref, paintFrameShadow);
  return (
    <div
      ref={ref}
      className={styles.frame}
      data-testid="map-frame"
      aria-hidden="true"
    />
  );
}
