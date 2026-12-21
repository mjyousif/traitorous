export type ArtUploadContentType = 'image/svg+xml' | 'image/png' | 'image/webp';

export interface EncodedArtUpload {
  contentType: ArtUploadContentType;
  contentBase64: string;
  /** SVG source kept so the canvas can inline it before the pack reloads. */
  inlineSvgText: string | null;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result ?? '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

/** Encodes an uploaded file or generated SVG for the studio assets endpoint. */
export async function encodeArtUpload(
  fileOrSvg: File | { svgText: string; name?: string },
): Promise<EncodedArtUpload> {
  if (!(fileOrSvg instanceof File)) {
    return {
      contentType: 'image/svg+xml',
      contentBase64: btoa(unescape(encodeURIComponent(fileOrSvg.svgText))),
      inlineSvgText: fileOrSvg.svgText,
    };
  }
  const lower = fileOrSvg.name.toLowerCase();
  let contentType: ArtUploadContentType = 'image/svg+xml';
  let inlineSvgText: string | null = null;
  if (lower.endsWith('.png') || fileOrSvg.type === 'image/png') {
    contentType = 'image/png';
  } else if (lower.endsWith('.webp') || fileOrSvg.type === 'image/webp') {
    contentType = 'image/webp';
  } else {
    inlineSvgText = await fileOrSvg.text();
  }
  return {
    contentType,
    contentBase64: await fileToBase64(fileOrSvg),
    inlineSvgText,
  };
}
