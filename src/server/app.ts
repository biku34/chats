import cookieParser from 'cookie-parser';
import express, { Router } from 'express';
import mongoSanitize from 'express-mongo-sanitize';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { purgeExpired } from './jobs/purge';
import { notFound, unauthorized } from './lib/errors';
import { h } from './lib/http';
import { logger } from './lib/logger';
import { csrfProtection, requireAuth } from './middleware/auth';
import { errorHandler } from './middleware/error';
import { apiLimiter } from './middleware/rateLimit';
import { authRouter } from './modules/auth/routes';
import { messageRouter } from './modules/messages/routes';
import { notificationRouter } from './modules/notifications/routes';
import { projectRouter } from './modules/projects/routes';
import { taskRouter } from './modules/tasks/routes';
import { mediaRouter, mediaUploadRouter } from './modules/uploads/database';
import { uploadRouter } from './modules/uploads/routes';
import { workspaceRouter } from './modules/workspaces/routes';
import { streamRouter } from './realtime/routes';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  // One short line per request: method, path, status and time. Headers are left out (they hold cookies, and bulk up the logs).
  app.use(pinoHttp({
    logger,
    serializers: { req: (req) => ({ method: req.method, url: req.url?.split('?')[0] }), res: (res) => ({ status: res.statusCode }) },
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(mongoSanitize());

  // `/health` is rewritten to the function by Next, which keeps the original request path.
  app.get(['/health', '/api/v1/health'], (_req, res) => {
    const up = mongoose.connection.readyState === 1;
    res.status(up ? 200 : 503).json({ status: up ? 'ok' : 'degraded', db: up });
  });

  const api = Router();
  // Called daily by Vercel Cron.
  api.get(
    '/cron/purge',
    h(async (req, res) => {
      if (!env.CRON_SECRET || req.get('authorization') !== `Bearer ${env.CRON_SECRET}`) throw unauthorized();
      await purgeExpired();
      res.status(204).end();
    }),
  );
  api.use(csrfProtection);
  api.use(authRouter);
  // File reads come before the API limit: one screen can show many pictures.
  api.use(requireAuth, mediaRouter, apiLimiter);
  api.use(streamRouter, workspaceRouter, projectRouter, taskRouter, messageRouter, uploadRouter, mediaUploadRouter, notificationRouter);
  app.use('/api/v1', api);

  app.use((_req, _res, next) => next(notFound('Route')));
  app.use(errorHandler);
  return app;
}
