import rateLimit from 'express-rate-limit';
import { isTest } from '../config/env';

const limiter = (limit: number, byUser: boolean) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => isTest,
    ...(byUser ? { keyGenerator: (req) => req.userId } : {}),
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again in a minute.' } },
  });

export const authLimiter = limiter(5, false);
export const sessionLimiter = limiter(60, false);
export const apiLimiter = limiter(100, true);
export const uploadLimiter = limiter(20, true);
