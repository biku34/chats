import { randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { AUDIO_FORMATS, IMAGE_FORMATS, LIMITS, type MediaDto, type MediaInput } from '@/shared';
import { env } from '../../config/env';
import { AppError, badRequest } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { destroyStored, isStored, verifyStored } from './database';

export type Kind = 'image' | 'audio';

export const configured = () =>
  Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);

function client() {
  if (!configured()) {
    throw new AppError(503, 'UPLOADS_UNAVAILABLE', 'File uploads are not set up yet (Cloudinary keys are missing)');
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  return cloudinary;
}

export const folderFor = (workspaceId: string, kind: Kind) =>
  `chats/${workspaceId}/${kind === 'image' ? 'images' : 'audio'}`;

/** Cloudinary serves audio under its "video" resource type. */
const resourceType = (kind: Kind) => (kind === 'image' ? 'image' : 'video');

export function signUpload(workspaceId: string, kind: Kind) {
  const c = client();
  const params = {
    allowed_formats: (kind === 'image' ? IMAGE_FORMATS : AUDIO_FORMATS).join(','),
    // The folder is part of the signed public id, so it holds in both Cloudinary folder modes.
    public_id: `${folderFor(workspaceId, kind)}/${randomUUID()}`,
    timestamp: Math.floor(Date.now() / 1000),
  };
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${resourceType(kind)}/upload`,
    maxBytes: kind === 'image' ? LIMITS.imageBytes : LIMITS.audioBytes,
    fields: {
      ...params,
      api_key: env.CLOUDINARY_API_KEY,
      signature: c.utils.api_sign_request(params, env.CLOUDINARY_API_SECRET),
    },
  };
}

export interface AssetInfo {
  secure_url: string;
  bytes: number;
  format: string;
  width?: number;
  height?: number;
  duration?: number;
}

let fetchAsset = async (publicId: string, kind: Kind): Promise<AssetInfo> =>
  client().api.resource(publicId, { resource_type: resourceType(kind), media_metadata: true });

/** Test seam: replaces the Cloudinary Admin API lookup. */
export const setAssetFetcher = (fn: typeof fetchAsset) => {
  fetchAsset = fn;
};

/** Never trusts client metadata: checks the folder, then reads the asset back from Cloudinary. */
export async function verifyAsset(input: MediaInput, workspaceId: string, kind: Kind): Promise<MediaDto> {
  const prefix = `${folderFor(workspaceId, kind)}/`;
  if (!input.publicId.startsWith(prefix) || input.publicId.includes('..')) {
    throw badRequest('Attachment does not belong to this workspace');
  }
  if (isStored(input.publicId)) return verifyStored(input.publicId, workspaceId, kind, input.duration);
  let asset: AssetInfo;
  try {
    asset = await fetchAsset(input.publicId, kind);
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.warn({ err }, 'asset lookup failed');
    throw badRequest('Uploaded file could not be verified');
  }
  const maxBytes = kind === 'image' ? LIMITS.imageBytes : LIMITS.audioBytes;
  const formats = kind === 'image' ? IMAGE_FORMATS : AUDIO_FORMATS;
  const duration = asset.duration ?? input.duration;
  if (asset.bytes > maxBytes || !formats.includes(asset.format) || (duration ?? 0) > LIMITS.voiceSeconds + 2) {
    await destroyAsset(input.publicId, kind);
    throw badRequest('Uploaded file is too large, too long or an unsupported type');
  }
  return {
    publicId: input.publicId,
    url: asset.secure_url,
    bytes: asset.bytes,
    format: asset.format,
    ...(kind === 'image' ? { width: asset.width, height: asset.height } : { duration }),
  };
}

export async function destroyAsset(publicId: string, kind: Kind) {
  if (isStored(publicId)) return destroyStored(publicId);
  if (env.NODE_ENV === 'test') return;
  if (!configured()) return;
  try {
    await client().uploader.destroy(publicId, { resource_type: resourceType(kind), invalidate: true });
  } catch (err) {
    logger.warn({ err, publicId }, 'failed to delete Cloudinary asset');
  }
}
