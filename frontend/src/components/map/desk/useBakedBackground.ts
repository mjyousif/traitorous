import { type RefObject, useEffect } from 'react';

export type BackgroundPainter = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
) => void;

/** How long a size must hold before the image is painted again, in milliseconds. */
export const REPAINT_SETTLE_MS = 120;

/**
 * Paints `paint` into an image the size of the element's padding box, in device pixels, and
 * shows it as the element's background. It paints again once the element's size or the device
 * pixel ratio stops changing; until then the last image stretches to fit.
 *
 * The image is set on the element directly, with `data-baked` once it is there, so a resize never
 * re-renders React. Where there is no canvas or ResizeObserver (tests), nothing is painted and the
 * element keeps its CSS.
 */
export function useBakedBackground(
  ref: RefObject<HTMLElement | null>,
  paint: BackgroundPainter,
): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let url: string | null = null;
    let timer: number | null = null;
    let painted = '';
    let disposed = false;

    const repaint = () => {
      timer = null;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(el.clientWidth * dpr);
      const h = Math.round(el.clientHeight * dpr);
      const theme = document.documentElement.dataset.theme ?? '';
      const key = `${w}x${h}@${dpr}:${theme}`;
      if (w === 0 || h === 0 || key === painted) return;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      paint(ctx, w, h, dpr);
      painted = key;
      canvas.toBlob((blob) => {
        if (!blob || disposed) return;
        const next = URL.createObjectURL(blob);
        el.style.backgroundImage = `url("${next}")`;
        el.dataset.baked = 'true';
        if (url) URL.revokeObjectURL(url);
        url = next;
      });
    };
    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer);
      // The first paint goes at once; later ones wait for a resize to settle.
      timer = window.setTimeout(repaint, painted ? REPAINT_SETTLE_MS : 0);
    };

    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    const themeObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(schedule)
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    // A change of browser zoom or screen changes the device pixel ratio without resizing
    // anything. Each query matches one ratio, so a new one is made after every change.
    let dprQuery: MediaQueryList | null = null;
    const onDprChange = () => {
      watchDpr();
      schedule();
    };
    const watchDpr = () => {
      dprQuery?.removeEventListener('change', onDprChange);
      dprQuery =
        window.matchMedia?.(
          `(resolution: ${window.devicePixelRatio || 1}dppx)`,
        ) ?? null;
      dprQuery?.addEventListener('change', onDprChange);
    };
    watchDpr();
    schedule();

    return () => {
      disposed = true;
      observer.disconnect();
      themeObserver?.disconnect();
      dprQuery?.removeEventListener('change', onDprChange);
      if (timer !== null) window.clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
      el.style.backgroundImage = '';
      delete el.dataset.baked;
    };
  }, [ref, paint]);
}
