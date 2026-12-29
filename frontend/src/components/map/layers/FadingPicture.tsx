import { memo, useEffect, useRef, useState } from 'react';
import type { MapViewBox } from '../../../types/mapPack';
import { prefersReducedMotion } from '../../../utils/cameraTween';

interface FadingPictureProps {
  url: string;
  box: MapViewBox;
  /** How long it takes to come up, in milliseconds. */
  duration: number;
  /** Fully there from the start, for a picture the board opens with. */
  instant?: boolean;
  /** Called once it hides what is under it. */
  onUp?: () => void;
  testId: string;
}

/** Slow at both ends. */
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * A picture on the map that fades in once it has loaded, so nothing on the board blinks. It is
 * stepped by hand: during a browser's own animation the picture is drawn softer, and it would
 * jump into focus at the end.
 */
export const FadingPicture = memo<FadingPictureProps>(
  ({ url, box, duration, instant = false, onUp, testId }) => {
    const imageRef = useRef<SVGImageElement>(null);
    const [phase, setPhase] = useState<'loading' | 'fading' | 'up'>(
      instant ? 'up' : 'loading',
    );
    const onUpRef = useRef(onUp);
    useEffect(() => {
      onUpRef.current = onUp;
    }, [onUp]);

    useEffect(() => {
      if (phase !== 'fading') return;
      const finish = () => {
        setPhase('up');
        onUpRef.current?.();
      };
      // A tab in the background gets no frames, and nobody watches it.
      if (document.hidden || prefersReducedMotion()) {
        finish();
        return;
      }
      let start: number | null = null;
      let frame = requestAnimationFrame(function step(now) {
        start ??= now;
        const t = (now - start) / duration;
        if (t >= 1) {
          finish();
          return;
        }
        imageRef.current?.setAttribute('opacity', String(ease(t)));
        frame = requestAnimationFrame(step);
      });
      return () => cancelAnimationFrame(frame);
    }, [phase, duration]);

    return (
      <image
        ref={imageRef}
        href={url}
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        preserveAspectRatio="none"
        opacity={phase === 'up' ? undefined : 0}
        onLoad={() => setPhase((now) => (now === 'loading' ? 'fading' : now))}
        data-testid={testId}
      />
    );
  },
);
