export interface BakeDimensions {
  width: number;
  height: number;
}

const DEFAULT_BAKE_SCALE = 2;
const MAX_BAKE_DIMENSION = 4096;
const WEBP_QUALITY = 0.82;

export function isSvgFile(file: File): boolean {
  return (
    file.name.toLowerCase().endsWith('.svg') ||
    file.type.toLowerCase() === 'image/svg+xml'
  );
}

/**
 * Compute pixel dimensions for baking an uploaded background SVG, scaled to 2x `viewBox`
 * and clamped so neither side exceeds 4096px.
 */
export function computeBakeDimensions(
  viewBox: { width: number; height: number },
  scale = DEFAULT_BAKE_SCALE,
  maxDim = MAX_BAKE_DIMENSION,
): BakeDimensions {
  const rawW = Math.max(1, viewBox.width * scale);
  const rawH = Math.max(1, viewBox.height * scale);
  const largest = Math.max(rawW, rawH);
  if (largest <= maxDim) {
    return { width: Math.round(rawW), height: Math.round(rawH) };
  }
  const factor = maxDim / largest;
  return {
    width: Math.max(1, Math.round(rawW * factor)),
    height: Math.max(1, Math.round(rawH * factor)),
  };
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

/**
 * Bake an uploaded background SVG into a WebP (or PNG fallback) raster File in the browser
 * so Map Studio maps get smooth pan/zoom without server-side headless Chrome.
 */
export async function bakeSvgFileToWebp(
  file: File,
  viewBox: { width: number; height: number },
): Promise<File> {
  const { width, height } = computeBakeDimensions(viewBox);
  const svgBlob = new Blob([await file.text()], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('Could not decode uploaded SVG for raster baking.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable for SVG baking.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const webp = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY);
    if (webp && webp.type === 'image/webp') {
      return new File([webp], 'background.webp', { type: 'image/webp' });
    }
    const png = await canvasToBlob(canvas, 'image/png');
    if (png) {
      return new File([png], 'background.png', { type: 'image/png' });
    }
    throw new Error('Browser could not encode baked background image.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
