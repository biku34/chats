import { Router } from 'express';
import { signUploadSchema } from '@/shared';
import { workspaceAccess } from '../../lib/access';
import { h, parse } from '../../lib/http';
import { uploadLimiter } from '../../middleware/rateLimit';
import { configured, signUpload } from './cloudinary';

export const uploadRouter = Router();

/** Tells the browser where to send files. */
uploadRouter.get('/uploads/status', (_req, res) => {
  res.json({ storage: configured() ? 'cloudinary' : 'database' });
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
