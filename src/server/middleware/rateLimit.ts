import { Ratelimit } from '@upstash/ratelimit';
import type { NextFunction, Request, Response } from 'express';
import { isTest } from '../config/env';
import { logger } from '../lib/logger';
import { redis } from '../lib/redis';

/**
 * Per-minute limits shared by every server instance through Upstash Redis, which answers in a few
 * milliseconds instead of a database write per request. Without Redis (tests, bare local setups)
 * requests are not limited. If Redis is briefly unreachable, requests go through rather than fail.
 */
function limiter(name: string, limit: number, byUser: boolean) {
  const rl = redis
    ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(limit, '60 s'), prefix: `sam:rl:${name}`, ephemeralCache: new Map() })
    : null;
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!rl || isTest) return next();
    try {
      const result = await rl.limit(byUser ? req.userId : (req.ip ?? 'unknown'));
      res.setHeader('RateLimit-Limit', limit);
      res.setHeader('RateLimit-Remaining', Math.max(0, result.remaining));
      if (!result.success) {
        res.setHeader('Retry-After', Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)));
        res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again in a minute.' } });
        return;
      }
    } catch (err) {
      logger.warn({ err }, 'rate limit check failed');
    }
    next();
  };
}

export const authLimiter = limiter('auth', 5, false);
export const sessionLimiter = limiter('session', 60, false);
export const apiLimiter = limiter('api', 300, true);
export const uploadLimiter = limiter('upload', 60, true);
