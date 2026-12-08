import express, { Router } from 'express';
import { z } from 'zod';
import { AUDIO_FORMATS, IMAGE_FORMATS, LIMITS, objectId, type MediaDto } from '@/shared';
import { workspaceAccess } from '../../lib/access';
import { badRequest, notFound } from '../../lib/errors';
import { h, idParam, parse } from '../../lib/http';
import { uploadLimiter } from '../../middleware/rateLimit';
import { folderFor } from './folder';
import { Media } from '../../models';

/**
 * Media kept in MongoDB, used when Cloudinary is not configured. The browser compresses files
 * before sending them, and the size cap stays under the serverless request limit.
 */
const PREFIX = 'db-';

const starts = (data: Buffer, text: string, at = 0) => data.subarray(at, at + text.length).toString('latin1') === text;

/** The type is read from the bytes; whatever the client claims is ignored. */
function sniff(data: Buffer, kind: 'image' | 'audio'): { format: string; mime: string } | null {
  if (kind === 'image') {
    if (starts(data, '\xff\xd8\xff')) return { format: 'jpg', mime: 'image/jpeg' };
    if (starts(data, '\x89PNG')) return { format: 'png', mime: 'image/png' };
    if (starts(data, 'GIF8')) return { format: 'gif', mime: 'image/gif' };
    if (starts(data, 'RIFF') && starts(data, 'WEBP', 8)) return { format: 'webp', mime: 'image/webp' };
    return null;
  }
  if (starts(data, '\x1a\x45\xdf\xa3')) return { format: 'webm', mime: 'audio/webm' };
  if (starts(data, 'OggS')) return { format: 'ogg', mime: 'audio/ogg' };
  if (starts(data, 'ftyp', 4)) return { format: 'mp4', mime: 'audio/mp4' };
  if (starts(data, 'RIFF') && starts(data, 'WAVE', 8)) return { format: 'wav', mime: 'audio/wav' };
  if (starts(data, 'ID3') || starts(data, '\xff\xfb') || starts(data, '\xff\xf3')) return { format: 'mp3', mime: 'audio/mpeg' };
  if (starts(data, '\xff\xf1') || starts(data, '\xff\xf9')) return { format: 'aac', mime: 'audio/aac' };
  return null;
}

const folder = (workspaceId: string, kind: 'image' | 'audio') => `${folderFor(workspaceId, kind)}/${PREFIX}`;

export const isStored = (publicId: string) => publicId.split('/').pop()!.startsWith(PREFIX);
const storedId = (publicId: string) => publicId.split('/').pop()!.slice(PREFIX.length);

export async function verifyStored(
  publicId: string,
  workspaceId: string,
  kind: 'image' | 'audio',
  duration?: number,
): Promise<MediaDto> {
  const id = storedId(publicId);
  const found = objectId.safeParse(id).success
    ? await Media.findOneAndUpdate({ _id: id, workspaceId, kind }, { attached: true }, { projection: { data: 0 }, new: true })
    : null;
  if (!found) throw badRequest('Uploaded file could not be verified');
  return {
    publicId: `${folder(workspaceId, kind)}${found.id}`,
    url: `/api/v1/media/${found.id}`,
    bytes: found.bytes ?? undefined,
    format: found.format ?? undefined,
    ...(kind === 'audio' && duration ? { duration } : {}),
  };
}

export async function destroyStored(publicId: string) {
  const id = storedId(publicId);
  if (objectId.safeParse(id).success) await Media.deleteOne({ _id: id });
}

export const mediaRouter = Router();

mediaRouter.get(
  '/media/:id',
  h(async (req, res) => {
    const file = await Media.findById(idParam(req));
    if (!file) throw notFound('File');
    await workspaceAccess(file.workspaceId, req.userId);
    const data = Buffer.from(file.data as unknown as Buffer);
    res.set({ 'Content-Type': file.mime!, 'Cache-Control': 'private, max-age=31536000, immutable', 'Accept-Ranges': 'bytes' });
    // Audio players, Safari in particular, ask for byte ranges.
    const range = req.range(data.length);
    if (Array.isArray(range) && range.type === 'bytes') {
      const { start, end } = range[0]!;
      res.status(206).set('Content-Range', `bytes ${start}-${end}/${data.length}`);
      return void res.end(data.subarray(start, end + 1));
    }
    res.end(data);
  }),
);

export const mediaUploadRouter = Router();

mediaUploadRouter.post(
  '/workspaces/:id/media',
  uploadLimiter,
  express.raw({ type: () => true, limit: LIMITS.storedBytes }),
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId, 'member');
    const { kind } = parse(z.object({ kind: z.enum(['image', 'audio']) }), req.query);
    const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const type = data.length ? sniff(data, kind) : null;
    if (!type || !(kind === 'image' ? IMAGE_FORMATS : AUDIO_FORMATS).includes(type.format)) {
      throw badRequest('That file type is not supported');
    }
    const file = await Media.create({ workspaceId: workspace._id, uploaderId: req.userId, kind, ...type, bytes: data.length, data });
    res.status(201).json({
      media: { publicId: `${folder(workspace.id, kind)}${file.id}`, url: `/api/v1/media/${file.id}`, bytes: data.length, format: type.format },
    });
  }),
);
