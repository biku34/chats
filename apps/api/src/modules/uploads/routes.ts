import { Router } from 'express';
import { signUploadSchema } from '@chats/shared';
import { workspaceAccess } from '../../lib/access';
import { h, parse } from '../../lib/http';
import { uploadLimiter } from '../../middleware/rateLimit';
import { signUpload } from './cloudinary';

export const uploadRouter = Router();

uploadRouter.post(
  '/uploads/sign',
  uploadLimiter,
  h(async (req, res) => {
    const { kind, workspaceId } = parse(signUploadSchema, req.body);
    await workspaceAccess(workspaceId, req.userId, 'member');
    res.json(signUpload(workspaceId, kind));
  }),
);
