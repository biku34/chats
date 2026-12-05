import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router } from 'express';
import mongoSanitize from 'express-mongo-sanitize';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { clientOrigins, env } from './config/env';
import { notFound } from './lib/errors';
import { logger } from './lib/logger';
import { csrfProtection, requireAuth } from './middleware/auth';
import { errorHandler } from './middleware/error';
import { apiLimiter } from './middleware/rateLimit';
import { authRouter } from './modules/auth/routes';
import { messageRouter } from './modules/messages/routes';
import { notificationRouter } from './modules/notifications/routes';
import { projectRouter } from './modules/projects/routes';
import { taskRouter } from './modules/tasks/routes';
import { uploadRouter } from './modules/uploads/routes';
import { workspaceRouter } from './modules/workspaces/routes';

export function createApp() {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(helmet());
  app.use(cors({ origin: clientOrigins, credentials: true }));
  app.use(pinoHttp({ logger, redact: ['req.headers.cookie', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(mongoSanitize());

  app.get('/health', (_req, res) => {
    const up = mongoose.connection.readyState === 1;
    res.status(up ? 200 : 503).json({ status: up ? 'ok' : 'degraded', db: up });
  });

  const api = Router();
  api.use(csrfProtection);
  api.use(authRouter);
  api.use(requireAuth, apiLimiter);
  api.use(workspaceRouter, projectRouter, taskRouter, messageRouter, uploadRouter, notificationRouter);
  app.use('/api/v1', api);

  app.use((_req, _res, next) => next(notFound('Route')));
  app.use(errorHandler);
  return app;
}
