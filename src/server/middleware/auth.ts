import type { NextFunction, Request, Response } from 'express';
import { forbidden, unauthorized } from '../lib/errors';
import { verifyAccessToken } from '../modules/auth/tokens';

declare global {
  namespace Express {
    interface Request {
      userId: string;
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    req.userId = verifyAccessToken(req.cookies?.access);
    next();
  } catch {
    next(unauthorized());
  }
}

/** Double-submit CSRF check on every state-changing request. */
export function csrfProtection(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const cookie = req.cookies?.csrf;
  if (!cookie || req.get('x-csrf-token') !== cookie) return next(forbidden('Missing or invalid CSRF token'));
  next();
}
