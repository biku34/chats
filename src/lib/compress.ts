import { LIMITS } from '@/shared';

/** Long edge kept after resizing: sharp on any screen, including screenshots with small text. */
const MAX_EDGE = 2560;

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Re-encodes a picture as WebP (JPEG where WebP cannot be written) at high quality, which usually
 * removes most of the size with no visible difference. The original is kept if it is already smaller.
 */
export async function compressImage(file: Blob): Promise<Blob> {
  // Re-encoding would drop the animation.
  if (file.type === 'image/gif') return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    let edge = MAX_EDGE;
    for (const quality of [0.86, 0.8, 0.74, 0.68]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const draw = canvas.getContext('2d')!;
      draw.imageSmoothingQuality = 'high';
      draw.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let out = await encode(canvas, 'image/webp', quality);
      if (out?.type !== 'image/webp') {
        // JPEG has no transparency, so put white behind it.
        draw.globalCompositeOperation = 'destination-over';
        draw.fillStyle = '#fff';
        draw.fillRect(0, 0, canvas.width, canvas.height);
        out = await encode(canvas, 'image/jpeg', quality);
      }
      if (!out) break;
      if (file.size <= LIMITS.storedBytes && file.size <= out.size) return file;
      if (out.size <= LIMITS.storedBytes) return out;
      edge = Math.round(edge * 0.8);
    }
  } finally {
    bitmap.close();
  }
  throw new Error('That image is too large to upload');
}
