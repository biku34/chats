import { Router } from 'express';
import { signUploadSchema } from '@/shared';
import { workspaceAccess } from '../../lib/access';
import { h, parse } from '../../lib/http';
import { uploadLimiter } from '../../middleware/rateLimit';
import { configured, signUpload } from './cloudinary';

export const uploadRouter = Router();

/** Lets the interface fall back to attachment placeholders until storage is connected. */
uploadRouter.get('/uploads/status', (_req, res) => {
  res.json({ ready: configured() });
});

uploadRouter.post(
  '/uploads/sign',
  uploadLimiter,
  h(async (req, res) => {
    const { kind, workspaceId } = parse(signUploadSchema, req.body);
    await workspaceAccess(workspaceId, req.userId, 'member');
    res.json(signUpload(workspaceId, kind));
  }),
);
