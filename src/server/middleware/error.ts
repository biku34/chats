import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  let error: AppError;
  if (err instanceof AppError) error = err;
  else if (err?.type === 'entity.parse.failed') error = new AppError(400, 'BAD_REQUEST', 'Malformed JSON');
  else if (err?.type === 'entity.too.large') error = new AppError(413, 'TOO_LARGE', 'Request body is too large');
  else if (err?.code === 11000) error = new AppError(409, 'CONFLICT', 'That value is already in use');
  else {
    logger.error({ err }, 'unhandled error');
    error = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong');
  }
  res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
}
