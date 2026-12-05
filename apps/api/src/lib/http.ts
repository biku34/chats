import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { objectId } from '@chats/shared';
import { AppError, notFound } from './errors';

/** Wraps async handlers so rejections reach the error middleware (Express 4). */
export const h =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

export function parse<S extends z.ZodTypeAny>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  const first = details[0];
  const message = first ? [first.path, first.message].filter(Boolean).join(': ') : 'Invalid input';
  throw new AppError(400, 'VALIDATION_ERROR', message, details);
}

export function idParam(req: Request, name = 'id'): string {
  const result = objectId.safeParse(req.params[name]);
  if (!result.success) throw notFound();
  return result.data;
}
