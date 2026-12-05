import { IMAGE_MIME, LIMITS, type MediaInput } from '@/shared';
import { api } from './api';

interface Signature {
  uploadUrl: string;
  maxBytes: number;
  fields: Record<string, string | number>;
}

export function imageProblem(file: File) {
  if (!IMAGE_MIME.includes(file.type)) return `${file.name}: use JPG, PNG, WebP or GIF`;
  if (file.size > LIMITS.imageBytes) return `${file.name}: images must be 10 MB or smaller`;
  return null;
}

export async function upload(
  workspaceId: string,
  kind: 'image' | 'audio',
  file: Blob,
  duration?: number,
): Promise<MediaInput> {
  const { uploadUrl, maxBytes, fields } = await api<Signature>('/uploads/sign', {
    method: 'POST',
    body: { kind, workspaceId },
  });
  if (file.size > maxBytes) throw new Error('That file is too large');
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  form.append('file', file);
  const res = await fetch(uploadUrl, { method: 'POST', body: form });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message ?? 'Upload failed');
  return {
    url: data.secure_url,
    publicId: data.public_id,
    bytes: data.bytes,
    format: data.format,
    width: data.width,
    height: data.height,
    ...(kind === 'audio' ? { duration: duration ?? data.duration } : {}),
  };
}

const transform = (url: string, params: string) => url.replace('/upload/', `/upload/${params}/`);
export const thumbUrl = (url: string) => transform(url, 'c_fill,w_240,h_240,f_auto,q_auto');
export const fullUrl = (url: string) => transform(url, 'f_auto,q_auto');
