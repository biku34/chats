import { env } from '../../config/env';

/**
 * Where a workspace's files live in Cloudinary: one folder for the product, split by workspace,
 * with photos and voice notes kept apart, e.g. sam/<workspace>/photos.
 */
export const folderFor = (workspaceId: string, kind: 'image' | 'audio') =>
  `${env.CLOUDINARY_FOLDER}/${workspaceId}/${kind === 'image' ? 'photos' : 'voice-notes'}`;
