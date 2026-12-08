import { LIMITS } from '@/shared';

/** Long edge kept: 4K, sharper than any phone or laptop screen shows a photo. */
const MAX_EDGE = 3840;
/** WebP at this quality is visually identical to the original, at a fraction of the size. */
const QUALITY = 0.92;

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Makes a picture smaller to send without making it look worse: re-encodes it as high-quality WebP
 * (JPEG where WebP cannot be written) and keeps the original whenever that is already smaller.
 * Only when the result is still over `maxBytes` (very large photos on database storage) does it
 * reduce the pixel size a step at a time, never the quality.
 */
export async function compressImage(file: Blob, maxBytes: number = LIMITS.imageBytes): Promise<Blob> {
  // Re-encoding would drop the animation.
  if (file.type === 'image/gif') return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    let edge = MAX_EDGE;
    for (let step = 0; step < 6; step++) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const draw = canvas.getContext('2d')!;
      draw.imageSmoothingQuality = 'high';
      draw.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let out = await encode(canvas, 'image/webp', QUALITY);
      if (out?.type !== 'image/webp') {
        // JPEG has no transparency, so put white behind it.
        draw.globalCompositeOperation = 'destination-over';
        draw.fillStyle = '#fff';
        draw.fillRect(0, 0, canvas.width, canvas.height);
        out = await encode(canvas, 'image/jpeg', QUALITY);
      }
      if (!out) break;
      if (file.size <= maxBytes && file.size <= out.size && scale === 1) return file;
      if (out.size <= maxBytes) return out.size < file.size || file.size > maxBytes ? out : file;
      edge = Math.round(Math.min(edge, Math.max(bitmap.width, bitmap.height)) * 0.85);
    }
  } finally {
    bitmap.close();
  }
  throw new Error('That image is too large to upload');
}
